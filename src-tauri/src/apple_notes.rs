use dementia_apple_notes::{Book, Result, Source};
use std::sync::Mutex;
use tauri::{ipc::Response, State};

#[derive(Default)]
pub struct Import(Mutex<Option<(String, Option<Source>)>>);

impl Import {
    fn with<T>(&self, session: &str, action: impl FnOnce(&mut Source) -> Result<T>) -> Result<T> {
        let mut current = self.0.lock().map_err(|_| "session")?;
        let source = current
            .as_mut()
            .filter(|(id, _)| id == session)
            .and_then(|(_, source)| source.as_mut())
            .ok_or("cancelled")?;
        action(source)
    }

    fn close(&self, session: &str) {
        if let Ok(mut current) = self.0.lock() {
            if current.as_ref().is_some_and(|(id, _)| id == session) {
                current.take();
            }
        }
    }
}

#[tauri::command(async)]
pub fn apple_notes_open(state: State<'_, Import>, session: String) -> Result<Option<Book>> {
    let path = std::env::home_dir()
        .ok_or("apple-access")?
        .join("Library/Group Containers/group.com.apple.notes");
    *state.inner().0.lock().map_err(|_| "session")? = Some((session.clone(), None));
    let selected = rfd::FileDialog::new()
        .set_directory(&path)
        .set_title("group.com.apple.notes")
        .pick_folder();
    let Some(selected) = selected else {
        state.close(&session);
        return Ok(None);
    };
    if selected != path {
        state.close(&session);
        return Err("apple-folder");
    }
    // The import dialog can be closed while the system picker is open.
    if !state
        .inner()
        .0
        .lock()
        .map_err(|_| "session")?
        .as_ref()
        .is_some_and(|(id, _)| id == &session)
    {
        return Err("cancelled");
    }
    let (source, book) = Source::open(&selected)?;
    let mut current = state.inner().0.lock().map_err(|_| "session")?;
    let (_, slot) = current
        .as_mut()
        .filter(|(id, _)| id == &session)
        .ok_or("cancelled")?;
    *slot = Some(source);
    Ok(Some(book))
}

#[tauri::command(async)]
pub fn apple_notes_content(
    state: State<'_, Import>,
    session: String,
    id: String,
) -> Result<String> {
    state.with(&session, |s| s.content(&id))
}

#[tauri::command(async)]
pub fn apple_notes_resource(
    state: State<'_, Import>,
    session: String,
    index: usize,
) -> Result<Response> {
    state
        .with(&session, |s| s.resource(index))
        .map(Response::new)
}

#[tauri::command(async)]
pub fn apple_notes_close(state: State<'_, Import>, session: String) {
    state.close(&session);
}
