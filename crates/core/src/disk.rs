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
        let empty = records(dir)?.is_empty() && !dir.join("account.sync").exists();
        Ok(Self {
            dir: dir.into(),
            vault: key(empty)?,
            _lock: lock,
        })
    }

    pub fn all(&self) -> Result<Vec<Record>> {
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
        let path = self.state_path(slot)?;
        let bytes = self.vault.seal_state(slot, json)?;
        let mut tmp = NamedTempFile::new_in(&self.dir).map_err(|_| "storage")?;
        tmp.write_all(&bytes).map_err(|_| "storage")?;
        tmp.as_file().sync_all().map_err(|_| "storage")?;
        self.commit(tmp, path)
    }

    pub fn save(&self, next: &Record) -> Result<()> {
        let (tmp, path) = self.stage(next)?;
        self.commit(tmp, path)
    }

    fn commit(&self, tmp: NamedTempFile, path: PathBuf) -> Result<()> {
        tmp.persist(path).map_err(|_| "storage")?;
        File::open(&self.dir)
            .and_then(|d| d.sync_all())
            .map_err(|_| "storage")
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
