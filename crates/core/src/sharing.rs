//! Owner-side selection for sharing an original. This is not a network grant.
use crate::{document::Block, Content, Record, Result};
use std::collections::{BTreeSet, HashMap, HashSet};
use uuid::Uuid;

#[derive(Debug, Default, PartialEq, Eq, serde::Serialize)]
pub struct Scope {
    pub records: BTreeSet<Uuid>,
    pub attachments: BTreeSet<Uuid>,
}

/// Recompute from the owner's complete snapshot after a move or a revision.
/// Return only identifiers. A recipient must never receive the parent chain.
pub fn scope(records: &[Record], root: Uuid, locked: &HashSet<Uuid>) -> Result<Scope> {
    let mut by_id = HashMap::new();
    let mut children = HashMap::<Uuid, Vec<Uuid>>::new();
    for record in records {
        if by_id.insert(record.id, record).is_some() {
            return Err("duplicate-record");
        }
        let parent = match record.content {
            Content::Note { folder, .. } | Content::Document { folder, .. } => Some(folder),
            Content::Directory { parent, .. } => parent,
            _ => None,
        };
        if let Some(id) = parent {
            children.entry(id).or_default().push(record.id);
        }
    }

    // A direct share can't bypass a locked or trashed parent.
    let mut seen = HashSet::new();
    let mut ancestor = Some(root);
    while let Some(id) = ancestor {
        if !seen.insert(id) || locked.contains(&id) {
            return Err("unavailable");
        }
        let record = by_id.get(&id).ok_or("missing-record")?;
        record.validate()?;
        if record.protection.is_some() {
            return Err("unavailable");
        }
        ancestor = match record.content {
            Content::Directory {
                parent,
                trashed: false,
                ..
            } => parent,
            Content::Folder { .. } => None,
            Content::Note { folder, .. }
            | Content::Document {
                folder,
                trashed: false,
                ..
            } if id == root => Some(folder),
            _ => return Err("unavailable"),
        };
    }

    let mut selected = Scope::default();
    let mut pending = vec![root];
    while let Some(id) = pending.pop() {
        let record = by_id[&id];
        record.validate()?;
        if record.protection.is_some() {
            return Err("unavailable");
        }
        if matches!(
            record.content,
            Content::Document { trashed: true, .. } | Content::Directory { trashed: true, .. }
        ) {
            continue;
        }
        if locked.contains(&id) || !selected.records.insert(id) {
            return Err("unavailable");
        }
        match &record.content {
            Content::Directory { .. } | Content::Folder { .. } => {
                if let Some(ids) = children.get(&id) {
                    pending.extend(ids);
                }
            }
            Content::Document { blocks, .. } => {
                let mut collect = |line: &crate::document::Paragraph| {
                    selected.attachments.extend(
                        line.runs
                            .iter()
                            .filter_map(|r| r.file.as_ref().map(|f| f.id)),
                    );
                };
                for block in blocks {
                    match block {
                        Block::Paragraph(line) => collect(line),
                        Block::Table { rows, .. } => {
                            rows.iter().flatten().flatten().for_each(&mut collect)
                        }
                    }
                }
            }
            Content::Note { .. } => (),
            Content::Deleted => return Err("unavailable"),
        }
    }
    Ok(selected)
}

// Keep the same scope and record validation in all four WebViews. The returned
// IDs never include the ancestors inspected for a directly shared note.
#[cfg(target_arch = "wasm32")]
#[wasm_bindgen::prelude::wasm_bindgen(js_name = sharingScope)]
pub fn sharing_scope(json: &str) -> std::result::Result<String, wasm_bindgen::JsError> {
    let (records, root, locked): (Vec<Record>, Uuid, HashSet<Uuid>) = serde_json::from_str(json)?;
    let selected = scope(&records, root, &locked).map_err(wasm_bindgen::JsError::new)?;
    Ok(serde_json::to_string(&selected)?)
}
