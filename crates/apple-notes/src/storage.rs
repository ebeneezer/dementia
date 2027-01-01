//! Access relative to the selected directory, never to a renderer-supplied path.
use crate::Result;
use rusqlite::{limits::Limit, Connection, OpenFlags};
use rustix::fs::{openat, Mode, OFlags};
use std::fs::{File, Permissions};
use std::io::{self, Read};
use std::os::unix::fs::{MetadataExt, OpenOptionsExt, PermissionsExt};
use std::path::Path;

const STORE: &str = "NoteStore.sqlite";
const WAL: &str = "NoteStore.sqlite-wal";
const RESOURCE_LIMIT: u64 = 128_000_000;

pub struct Directory(File);

impl Directory {
    pub fn open(path: &Path) -> Result<Self> {
        File::options()
            .read(true)
            .custom_flags((OFlags::NOFOLLOW | OFlags::DIRECTORY).bits() as i32)
            .open(path)
            .map(Self)
            .map_err(|_| "apple-access")
    }

    fn file(&self, components: &[&str]) -> io::Result<File> {
        let mut dir = None;
        for (i, &name) in components.iter().enumerate() {
            if matches!(name, "" | "." | "..") || name.contains(['/', '\\', '\0']) {
                return Err(io::ErrorKind::InvalidInput.into());
            }
            let last = i + 1 == components.len();
            let flags = OFlags::RDONLY
                | OFlags::CLOEXEC
                | OFlags::NOFOLLOW
                | if last {
                    OFlags::NONBLOCK
                } else {
                    OFlags::DIRECTORY
                };
            let file = File::from(openat(
                dir.as_ref().unwrap_or(&self.0),
                name,
                flags,
                Mode::empty(),
            )?);
            if last {
                if !file.metadata()?.is_file() {
                    return Err(io::ErrorKind::InvalidInput.into());
                }
                return Ok(file);
            }
            dir = Some(file);
        }
        Err(io::ErrorKind::InvalidInput.into())
    }

    fn resource(&self, account: &str, path: &[String]) -> Result<File> {
        let mut parts = vec!["Accounts", account];
        parts.extend(path.iter().map(String::as_str));
        self.file(&parts)
            .or_else(|e| {
                // Older versions put Media and Previews directly inside the group.
                if e.kind() == io::ErrorKind::NotFound {
                    self.file(&parts[2..])
                } else {
                    Err(e)
                }
            })
            .map_err(|_| "missing")
    }

    pub fn exists(&self, account: &str, path: &[String]) -> bool {
        self.resource(account, path).is_ok()
    }

    pub fn read(&self, account: &str, path: &[String]) -> Result<Vec<u8>> {
        let file = self.resource(account, path)?;
        let size = file.metadata().map_err(|_| "missing")?.len();
        if size > RESOURCE_LIMIT {
            return Err("large-file");
        }
        let mut bytes = Vec::with_capacity(size as usize);
        file.take(size + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| "missing")?;
        if size == 0 || bytes.len() as u64 != size {
            return Err("missing");
        }
        Ok(bytes)
    }

    fn optional(&self, name: &str) -> io::Result<Option<File>> {
        match self.file(&[name]) {
            Ok(f) => Ok(Some(f)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e),
        }
    }

    fn check_rollback_journal(&self) -> io::Result<()> {
        // SQLite PERSIST leaves the journal allocated after a commit but
        // zeros its 28-byte header. Do not copy a database mid-transaction
        // or attempt recovery against the user's live files.
        if let Some(mut f) = self.optional("NoteStore.sqlite-journal")? {
            if f.metadata()?.len() > 0 {
                let mut header = [0; 28];
                f.read_exact(&mut header)?;
                if header != [0; 28] {
                    return Err(io::ErrorKind::WouldBlock.into());
                }
            }
        }
        Ok(())
    }

    fn snapshot(&self, dest: &Path) -> io::Result<()> {
        // Even a read-only SQLite connection may create -wal or write -shm.
        // Clone the database and WAL as in Obsidian, leaving the transient
        // WAL index for SQLite to rebuild. Reject a concurrent checkpoint.
        let db = self.file(&[STORE])?;
        let wal = self.optional(WAL)?;
        let identity = |file: &File| {
            file.metadata()
                .map(|m| (m.ino(), m.len(), m.mtime(), m.mtime_nsec()))
        };
        let before = (identity(&db)?, wal.as_ref().map(identity).transpose()?);
        self.check_rollback_journal()?;
        copy(db, dest, STORE)?;
        if let Some(wal) = wal {
            copy(wal, dest, WAL)?;
        }
        self.check_rollback_journal()?;
        let after = (
            identity(&self.file(&[STORE])?)?,
            self.optional(WAL)?.as_ref().map(identity).transpose()?,
        );
        if before != after {
            return Err(io::ErrorKind::WouldBlock.into());
        }
        Ok(())
    }

    pub fn connection(&self) -> Result<Connection> {
        let private = tempfile::Builder::new()
            .permissions(Permissions::from_mode(0o700))
            .tempdir()
            .map_err(|_| "storage")?;
        self.snapshot(private.path()).map_err(|e| match e.kind() {
            io::ErrorKind::WouldBlock => "apple-database",
            io::ErrorKind::StorageFull => "storage",
            _ => "apple-access",
        })?;
        let db = Connection::open_with_flags(
            private.path().join(STORE),
            OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .map_err(|_| "apple-database")?;
        db.set_limit(Limit::SQLITE_LIMIT_LENGTH, 32_000_000)
            .map_err(|_| "apple-database")?;
        db.execute_batch(
            "PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY;
            PRAGMA query_only=ON; BEGIN; SELECT count(*) FROM sqlite_master;",
        )
        .map_err(|_| "apple-database")?;
        // The read transaction pins all needed file descriptors on Unix.
        // Remove the names immediately, even while the preview is open.
        private.close().map_err(|_| "storage")?;
        Ok(db)
    }
}

fn copy(mut from: File, dest: &Path, name: &str) -> io::Result<()> {
    #[cfg(target_os = "macos")]
    if rustix::fs::fclonefileat(
        &from,
        File::open(dest)?,
        name,
        rustix::fs::CloneFlags::empty(),
    )
    .is_ok()
    {
        return Ok(());
    }
    // Cross-volume or non-APFS fallback. Never copy attachments.
    let mut out = File::create_new(dest.join(name))?;
    let size = from.metadata()?.len();
    if io::copy(&mut (&mut from).take(size), &mut out)? != size {
        return Err(io::ErrorKind::UnexpectedEof.into());
    }
    Ok(())
}
