use base64::{engine::general_purpose::STANDARD, Engine};
use dementia_core::{disk::Store, Record, Result, Vault};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_secure_storage::{OptionsRequest, SecureStorageExt};
use zeroize::Zeroizing;

type Local = Mutex<Option<Store>>;

#[tauri::command]
fn local_only() -> bool {
    std::env::var("DEMENTIA_LOCAL_ONLY").as_deref() == Ok("1")
}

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_secure_storage::init())
        .manage(Local::default())
        .invoke_handler(tauri::generate_handler![
            local_only,
            load_records,
            save_record,
            read_state,
            write_state,
            merge_records,
            seal_remote,
            open_remote
        ])
        .run(tauri::generate_context!())
        .expect("Dementia konnte nicht gestartet werden");
}
