use base64::{engine::general_purpose::STANDARD, Engine};
use dementia_core::{disk::Store, Record, Result, Vault};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_secure_storage::{OptionsRequest, SecureStorageExt};
use zeroize::Zeroizing;

type Local = Mutex<Option<Store>>;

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_secure_storage::init())
        .manage(Local::default())
        .invoke_handler(tauri::generate_handler![load_records, save_record])
        .run(tauri::generate_context!())
        .expect("Dementia konnte nicht gestartet werden");
}
