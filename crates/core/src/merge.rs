//! Three-way reconciliation. Local revision numbers are never compared across devices.
use crate::document::{Block, Paragraph, Run};
use crate::{Content, Record};
use std::collections::{BTreeMap, BTreeSet};
use uuid::Uuid;

fn choose<T: PartialEq + Clone>(base: &T, a: &T, b: &T) -> Option<T> {
    if a == base {
        Some(b.clone())
    } else if b == base || a == b {
        Some(a.clone())
    } else {
        None
    }
}

fn splice(base: &[char], text: &[char]) -> (usize, usize, String) {
    let start = base.iter().zip(text).take_while(|(a, b)| a == b).count();
    let end = base[start..]
        .iter()
        .rev()
        .zip(text[start..].iter().rev())
        .take_while(|(a, b)| a == b)
        .count();
    (
        start,
        base.len() - end,
        text[start..text.len() - end].iter().collect(),
    )
}

fn text(base: &str, a: &str, b: &str) -> Option<String> {
    if let Some(s) = choose(&base, &a, &b) {
        return Some(s.to_owned());
    }
    let base: Vec<_> = base.chars().collect();
    let mut x = splice(&base, &a.chars().collect::<Vec<_>>());
    let mut y = splice(&base, &b.chars().collect::<Vec<_>>());
    if x.0 > y.0 {
        std::mem::swap(&mut x, &mut y);
    }
    // A simultaneous insertion at the same offset has no reliable ordering.
    if x.1 > y.0 || x.0 == y.0 {
        return None;
    }
    Some(
        base[..x.0]
            .iter()
            .copied()
            .chain(x.2.chars())
            .chain(base[x.1..y.0].iter().copied())
            .chain(y.2.chars())
            .chain(base[y.1..].iter().copied())
            .collect(),
    )
}

fn runs(base: &[Run], a: &[Run], b: &[Run]) -> Option<Vec<Run>> {
    if let Some(r) = choose(&base, &a, &b) {
        return Some(r.to_vec());
    }
    if a.len() != base.len() || b.len() != base.len() {
        return None;
    }
    base.iter()
        .zip(a)
        .zip(b)
        .map(|((old, left), right)| {
            Some(Run {
                file: choose(&old.file, &left.file, &right.file)?,
                text: text(&old.text, &left.text, &right.text)?,
                marks: choose(&old.marks, &left.marks, &right.marks)?,
                color: choose(&old.color, &left.color, &right.color)?,
                font: choose(&old.font, &left.font, &right.font)?,
                size: choose(&old.size, &left.size, &right.size)?,
            })
        })
        .collect()
}

fn paragraph(base: &Paragraph, a: &Paragraph, b: &Paragraph) -> Option<Paragraph> {
    if a.id != base.id || b.id != base.id {
        return None;
    }
    Some(Paragraph {
        id: base.id,
        style: choose(&base.style, &a.style, &b.style)?,
        list: choose(&base.list, &a.list, &b.list)?,
        indent: choose(&base.indent, &a.indent, &b.indent)?,
        checked: choose(&base.checked, &a.checked, &b.checked)?,
        folded: choose(&base.folded, &a.folded, &b.folded)?,
        runs: runs(&base.runs, &a.runs, &b.runs)?,
    })
}

fn id(block: &Block) -> Uuid {
    match block {
        Block::Paragraph(p) => p.id,
        Block::Table { id, .. } => *id,
    }
}

fn block(base: &Block, a: &Block, b: &Block) -> Option<Block> {
    if let Some(v) = choose(base, a, b) {
        return Some(v);
    }
    match (base, a, b) {
        (Block::Paragraph(old), Block::Paragraph(x), Block::Paragraph(y)) => {
            paragraph(old, x, y).map(Block::Paragraph)
        }
        (Block::Table { id, rows }, Block::Table { rows: x, .. }, Block::Table { rows: y, .. }) => {
            // Different cell edits are independent. Never guess after a grid reshape.
            let mut merged = rows.clone();
            if x.len() != rows.len() || y.len() != rows.len() {
                return None;
            }
            for (i, row) in merged.iter_mut().enumerate() {
                if x[i].len() != row.len() || y[i].len() != row.len() {
                    return None;
                }
                for (j, cell) in row.iter_mut().enumerate() {
                    let (left, right) = (&x[i][j], &y[i][j]);
                    if let Some(next) = choose(cell, left, right) {
                        *cell = next;
                        continue;
                    }
                    if left.len() != cell.len() || right.len() != cell.len() {
                        return None;
                    }
                    for (k, p) in cell.iter_mut().enumerate() {
                        *p = paragraph(p, &left[k], &right[k])?;
                    }
                }
            }
            Some(Block::Table {
                id: *id,
                rows: merged,
            })
        }
        _ => None,
    }
}

fn index(list: &[Block]) -> BTreeMap<Uuid, &Block> {
    list.iter().map(|b| (id(b), b)).collect()
}

fn blocks(base: &[Block], a: &[Block], b: &[Block]) -> Option<Vec<Block>> {
    let (old, left, right) = (index(base), index(a), index(b));
    let mut kept = BTreeMap::new();
    for (&key, &prev) in &old {
        match (left.get(&key), right.get(&key)) {
            (Some(x), Some(y)) => {
                kept.insert(key, block(prev, x, y)?);
            }
            (Some(x), None) | (None, Some(x)) if *x != prev => return None,
            _ => {}
        }
    }
    let order = |list: &[Block]| {
        list.iter()
            .map(id)
            .filter(|key| kept.contains_key(key))
            .collect::<Vec<_>>()
    };
    let common = choose(&order(base), &order(a), &order(b))?;
    // Attach each insertion to its preceding surviving paragraph. Concurrent
    // groups at one boundary have a deterministic order on every client.
    let mut groups: BTreeMap<Option<Uuid>, BTreeSet<Vec<Uuid>>> = BTreeMap::new();
    let mut added = BTreeMap::new();
    for list in [a, b] {
        let mut anchor = None;
        let mut group = Vec::new();
        for entry in list {
            let key = id(entry);
            if kept.contains_key(&key) {
                if !group.is_empty() {
                    groups
                        .entry(anchor)
                        .or_default()
                        .insert(std::mem::take(&mut group));
                }
                anchor = Some(key);
            } else if !old.contains_key(&key) {
                if added.insert(key, entry).is_some_and(|other| other != entry) {
                    return None;
                }
                group.push(key);
            }
        }
        if !group.is_empty() {
            groups.entry(anchor).or_default().insert(group);
        }
    }
    let mut result = Vec::new();
    for anchor in std::iter::once(None).chain(common.into_iter().map(Some)) {
        if let Some(key) = anchor {
            result.push(kept.remove(&key)?);
        }
        for group in groups.remove(&anchor).unwrap_or_default() {
            for key in group {
                result.push(added.remove(&key)?.clone());
            }
        }
    }
    Some(result)
}

/// None is an explicit conflict. The caller must retain both copies.
pub fn merge(base: &Record, a: &Record, b: &Record) -> Option<Record> {
    for entry in [base, a, b] {
        if entry.id != base.id || !matches!(entry.version, 2 | 3) {
            return None;
        }
        entry.validate().ok()?;
    }
    let content = if let Some(chosen) = choose(&base.content, &a.content, &b.content) {
        chosen
    } else {
        match (&base.content, &a.content, &b.content) {
            (
                Content::Document {
                    folder,
                    blocks: old,
                    pinned,
                    trashed,
                },
                Content::Document {
                    folder: f1,
                    blocks: x,
                    pinned: p1,
                    trashed: t1,
                },
                Content::Document {
                    folder: f2,
                    blocks: y,
                    pinned: p2,
                    trashed: t2,
                },
            ) if t1 == t2 => Content::Document {
                folder: choose(folder, f1, f2)?,
                blocks: blocks(old, x, y)?,
                pinned: choose(pinned, p1, p2)?,
                trashed: choose(trashed, t1, t2)?,
            },
            (
                Content::Directory {
                    name,
                    parent,
                    trashed,
                },
                Content::Directory {
                    name: n1,
                    parent: p1,
                    trashed: t1,
                },
                Content::Directory {
                    name: n2,
                    parent: p2,
                    trashed: t2,
                },
            ) if t1 == t2 => Content::Directory {
                name: choose(name, n1, n2)?,
                parent: choose(parent, p1, p2)?,
                trashed: choose(trashed, t1, t2)?,
            },
            _ => return None,
        }
    };
    let merged = Record {
        version: if matches!(content, Content::Document { .. }) {
            a.version.max(b.version)
        } else {
            2
        },
        content,
        modified: a.modified.max(b.modified),
        ..a.clone()
    };
    merged.validate().ok()?;
    Some(merged)
}
