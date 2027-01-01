//! Projection of apple-notes/descriptor.ts (Three Planets Software, MIT).
//! Only the fields consumed by the reader are decoded. No protoc at build time.
use crate::Result;
use flate2::read::{GzDecoder, ZlibDecoder};
use prost::Message;
use std::io::Read;

const LIMIT: u64 = 16_000_000;

fn inflate(blob: &[u8]) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    let decoder: Box<dyn Read + '_> = if blob.starts_with(&[31, 139]) {
        Box::new(GzDecoder::new(blob))
    } else {
        Box::new(ZlibDecoder::new(blob))
    };
    decoder
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "apple-note")?;
    if bytes.len() as u64 > LIMIT {
        return Err("large-file");
    }
    Ok(bytes)
}

pub fn note(blob: &[u8]) -> Result<Note> {
    let bytes = inflate(blob)?;
    // NoteConverter operates on a Document. Some stores wrap it in NoteStoreProto.
    Document::decode(&*bytes)
        .ok()
        .and_then(|d| d.note)
        .or_else(|| Store::decode(&*bytes).ok()?.document?.note)
        .filter(|note| !note.text.is_empty())
        .ok_or("apple-note")
}

pub fn merged(blob: &[u8]) -> Result<Data> {
    Merged::decode(&*inflate(blob)?)
        .ok()
        .and_then(|d| d.object?.data)
        .ok_or("apple-note")
}

#[derive(Clone, PartialEq, Message)]
pub struct Store {
    #[prost(message, optional, tag = "2")]
    pub document: Option<Document>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Document {
    #[prost(message, optional, tag = "3")]
    pub note: Option<Note>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Note {
    #[prost(string, tag = "2")]
    pub text: String,
    #[prost(message, repeated, tag = "5")]
    pub runs: Vec<Run>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Run {
    #[prost(uint32, tag = "1")]
    pub length: u32,
    #[prost(message, optional, tag = "2")]
    pub style: Option<Style>,
    #[prost(int32, tag = "5")]
    pub weight: i32,
    #[prost(bool, tag = "6")]
    pub underline: bool,
    #[prost(bool, tag = "7")]
    pub strike: bool,
    #[prost(int32, tag = "8")]
    pub baseline: i32,
    #[prost(string, tag = "9")]
    pub link: String,
    #[prost(message, optional, tag = "12")]
    pub attachment: Option<Attachment>,
    #[prost(int32, tag = "14")]
    pub emphasis: i32,
}

#[derive(Clone, PartialEq, Message)]
pub struct Style {
    #[prost(int32, optional, tag = "1", default = "-1")]
    pub kind: Option<i32>,
    #[prost(int32, tag = "2")]
    pub alignment: i32,
    #[prost(int32, tag = "4")]
    pub indent: i32,
    #[prost(message, optional, tag = "5")]
    pub checklist: Option<Checklist>,
    #[prost(bool, tag = "8")]
    pub quote: bool,
}

#[derive(Clone, PartialEq, Message)]
pub struct Checklist {
    #[prost(bool, tag = "2")]
    pub done: bool,
}

#[derive(Clone, PartialEq, Message)]
pub struct Attachment {
    #[prost(string, tag = "1")]
    pub id: String,
    #[prost(string, tag = "2")]
    pub uti: String,
}

#[derive(Clone, PartialEq, Message)]
pub struct Merged {
    #[prost(message, optional, tag = "2")]
    pub object: Option<MergedObject>,
}

#[derive(Clone, PartialEq, Message)]
pub struct MergedObject {
    #[prost(message, optional, tag = "3")]
    pub data: Option<Data>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Data {
    #[prost(message, repeated, tag = "3")]
    pub objects: Vec<Object>,
    #[prost(string, repeated, tag = "4")]
    pub keys: Vec<String>,
    #[prost(string, repeated, tag = "5")]
    pub types: Vec<String>,
    #[prost(bytes = "vec", repeated, tag = "6")]
    pub uuids: Vec<Vec<u8>>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Object {
    #[prost(message, optional, tag = "6")]
    pub dictionary: Option<Dictionary>,
    #[prost(message, optional, tag = "10")]
    pub note: Option<Note>,
    #[prost(message, optional, tag = "13")]
    pub map: Option<Map>,
    #[prost(message, optional, tag = "16")]
    pub set: Option<OrderedSet>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Map {
    #[prost(uint32, tag = "1")]
    pub kind: u32,
    #[prost(message, repeated, tag = "3")]
    pub entries: Vec<Entry>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Entry {
    #[prost(uint32, tag = "1")]
    pub key: u32,
    #[prost(message, optional, tag = "2")]
    pub value: Option<Id>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Id {
    #[prost(uint64, optional, tag = "2")]
    pub uuid_index: Option<u64>,
    #[prost(string, tag = "4")]
    pub string: String,
    #[prost(uint32, optional, tag = "6")]
    pub index: Option<u32>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Dictionary {
    #[prost(message, repeated, tag = "1")]
    pub elements: Vec<Element>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Element {
    #[prost(message, optional, tag = "1")]
    pub key: Option<Id>,
    #[prost(message, optional, tag = "2")]
    pub value: Option<Id>,
}

#[derive(Clone, PartialEq, Message)]
pub struct OrderedSet {
    #[prost(message, optional, tag = "1")]
    pub ordering: Option<Ordering>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Ordering {
    #[prost(message, optional, tag = "1")]
    pub array: Option<Array>,
    #[prost(message, optional, tag = "2")]
    pub contents: Option<Dictionary>,
}

#[derive(Clone, PartialEq, Message)]
pub struct Array {
    #[prost(message, repeated, tag = "2")]
    pub attachments: Vec<CellId>,
}

#[derive(Clone, PartialEq, Message)]
pub struct CellId {
    #[prost(bytes = "vec", tag = "2")]
    pub uuid: Vec<u8>,
}
