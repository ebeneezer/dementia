use super::{Record, Result, Vault};
use std::fs::{self, File};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use tempfile::NamedTempFile;

pub struct Store {
    dir: PathBuf,
    vault: Vault,
    _lock: File,
}

impl Store {
    pub fn load(dir: &Path, key: impl FnOnce(bool) -> Result<Vault>) -> Result<Self> {
        fs::create_dir_all(dir).map_err(|_| "storage")?;
        let lock = File::options()
            .create(true)
            .truncate(false)
            .write(true)
            .open(dir.join("lock"))
            .map_err(|_| "storage")?;
        lock.try_lock().map_err(|_| "in-use")?;
        // A missing note must not cause key creation over a partial library.
        let mut empty = true;
        for entry in fs::read_dir(dir).map_err(|_| "storage")? {
            let path = entry.map_err(|_| "storage")?.path();
            if matches!(
                path.extension().and_then(|e| e.to_str()),
                Some("note" | "media" | "sync")
            ) || path.ends_with("restore.pending")
            {
                empty = false;
                break;
            }
        }
        let store = Self {
            dir: dir.into(),
            vault: key(empty)?,
            _lock: lock,
        };
        store.finish_restore()?;
        Ok(store)
    }

    pub fn all(&self) -> Result<Vec<Record>> {
        // A webview reload can reuse the open Store after an interrupted import.
        self.finish_restore()?;
        records(&self.dir)?
            .into_iter()
            .map(|path| {
                let id = path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .and_then(|s| s.parse().ok())
                    .ok_or("invalid-record")?;
                self.vault.open(id, &fs::read(path).map_err(|_| "storage")?)
            })
            .collect()
    }

    fn stage(&self, next: &Record) -> Result<(NamedTempFile, PathBuf)> {
        let path = self.dir.join(format!("{}.note", next.id));
        let current = match fs::read(&path) {
            Ok(raw) => self.vault.open(next.id, &raw)?.revision,
            Err(e) if e.kind() == ErrorKind::NotFound => 0,
            Err(_) => return Err("storage"),
        };
        if current.checked_add(1) != Some(next.revision) {
            return Err("conflict");
        }
        let bytes = self.vault.seal(next)?;
        let mut tmp = NamedTempFile::new_in(&self.dir).map_err(|_| "storage")?;
        tmp.write_all(&bytes).map_err(|_| "storage")?;
        tmp.as_file().sync_all().map_err(|_| "storage")?;
        Ok((tmp, path))
    }

    fn state_path(&self, slot: &str) -> Result<PathBuf> {
        if slot != "account" && slot.parse::<uuid::Uuid>().is_err() {
            return Err("invalid-slot");
        }
        Ok(self.dir.join(format!("{slot}.sync")))
    }

    pub fn read_state(&self, slot: &str) -> Result<Option<String>> {
        match fs::read(self.state_path(slot)?) {
            Ok(raw) => self.vault.open_state(slot, &raw).map(Some),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
            Err(_) => Err("storage"),
        }
    }

    pub fn write_state(&self, slot: &str, json: &str) -> Result<()> {
        if self.dir.join("restore.pending").exists() {
            return Err("restore-pending");
        }
        let path = self.state_path(slot)?;
        let bytes = self.vault.seal_state(slot, json)?;
        let mut tmp = NamedTempFile::new_in(&self.dir).map_err(|_| "storage")?;
        tmp.write_all(&bytes).map_err(|_| "storage")?;
        tmp.as_file().sync_all().map_err(|_| "storage")?;
        self.commit(tmp, path)
    }

    pub fn save(&self, next: &Record) -> Result<()> {
        if self.dir.join("restore.pending").exists() {
            return Err("restore-pending");
        }
        let (tmp, path) = self.stage(next)?;
        self.commit(tmp, path)
    }

    fn part_path(&self, id: uuid::Uuid, part: u32) -> PathBuf {
        self.dir.join(format!("{id}.{part}.media"))
    }

    // Ciphertext is authenticated by the client with the file-specific key.
    pub fn read_part(&self, id: uuid::Uuid, part: u32) -> Result<Vec<u8>> {
        match fs::read(self.part_path(id, part)) {
            Ok(data) => Ok(data),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(Vec::new()),
            Err(_) => Err("storage"),
        }
    }

    pub fn write_part(&self, id: uuid::Uuid, part: u32, data: &[u8]) -> Result<()> {
        if !(28..=1_048_604).contains(&data.len()) {
            return Err("invalid-part");
        }
        let path = self.part_path(id, part);
        if path.exists() {
            return if self.read_part(id, part)? == data {
                Ok(())
            } else {
                Err("part-conflict")
            };
        }
        let mut tmp = NamedTempFile::new_in(&self.dir).map_err(|_| "storage")?;
        tmp.write_all(data).map_err(|_| "storage")?;
        tmp.as_file().sync_all().map_err(|_| "storage")?;
        self.commit(tmp, path)
    }

    // One encrypted journal is the commit point. A restart completes a
    // partially installed collection before the editor can see any of it.
    pub fn restore(&self, empty: uuid::Uuid, entries: &[Record]) -> Result<()> {
        let current = self.all()?;
        if current.len() != 1
            || current[0].id != empty
            || current[0].revision != 1
            || !matches!(
                current[0].content,
                super::Content::Directory {
                    parent: None,
                    trashed: false,
                    ..
                }
            )
            || entries.is_empty()
            || self.dir.join("restore.pending").exists()
        {
            return Err("not-empty");
        }
        if let Some(json) = self.read_state("account")? {
            let value: serde_json::Value =
                serde_json::from_str(&json).map_err(|_| "invalid-state")?;
            if value.get("access").is_some() || !value["pending"].is_string() {
                return Err("not-empty");
            }
        }
        for r in entries {
            r.validate()?;
        }
        let json = serde_json::to_string(&(empty, entries)).map_err(|_| "invalid-record")?;
        self.install(json)
    }

    // One durable journal covers the complete subtree. A nil placeholder
    // distinguishes an in-place replacement from a restore of an empty profile.
    pub fn replace_records(&self, entries: &[Record]) -> Result<()> {
        if entries.is_empty() || self.dir.join("restore.pending").exists() {
            return Err("invalid-batch");
        }
        let mut seen = std::collections::HashSet::new();
        for r in entries {
            if r.revision < 2 || !seen.insert(r.id) {
                return Err("invalid-batch");
            }
            self.stage(r)?;
        }
        let json =
            serde_json::to_string(&(uuid::Uuid::nil(), entries)).map_err(|_| "invalid-record")?;
        self.install(json)
    }

    fn install(&self, json: String) -> Result<()> {
        let bytes = self.vault.seal_state("restore", &json)?;
        let mut tmp = NamedTempFile::new_in(&self.dir).map_err(|_| "storage")?;
        tmp.write_all(&bytes).map_err(|_| "storage")?;
        tmp.as_file().sync_all().map_err(|_| "storage")?;
        self.commit(tmp, self.dir.join("restore.pending"))?;
        self.finish_restore()
    }

    fn finish_restore(&self) -> Result<()> {
        let journal = self.dir.join("restore.pending");
        let bytes = match fs::read(&journal) {
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(()),
            r => r.map_err(|_| "storage")?,
        };
        let json = self.vault.open_state("restore", &bytes)?;
        let (empty, entries): (uuid::Uuid, Vec<Record>) =
            serde_json::from_str(&json).map_err(|_| "invalid-record")?;
        for r in &entries {
            let mut tmp = NamedTempFile::new_in(&self.dir).map_err(|_| "storage")?;
            tmp.write_all(&self.vault.seal(r)?).map_err(|_| "storage")?;
            tmp.as_file().sync_all().map_err(|_| "storage")?;
            self.commit(tmp, self.dir.join(format!("{}.note", r.id)))?;
        }
        if empty.is_nil() {
            return self.retire(journal);
        }
        let original = self.dir.join(format!("{empty}.note"));
        if !entries.iter().any(|e| e.id == empty) {
            self.retire(original)?;
        }
        self.retire(self.state_path("account")?)?;
        // Never retire the journal until every replacement and removal is durable.
        self.retire(journal)
    }

    fn retire(&self, path: PathBuf) -> Result<()> {
        if !path.try_exists().map_err(|_| "storage")? {
            return Ok(());
        }
        #[cfg(windows)]
        {
            // Move the file out of the live namespace with write-through.
            // A crash during cleanup leaves at most an ignored temporary file.
            let discarded = NamedTempFile::new_in(&self.dir)
                .map_err(|_| "storage")?
                .into_temp_path();
            move_through(&path, &discarded)
        }
        #[cfg(not(windows))]
        {
            fs::remove_file(path).map_err(|_| "storage")?;
            self.sync_dir()
        }
    }

    #[cfg(not(windows))]
    fn sync_dir(&self) -> Result<()> {
        File::open(&self.dir)
            .and_then(|d| d.sync_all())
            .map_err(|_| "storage")
    }

    fn commit(&self, tmp: NamedTempFile, path: PathBuf) -> Result<()> {
        #[cfg(windows)]
        {
            // keep clears FILE_ATTRIBUTE_TEMPORARY. All callers have already
            // flushed the file contents and staged them on this same volume.
            let (file, source) = tmp.keep().map_err(|_| "storage")?;
            drop(file);
            let result = move_through(&source, &path);
            if result.is_err() {
                let _ = fs::remove_file(source);
            }
            result
        }
        #[cfg(not(windows))]
        {
            tmp.persist(path).map_err(|_| "storage")?;
            self.sync_dir()
        }
    }
}

#[cfg(windows)]
fn move_through(source: &Path, destination: &Path) -> Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{
        MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH,
    };
    let wide = |path: &Path| {
        path.as_os_str()
            .encode_wide()
            .chain([0])
            .collect::<Vec<_>>()
    };
    let (from, to) = (wide(source), wide(destination));
    // SAFETY: both UTF-16 paths are terminated and alive until the call returns.
    let moved = unsafe {
        MoveFileExW(
            from.as_ptr(),
            to.as_ptr(),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    };
    if moved == 0 {
        Err("storage")
    } else {
        Ok(())
    }
}

fn records(dir: &Path) -> Result<Vec<PathBuf>> {
    let mut paths = Vec::new();
    for entry in fs::read_dir(dir).map_err(|_| "storage")? {
        let path = entry.map_err(|_| "storage")?.path();
        if path.extension().is_some_and(|ext| ext == "note") {
            paths.push(path);
        }
    }
    Ok(paths)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{env, process};

    #[test]
    fn missing_key_never_reinitializes_a_partial_library() {
        for name in [
            "a.note",
            "a.sync",
            "account.sync",
            "a.0.media",
            "restore.pending",
        ] {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join(name);
            fs::write(&path, b"preserve").unwrap();
            let loaded = Store::load(dir.path(), |empty| {
                assert!(!empty);
                Err("missing-key")
            });
            assert!(matches!(loaded, Err("missing-key")));
            assert_eq!(fs::read(path).unwrap(), b"preserve");
        }
    }

    #[test]
    fn interrupted_save() {
        let mut note: Record = serde_json::from_str(include_str!("../tests/einkauf.json")).unwrap();
        note.revision = 1;
        let open = |path: &Path| Store::load(path, |_| Vault::from_key(&[8; 32])).unwrap();
        // Run each failure point in an isolated child. exit skips destructors
        // so an uncommitted temp file is left exactly where the writer put it.
        if let Some(dir) = env::var_os("DEMENTIA_TEST_CHILD_DIR") {
            let store = open(Path::new(&dir));
            note.revision = 2;
            if env::var_os("DEMENTIA_TEST_COMMIT").is_some() {
                store.save(&note).unwrap();
                process::exit(42);
            }
            let _unfinished = store.stage(&note).unwrap();
            process::exit(41);
        }

        let dir = tempfile::tempdir().unwrap();
        open(dir.path()).save(&note).unwrap();
        for committed in [false, true] {
            let mut child = process::Command::new(env::current_exe().unwrap());
            child
                .args(["--exact", "disk::tests::interrupted_save"])
                .env("DEMENTIA_TEST_CHILD_DIR", dir.path())
                .env_remove("DEMENTIA_TEST_COMMIT");
            if committed {
                child.env("DEMENTIA_TEST_COMMIT", "1");
                note.revision = 2;
            }
            assert_eq!(
                child.status().unwrap().code(),
                Some(if committed { 42 } else { 41 })
            );
            assert_eq!(open(dir.path()).all().unwrap(), vec![note.clone()]);
        }
    }
}
