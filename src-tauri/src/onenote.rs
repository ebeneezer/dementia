use dementia_onenote::{auth::Login, Book, Result};
use std::sync::{Arc, Mutex};
use tauri::{
    ipc::{InvokeResponseBody, IpcResponse, Response},
    State,
};

#[derive(Default)]
pub struct Import {
    login: Login,
    current: Mutex<Option<(String, Option<Arc<Book>>)>>,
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
) -> Result<InvokeResponseBody> {
    *state.current.lock().map_err(|_| "session")? = Some((session.clone(), None));
    let picker = rfd::FileDialog::new().add_filter("Microsoft OneNote", &["one", "onepkg"]);
    #[cfg(windows)]
    let picker = picker.set_parent(&_window);
    let Some(path) = picker.pick_file() else {
        return ().body().map_err(|_| "session");
    };
    let book = Book::read(&path)?;
    let body = (&book).body().map_err(|_| "invalid-file")?;
    let mut slot = state.current.lock().map_err(|_| "session")?;
    let (_, source) = slot
        .as_mut()
        .filter(|(id, _)| id == &session)
        .ok_or("cancelled")?;
    *source = Some(Arc::new(book));
    Ok(body)
}

#[tauri::command(async)]
pub fn onenote_resource(
    state: State<'_, Import>,
    session: String,
    index: usize,
) -> Result<Response> {
    let book = state
        .current
        .lock()
        .map_err(|_| "session")?
        .as_ref()
        .filter(|(id, _)| id == &session)
        .and_then(|(_, book)| book.clone())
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
