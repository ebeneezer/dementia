use base64::{engine::general_purpose::STANDARD, Engine};
use dementia_core::{Result, Vault};
use std::{
    ffi::{c_char, CString},
    fs::{self, File},
    io::Write,
    path::PathBuf,
    sync::Mutex,
};
use tauri::{
    async_runtime::{channel, Sender},
    AppHandle, State,
};
use zeroize::Zeroizing;

extern "C" {
    fn dm_local_key(empty: bool, key: *mut u8) -> i32;
    fn dm_biometry_kind() -> i32;
    fn dm_protect_directory(path: *const c_char) -> bool;
    fn dm_present_export(path: *const c_char, share: bool, completion: extern "C" fn(bool));
}

pub(super) fn vault(_: &AppHandle, empty: bool) -> Result<Vault> {
    let mut key = Zeroizing::new([0u8; 32]);
    // The local key never enters the WebView, even on first launch.
    match unsafe { dm_local_key(empty, key.as_mut_ptr()) } {
        1 => Vault::from_key(&*key),
        2 => Err("missing-key"),
        _ => Err("keystore"),
    }
}

#[tauri::command]
pub fn biometry_kind() -> &'static str {
    match unsafe { dm_biometry_kind() } {
        1 => "Touch ID",
        2 => "Face ID",
        _ => "",
    }
}

struct Pending {
    _dir: tempfile::TempDir,
    path: PathBuf,
    file: File,
    remaining: u64,
}

pub struct Exports(Mutex<Option<Pending>>);

impl Default for Exports {
    fn default() -> Self {
        // A terminated picker cannot run its completion handler.
        let _ = fs::remove_dir_all(root());
        Self(Mutex::new(None))
    }
}

fn root() -> PathBuf {
    std::env::temp_dir().join("Dementia-Exports")
}

// Only one picker at a time. Hold the temporary directory until the actual
// UIKit completion, including cancellation, not just until presentation.
static PRESENTER: Mutex<Option<Sender<bool>>> = Mutex::new(None);

extern "C" fn completed(success: bool) {
    if let Some(tx) = PRESENTER.lock().unwrap().take() {
        let _ = tx.try_send(success);
    }
}

#[tauri::command(async)]
pub fn export_begin(state: State<'_, Exports>, name: String, size: u64) -> Result<()> {
    if name.is_empty() || name == "." || name == ".." || name.contains(['/', '\\', '\0']) {
        return Err("invalid-name");
    }
    let mut pending = state.0.lock().map_err(|_| "storage")?;
    if pending.is_some() || PRESENTER.lock().map_err(|_| "storage")?.is_some() {
        return Err("busy");
    }
    let root = root();
    fs::create_dir_all(&root).map_err(|_| "storage")?;
    let dir = tempfile::tempdir_in(root).map_err(|_| "storage")?;
    let folder = CString::new(dir.path().as_os_str().as_encoded_bytes()).map_err(|_| "storage")?;
    if !unsafe { dm_protect_directory(folder.as_ptr()) } {
        return Err("storage");
    }
    let path = dir.path().join(name);
    let file = File::create_new(&path).map_err(|_| "storage")?;
    *pending = Some(Pending {
        _dir: dir,
        path,
        file,
        remaining: size,
    });
    Ok(())
}

#[tauri::command(async)]
pub fn export_append(state: State<'_, Exports>, data: String) -> Result<()> {
    if data.len() > 524288 {
        return Err("invalid-part");
    }
    let bytes = STANDARD.decode(data).map_err(|_| "invalid-part")?;
    let mut pending = state.0.lock().map_err(|_| "storage")?;
    let export = pending.as_mut().ok_or("not-open")?;
    let next = export
        .remaining
        .checked_sub(bytes.len() as u64)
        .ok_or("invalid-part")?;
    export.file.write_all(&bytes).map_err(|_| "storage")?;
    export.remaining = next;
    Ok(())
}

#[tauri::command]
pub fn export_abort(state: State<'_, Exports>) -> Result<()> {
    state.0.lock().map_err(|_| "storage")?.take();
    Ok(())
}

#[tauri::command]
pub async fn export_finish(state: State<'_, Exports>, share: bool) -> Result<()> {
    let (tx, mut rx) = channel(1);
    let export = {
        let mut pending = state.0.lock().map_err(|_| "storage")?;
        let export = pending.take().ok_or("not-open")?;
        if export.remaining != 0 {
            return Err("incomplete");
        }
        let mut presenter = PRESENTER.lock().map_err(|_| "storage")?;
        if presenter.is_some() {
            return Err("busy");
        }
        let path =
            CString::new(export.path.as_os_str().as_encoded_bytes()).map_err(|_| "invalid-name")?;
        *presenter = Some(tx);
        // UIKit copies the path before dispatching asynchronously to main.
        unsafe { dm_present_export(path.as_ptr(), share, completed) };
        export
    };
    let success = rx.recv().await == Some(true);
    drop(export);
    if success {
        Ok(())
    } else {
        Err("export")
    }
}
