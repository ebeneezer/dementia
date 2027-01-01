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
pub mod merge;
pub mod sharing;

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
#[serde(deny_unknown_fields)]
pub struct ProtectedFile {
    id: Uuid,
    size: u64,
    hashes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Protection {
    root: Uuid,
    salt: Uuid,
    body: String,
    files: Vec<ProtectedFile>,
    // Visible inside the encrypted collection, outside this item's own lock.
    // An enclosing folder must never publish a descendant's title.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    devices: Option<String>,
    // A verified owner can move an opaque note to/from the trash. The
    // original flag is still checked against the sealed note when opened.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        rename = "sealedTrash"
    )]
    sealed_trash: Option<bool>,
    // Original parent inside an independently sealed item after a move.
    // The nil UUID represents the top level for directories only.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        rename = "sealedParent"
    )]
    sealed_parent: Option<Uuid>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Record {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub protection: Option<Protection>,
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
        if let Some(lock) = &self.protection {
            let base64 = |s: &str| {
                s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"+/=".contains(&b))
            };
            if let Some(old) = lock.sealed_trash {
                if lock.root != self.id
                    || !matches!(self.content, Content::Document { trashed, .. } if trashed != old)
                {
                    return Err("invalid-protection");
                }
            }
            if let Some(old) = lock.sealed_parent {
                let changed = match self.content {
                    Content::Directory { parent, .. } => old != parent.unwrap_or_default(),
                    Content::Document { folder, .. } => !old.is_nil() && old != folder,
                    _ => false,
                };
                if lock.root != self.id || old == self.id || !changed {
                    return Err("invalid-protection");
                }
            }
            if self.version != 4
                || lock.root.is_nil()
                || lock.salt.is_nil()
                || lock.body.len() < 40
                || !base64(&lock.body)
                || lock.title.as_ref().is_some_and(|s| {
                    lock.root != self.id || s.trim().is_empty() || s.chars().count() > 256
                })
                || lock.devices.as_ref().is_some_and(|s| {
                    lock.root != self.id || s.len() != 80 || !base64(s) || s.contains('=')
                })
                || lock.files.iter().any(|file| {
                    file.id.is_nil()
                        || file.size > 1 << 40
                        || file.hashes.len() as u64 != file.size.div_ceil(1 << 20).max(1)
                        || file.hashes.iter().any(|h| h.len() != 44 || !base64(h))
                })
            {
                return Err("invalid-protection");
            }
            return match &self.content {
                Content::Directory { name, parent, .. }
                    if name.is_empty()
                        && lock.files.is_empty()
                        && !parent.is_some_and(|id| id.is_nil() || id == self.id) =>
                {
                    Ok(())
                }
                Content::Document {
                    folder,
                    blocks,
                    pinned: false,
                    ..
                } if !folder.is_nil() && *folder != self.id && blocks.is_empty() => Ok(()),
                _ => Err("invalid-protection"),
            };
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
            (2 | 3, Content::Document { folder, blocks, .. })
                if !folder.is_nil() && *folder != self.id =>
            {
                document::validate(blocks, self.version)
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
        self.encrypt(record.id.as_bytes(), &data)
    }

    fn encrypt(&self, aad: &[u8], data: &[u8]) -> Result<Vec<u8>> {
        let mut nonce = [0; 12];
        getrandom::getrandom(&mut nonce).map_err(|_| "random")?;
        let encrypted = self
            .cipher()
            .encrypt(Nonce::from_slice(&nonce), Payload { msg: data, aad })
            .map_err(|_| "encryption")?;
        let mut bytes = nonce.to_vec();
        bytes.extend(encrypted);
        Ok(bytes)
    }

    fn decrypt(&self, aad: &[u8], bytes: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
        let (nonce, msg) = bytes.split_at_checked(12).ok_or("truncated")?;
        let data = Zeroizing::new(
            self.cipher()
                .decrypt(Nonce::from_slice(nonce), Payload { msg, aad })
                .map_err(|_| "decryption")?,
        );
        Ok(data)
    }

    // Domain separation from the 16-byte UUID used by regular records.
    pub fn seal_state(&self, slot: &str, json: &str) -> Result<Vec<u8>> {
        self.encrypt(
            format!("dementia/sync/v1/{slot}").as_bytes(),
            json.as_bytes(),
        )
    }

    pub fn open_state(&self, slot: &str, bytes: &[u8]) -> Result<String> {
        let data = self.decrypt(format!("dementia/sync/v1/{slot}").as_bytes(), bytes)?;
        String::from_utf8(data.to_vec()).map_err(|_| "invalid-state")
    }

    pub fn open(&self, id: Uuid, bytes: &[u8]) -> Result<Record> {
        let data = self.decrypt(id.as_bytes(), bytes)?;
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

    #[wasm_bindgen(js_name = sealState)]
    pub fn seal_state_json(&self, slot: &str, json: &str) -> std::result::Result<Vec<u8>, JsError> {
        self.seal_state(slot, json).map_err(JsError::new)
    }

    #[wasm_bindgen(js_name = openState)]
    pub fn open_state_json(
        &self,
        slot: &str,
        bytes: &[u8],
    ) -> std::result::Result<String, JsError> {
        self.open_state(slot, bytes).map_err(JsError::new)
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

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen(js_name = mergeRecords)]
pub fn merge_records(json: &str) -> std::result::Result<String, JsError> {
    let [base, local, remote]: [Record; 3] = serde_json::from_str(json)?;
    Ok(serde_json::to_string(&merge::merge(
        &base, &local, &remote,
    ))?)
}
