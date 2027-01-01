use super::{check_package, selection::Selection, Book, Parser, PACKAGE_LIMIT};
use std::{io::Cursor, path::Path, sync::Mutex};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct Notebook(Book);

#[wasm_bindgen]
impl Notebook {
    #[wasm_bindgen(constructor)]
    pub fn open(name: &str, data: Vec<u8>) -> Result<Notebook, JsValue> {
        if data.len() as u64 > PACKAGE_LIMIT {
            return Err("large-file".into());
        }
        let input = Mutex::new(Some(data));
        let parser = Parser::new_with_fs(Selection(&input));
        let book = Book::load(Path::new(name), parser, || {
            let slot = input.lock().map_err(|_| "invalid-file")?;
            check_package(Cursor::new(slot.as_deref().ok_or("invalid-file")?))
        })?;
        Ok(Notebook(book))
    }
    pub fn metadata(&self) -> Result<String, JsValue> {
        serde_json::to_string(&self.0).map_err(|_| "invalid-file".into())
    }
    pub fn resource(&self, index: usize) -> Result<Vec<u8>, JsValue> {
        self.0.resource(index).map_err(Into::into)
    }
}
