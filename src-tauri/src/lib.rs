use base64::{engine::general_purpose::STANDARD, Engine};
use dementia_core::{disk::Store, Record, Result, Vault};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
#[cfg(windows)]
mod windows;
#[cfg(any(windows, target_os = "macos"))]
mod onenote;
#[cfg(target_os = "macos")]
mod apple_notes;
#[cfg(not(any(windows, target_os = "ios")))]
use tauri_plugin_secure_storage::{OptionsRequest, SecureStorageExt};
#[cfg(windows)]
use windows::vault;
use zeroize::Zeroizing;

#[cfg(target_os = "ios")]
mod ios;
#[cfg(target_os = "ios")]
use ios::vault;

type Local = Mutex<Option<Store>>;

#[tauri::command]
fn local_only() -> bool {
    std::env::var("DEMENTIA_LOCAL_ONLY").as_deref() == Ok("1")
}

#[cfg(not(any(windows, target_os = "ios")))]
fn vault(app: &AppHandle, empty: bool) -> Result<Vault> {
    let request = |data| OptionsRequest {
        prefixed_key: Some("io.github.ebeneezer.dementia.local.v1".into()),
        data,
        sync: Some(false),
        keychain_access: None,
    };
    let storage = app.secure_storage();
    let read = || {
        storage
            .get_item(app.clone(), request(None))
            .map(|r| r.data)
            .map_err(|_| "keystore")
    };
    let stored = match read()? {
        Some(value) => value,
        None if empty => {
            let mut key = Zeroizing::new([0u8; 32]);
            getrandom::getrandom(&mut *key).map_err(|_| "random")?;
            storage
                .set_item(app.clone(), request(Some(STANDARD.encode(*key))))
                .map_err(|_| "keystore")?;
            read()?.ok_or("keystore")?
        }
        None => return Err("missing-key"),
    };
    let key = Zeroizing::new(
        STANDARD
            .decode(Zeroizing::new(stored).as_bytes())
            .map_err(|_| "keystore")?,
    );
    Vault::from_key(&key)
}

#[tauri::command(async)]
fn load_records(app: AppHandle, state: State<'_, Local>) -> Result<Vec<Record>> {
    let mut store = state.lock().map_err(|_| "storage")?;
    if store.is_none() {
        let dir = app
            .path()
            .app_local_data_dir()
            .map_err(|_| "storage")?
            .join("records");
        *store = Some(Store::load(&dir, |empty| vault(&app, empty))?);
    }
    store.as_ref().ok_or("storage")?.all()
}

#[tauri::command(async)]
fn save_record(state: State<'_, Local>, record: Record) -> Result<()> {
    state
        .lock()
        .map_err(|_| "storage")?
        .as_ref()
        .ok_or("not-open")?
        .save(&record)
}

#[tauri::command(async)]
fn read_state(state: State<'_, Local>, slot: String) -> Result<Option<String>> {
    state
        .lock()
        .map_err(|_| "storage")?
        .as_ref()
        .ok_or("not-open")?
        .read_state(&slot)
}

#[tauri::command(async)]
fn write_state(state: State<'_, Local>, slot: String, json: String) -> Result<()> {
    state
        .lock()
        .map_err(|_| "storage")?
        .as_ref()
        .ok_or("not-open")?
        .write_state(&slot, &json)
}

#[tauri::command(async)]
fn read_part(state: State<'_, Local>, id: String, part: u32) -> Result<tauri::ipc::Response> {
    state
        .lock()
        .map_err(|_| "storage")?
        .as_ref()
        .ok_or("not-open")?
        .read_part(id.parse().map_err(|_| "invalid-id")?, part)
        .map(tauri::ipc::Response::new)
}

#[tauri::command(async)]
fn write_part(state: State<'_, Local>, id: String, part: u32, data: String) -> Result<()> {
    let bytes = STANDARD.decode(data).map_err(|_| "invalid-part")?;
    state
        .lock()
        .map_err(|_| "storage")?
        .as_ref()
        .ok_or("not-open")?
        .write_part(id.parse().map_err(|_| "invalid-id")?, part, &bytes)
}

#[tauri::command(async)]
fn replace_records(state: State<'_, Local>, entries: Vec<Record>) -> Result<()> {
    state
        .lock()
        .map_err(|_| "storage")?
        .as_ref()
        .ok_or("not-open")?
        .replace_records(&entries)
}

#[tauri::command(async)]
fn restore_collection(state: State<'_, Local>, empty: String, entries: Vec<Record>) -> Result<()> {
    state
        .lock()
        .map_err(|_| "storage")?
        .as_ref()
        .ok_or("not-open")?
        .restore(empty.parse().map_err(|_| "invalid-id")?, &entries)
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
#[tauri::command]
fn languages() -> Vec<String> {
    objc2_foundation::NSLocale::preferredLanguages()
        .iter()
        .map(|s| s.to_string())
        .collect()
}

#[cfg(any(windows, target_os = "macos"))]
#[tauri::command(async)]
fn save_export(_window: tauri::Window, name: String, data: String) -> Result<()> {
    if name.contains(['/', '\\', '\0']) {
        return Err("invalid-name");
    }
    let dialog = rfd::FileDialog::new().set_file_name(name);
    #[cfg(windows)]
    let dialog = dialog.set_parent(&_window);
    if let Some(path) = dialog.save_file() {
        use std::io::Write;
        let bytes = STANDARD.decode(data).map_err(|_| "invalid-export")?;
        let mut file = tempfile::NamedTempFile::new_in(path.parent().ok_or("storage")?)
            .map_err(|_| "storage")?;
        file.write_all(&bytes).map_err(|_| "storage")?;
        file.as_file().sync_all().map_err(|_| "storage")?;
        file.persist(path).map_err(|_| "storage")?;
    }
    Ok(())
}

#[tauri::command(async)]
fn merge_records(base: Record, local: Record, remote: Record) -> Option<Record> {
    dementia_core::merge::merge(&base, &local, &remote)
}

#[tauri::command(async)]
fn seal_remote(key: Vec<u8>, record: Record) -> Result<tauri::ipc::Response> {
    let vault = Vault::from_key(&Zeroizing::new(key))?;
    vault.seal(&record).map(tauri::ipc::Response::new)
}

#[tauri::command(async)]
fn open_remote(key: Vec<u8>, id: String, bytes: Vec<u8>) -> Result<Record> {
    let vault = Vault::from_key(&Zeroizing::new(key))?;
    vault.open(id.parse().map_err(|_| "invalid-id")?, &bytes)
}

#[cfg(target_os = "macos")]
mod camera;

#[cfg(any(target_os = "macos", target_os = "ios"))]
#[tauri::command(async)]
fn biometric(
    action: String,
    salt: String,
    data: String,
    reason: String,
    caption: String,
) -> Result<String> {
    use std::ffi::{c_char, CString};
    extern "C" {
        fn dm_biometric(
            action: *const c_char,
            salt: *const c_char,
            reason: *const c_char,
            caption: *const c_char,
            key: *mut u8,
        ) -> i32;
    }
    let mut key = Zeroizing::new([0u8; 32]);
    if action == "save"
        && STANDARD
            .decode_slice(Zeroizing::new(data).as_bytes(), &mut *key)
            .map_err(|_| "invalid-key")?
            != 32
    {
        return Err("invalid-key");
    }
    let action = CString::new(action).map_err(|_| "invalid-action")?;
    let salt = CString::new(salt).map_err(|_| "invalid-id")?;
    let reason = CString::new(reason).map_err(|_| "invalid-reason")?;
    let caption = CString::new(caption).map_err(|_| "invalid-caption")?;
    // The FFI call is synchronous. All strings and the 32-byte buffer stay alive.
    match unsafe {
        dm_biometric(
            action.as_ptr(),
            salt.as_ptr(),
            reason.as_ptr(),
            caption.as_ptr(),
            key.as_mut_ptr(),
        )
    } {
        1 => Ok("ok".into()),
        2 => Ok("available".into()),
        3 => Ok("saved".into()),
        4 => Ok(STANDARD.encode(&*key)),
        _ => Err("unavailable"),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(not(any(windows, target_os = "ios")))]
    let builder = builder.plugin(tauri_plugin_secure_storage::init());
    #[cfg(target_os = "ios")]
    let builder = builder.manage(ios::Exports::default());
    #[cfg(any(windows, target_os = "macos"))]
    let builder = builder.manage(onenote::Import::default());
    #[cfg(target_os = "macos")]
    let builder = builder.manage(apple_notes::Import::default());
    builder
        .manage(Local::default())
        .invoke_handler(tauri::generate_handler![
            local_only,
            load_records,
            save_record,
            read_state,
            write_state,
            read_part,
            write_part,
            restore_collection,
            replace_records,
            #[cfg(any(windows, target_os = "macos"))]
            save_export,
            #[cfg(any(windows, target_os = "macos"))]
            onenote::onenote_login,
            #[cfg(any(windows, target_os = "macos"))]
            onenote::onenote_open,
            #[cfg(any(windows, target_os = "macos"))]
            onenote::onenote_read,
            #[cfg(any(windows, target_os = "macos"))]
            onenote::onenote_resource,
            #[cfg(any(windows, target_os = "macos"))]
            onenote::onenote_close,
            #[cfg(target_os = "macos")]
            apple_notes::apple_notes_open,
            #[cfg(target_os = "macos")]
            apple_notes::apple_notes_content,
            #[cfg(target_os = "macos")]
            apple_notes::apple_notes_resource,
            #[cfg(target_os = "macos")]
            apple_notes::apple_notes_close,
            #[cfg(windows)]
            windows::languages,
            #[cfg(windows)]
            windows::biometric,
            #[cfg(windows)]
            windows::regional_locale,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            languages,
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            biometric,
            #[cfg(target_os = "ios")]
            ios::biometry_kind,
            #[cfg(target_os = "ios")]
            ios::export_begin,
            #[cfg(target_os = "ios")]
            ios::export_append,
            #[cfg(target_os = "ios")]
            ios::export_finish,
            #[cfg(target_os = "ios")]
            ios::export_abort,
            #[cfg(target_os = "macos")]
            camera::camera_open,
            #[cfg(target_os = "macos")]
            camera::camera_frame,
            #[cfg(target_os = "macos")]
            camera::camera_close,
            merge_records,
            seal_remote,
            open_remote
        ])
        .run(tauri::generate_context!())
        .expect("Dementia konnte nicht gestartet werden");
}
