// The file picker hands us one file. No other path can be read or written.
// Hand the allocation to the parser once, without another full copy.
use super::{check_package, Book, Parser, PACKAGE_LIMIT};
use onenote_parser::FileSystem;
use std::{
    io::{self, Cursor, Read},
    path::Path,
    sync::Mutex,
};
use typed_path::{TypedPath, TypedPathBuf};
use wasm_bindgen::prelude::*;

#[derive(Clone, Copy)]
struct Selection<'a>(&'a Mutex<Option<Vec<u8>>>);

impl FileSystem for Selection<'_> {
    fn read_file(&self, _: TypedPath) -> io::Result<Vec<u8>> {
        self.0
            .lock()
            .ok()
            .and_then(|mut slot| slot.take())
            .ok_or_else(|| io::ErrorKind::NotFound.into())
    }
    fn read_dir(&self, _: TypedPath) -> io::Result<Vec<TypedPathBuf>> {
        Err(io::ErrorKind::Unsupported.into())
    }
    fn canonicalize(&self, _: TypedPath) -> io::Result<TypedPathBuf> {
        Err(io::ErrorKind::Unsupported.into())
    }
    fn is_directory(&self, _: TypedPath) -> io::Result<bool> {
        Ok(false)
    }
    fn exists(&self, _: TypedPath) -> io::Result<bool> {
        Ok(false)
    }
    fn write_file(&self, _: TypedPath, _: &[u8]) -> io::Result<()> {
        Err(io::ErrorKind::PermissionDenied.into())
    }
    fn stream_to_file(&self, _: TypedPath, _: &mut dyn Read) -> io::Result<()> {
        Err(io::ErrorKind::PermissionDenied.into())
    }
    fn make_dir(&self, _: TypedPath) -> io::Result<()> {
        Err(io::ErrorKind::PermissionDenied.into())
    }
}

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
