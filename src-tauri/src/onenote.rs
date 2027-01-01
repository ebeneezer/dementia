use dementia_onenote::{auth::Login, Book, Result};
use std::{
    path::PathBuf,
    sync::{Arc, Mutex},
};
use tauri::{
    ipc::{InvokeResponseBody, IpcResponse, Response},
    State,
};

#[derive(Default)]
pub struct Import {
    login: Login,
    current: Mutex<Option<(String, Vec<SelectedFile>)>>,
}

struct SelectedFile {
    path: PathBuf,
    book: Option<Arc<Book>>,
}

#[tauri::command]
pub async fn onenote_login(
    state: State<'_, Import>,
    client_id: String,
    german: bool,
) -> Result<String> {
    state.login.start(&client_id, german).await
}

#[tauri::command(async)]
pub fn onenote_open(
    _window: tauri::Window,
    state: State<'_, Import>,
    session: String,
) -> Result<Vec<String>> {
    *state.current.lock().map_err(|_| "session")? = Some((session.clone(), Vec::new()));
    let picker = rfd::FileDialog::new().add_filter("Microsoft OneNote", &["one", "onepkg"]);
    #[cfg(windows)]
    let picker = picker.set_parent(&_window);
    let paths = picker.pick_files().unwrap_or_default();
    let names = paths
        .iter()
        .map(|p| {
            p.file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned()
        })
        .collect();
    let mut slot = state.current.lock().map_err(|_| "session")?;
    let (_, source) = slot
        .as_mut()
        .filter(|(id, _)| id == &session)
        .ok_or("cancelled")?;
    *source = paths
        .into_iter()
        .map(|path| SelectedFile { path, book: None })
        .collect();
    Ok(names)
}

// Only an index into the current native selection may cross the IPC boundary.
// Return sections in one response per file, keeping attachment handles local.
#[tauri::command(async)]
pub fn onenote_read(
    state: State<'_, Import>,
    session: String,
    file: usize,
) -> Result<InvokeResponseBody> {
    let path = state
        .current
        .lock()
        .map_err(|_| "session")?
        .as_ref()
        .filter(|(id, _)| id == &session)
        .and_then(|(_, files)| files.get(file))
        .ok_or("cancelled")?
        .path
        .clone();
    let mut book = Book::read(&path)?;
    let body = (&book).body().map_err(|_| "invalid-file")?;
    book.sections.clear();
    let mut slot = state.current.lock().map_err(|_| "session")?;
    let source = slot
        .as_mut()
        .filter(|(id, _)| id == &session)
        .and_then(|(_, files)| files.get_mut(file))
        .filter(|entry| entry.path == path)
        .ok_or("cancelled")?;
    source.book = Some(Arc::new(book));
    Ok(body)
}

#[tauri::command(async)]
pub fn onenote_resource(
    state: State<'_, Import>,
    session: String,
    file: usize,
    index: usize,
) -> Result<Response> {
    let book = state
        .current
        .lock()
        .map_err(|_| "session")?
        .as_ref()
        .filter(|(id, _)| id == &session)
        .and_then(|(_, files)| files.get(file)?.book.clone())
        .ok_or("session")?;
    book.resource(index).map(Response::new)
}

#[tauri::command]
pub fn onenote_close(state: State<'_, Import>, session: String) {
    state.login.cancel();
    if let Ok(mut slot) = state.current.lock() {
        if slot.as_ref().is_some_and(|(id, _)| id == &session) {
            slot.take();
        }
    }
}
