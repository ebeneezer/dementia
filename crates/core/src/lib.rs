//! Versioned records shared by native clients and the browser.
use aes_gcm::{
    aead::{Aead, Payload},
    Aes256Gcm, KeyInit, Nonce,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;
use zeroize::Zeroizing;

#[cfg(not(target_arch = "wasm32"))]
pub mod disk;
pub mod document;

pub type Result<T> = std::result::Result<T, &'static str>;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum Line {
    Text { text: String },
    Dash { text: String },
    Task { text: String, checked: bool },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum Content {
    Folder {
        name: String,
    },
    Note {
        folder: Uuid,
        lines: Vec<Line>,
    },
    Directory {
        name: String,
        parent: Option<Uuid>,
        trashed: bool,
    },
    Document {
        folder: Uuid,
        blocks: Vec<document::Block>,
        pinned: bool,
        trashed: bool,
    },
    Deleted,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Record {
    pub version: u32,
    pub id: Uuid,
    pub revision: u64,
    pub modified: u64,
    #[serde(flatten)]
    pub content: Content,
}

impl Record {
    fn validate(&self) -> Result<()> {
        if self.id.is_nil() || self.revision == 0 {
            return Err("unsupported");
        }
        match (self.version, &self.content) {
            (1, Content::Folder { name }) if !name.trim().is_empty() => Ok(()),
            (1, Content::Note { folder, lines }) if !folder.is_nil() && !lines.is_empty() => Ok(()),
            (2, Content::Directory { name, parent, .. })
                if !name.trim().is_empty()
                    && !parent.is_some_and(|id| id.is_nil() || id == self.id) =>
            {
                Ok(())
            }
            (2, Content::Document { folder, blocks, .. })
                if !folder.is_nil() && *folder != self.id =>
            {
                document::validate(blocks)
            }
            (2, Content::Deleted) => Ok(()),
            _ => Err("unsupported"),
        }
    }
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub struct Vault {
    key: Zeroizing<[u8; 32]>,
}

impl Vault {
    pub fn from_key(key: &[u8]) -> Result<Self> {
        Ok(Self {
            key: Zeroizing::new(key.try_into().map_err(|_| "invalid-key")?),
        })
    }

    fn cipher(&self) -> Aes256Gcm {
        Aes256Gcm::new((&*self.key).into())
    }

    // The record ID binds each ciphertext to its storage slot.
    pub fn seal(&self, record: &Record) -> Result<Vec<u8>> {
        record.validate()?;
        let data = Zeroizing::new(serde_json::to_vec(record).map_err(|_| "invalid-record")?);
        let mut nonce = [0; 12];
        getrandom::getrandom(&mut nonce).map_err(|_| "random")?;
        let encrypted = self
            .cipher()
            .encrypt(
                Nonce::from_slice(&nonce),
                Payload {
                    msg: &data,
                    aad: record.id.as_bytes(),
                },
            )
            .map_err(|_| "encryption")?;
        let mut bytes = nonce.to_vec();
        bytes.extend(encrypted);
        Ok(bytes)
    }

    pub fn open(&self, id: Uuid, bytes: &[u8]) -> Result<Record> {
        let (nonce, msg) = bytes.split_at_checked(12).ok_or("truncated")?;
        let data = Zeroizing::new(
            self.cipher()
                .decrypt(
                    Nonce::from_slice(nonce),
                    Payload {
                        msg,
                        aad: id.as_bytes(),
                    },
                )
                .map_err(|_| "decryption")?,
        );
        let record: Record = serde_json::from_slice(&data).map_err(|_| "invalid-record")?;
        record.validate()?;
        if record.id != id {
            return Err("wrong-record");
        }
        Ok(record)
    }
}

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen]
impl Vault {
    #[wasm_bindgen(constructor)]
    pub fn new(key: &[u8]) -> std::result::Result<Vault, JsError> {
        Self::from_key(key).map_err(JsError::new)
    }

    #[wasm_bindgen(js_name = seal)]
    pub fn seal_json(&self, json: &str) -> std::result::Result<Vec<u8>, JsError> {
        let record = serde_json::from_str(json)?;
        self.seal(&record).map_err(JsError::new)
    }

    #[wasm_bindgen(js_name = open)]
    pub fn open_json(&self, id: &str, bytes: &[u8]) -> std::result::Result<String, JsError> {
        let record = self
            .open(Uuid::parse_str(id)?, bytes)
            .map_err(JsError::new)?;
        Ok(serde_json::to_string(&record)?)
    }
}
