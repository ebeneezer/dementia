//! Local Apple Notes reader, adapted from obsidianmd/obsidian-importer.
//! See LICENSE-Obsidian.txt for attribution and original sources.
#![cfg(unix)]

pub type Result<T> = std::result::Result<T, &'static str>;

mod catalog;
mod convert;
mod media;
mod proto;
mod storage;
mod table;

use rusqlite::Connection;
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;
use storage::Directory;

#[derive(Default, Serialize)]
pub struct Book {
    sections: Vec<Section>,
    warnings: usize,
    locked: usize,
}

#[derive(Clone, Serialize)]
struct Folder {
    name: String,
    id: String,
}

#[derive(Serialize)]
struct Section {
    path: Vec<Folder>,
    pages: Vec<Page>,
}

#[derive(Serialize)]
struct Page {
    id: String,
    title: String,
    modified: i64,
    created: i64,
    pinned: bool,
}

struct NoteRef {
    pk: i64,
    data: Option<i64>,
    account: String,
    title: String,
    handles: Option<std::ops::Range<usize>>,
}

pub struct Source {
    dir: Directory,
    db: Connection,
    notes: HashMap<String, NoteRef>,
    files: Vec<media::Resource>,
}

impl Source {
    pub fn open(path: &Path) -> Result<(Self, Book)> {
        let dir = Directory::open(path)?;
        let db = dir.connection()?;
        let (notes, book) = catalog::read(&db).map_err(|_| "apple-database")?;
        Ok((
            Self {
                dir,
                db,
                notes,
                files: Vec::new(),
            },
            book,
        ))
    }

    pub fn content(&mut self, id: &str) -> Result<String> {
        // Only non-protected, non-deleted pages in the snapshot have handles.
        let page = self.notes.get(id).ok_or("apple-note")?;
        let mut stmt = self
            .db
            .prepare_cached("SELECT ZDATA FROM ZICNOTEDATA WHERE Z_PK=?1 AND ZNOTE=?2")
            .map_err(|_| "apple-database")?;
        let mut rows = stmt.query((page.data, page.pk)).map_err(|_| "apple-note")?;
        let data = rows
            .next()
            .map_err(|_| "apple-note")?
            .ok_or("apple-note")?
            .get_ref(0)
            .map_err(|_| "apple-note")?
            .as_blob()
            .map_err(|_| "apple-note")?;
        let note = proto::note(data)?;
        let (html, files) = convert::render(self, page, &note)?;
        // Reopening a preview should not grow the native handle list.
        if let Some(range) = &page.handles {
            if range.len() != files.len() {
                return Err("apple-note");
            }
            self.files.splice(range.clone(), files);
        } else if !files.is_empty() {
            let start = self.files.len();
            self.files.extend(files);
            self.notes.get_mut(id).ok_or("apple-note")?.handles = Some(start..self.files.len());
        }
        Ok(html)
    }

    pub fn resource(&self, index: usize) -> Result<Vec<u8>> {
        let file = self.files.get(index).ok_or("missing")?;
        self.dir.read(&file.account, &file.path)
    }
}

#[cfg(test)]
mod tests;
