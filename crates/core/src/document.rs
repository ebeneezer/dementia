use crate::Result;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use uuid::Uuid;

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mark {
    Bold,
    Italic,
    Underline,
    Strike,
    Yellow,
    Green,
    Blue,
    Pink,
    Purple,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TextColor {
    Red,
    Orange,
    Green,
    Blue,
    Purple,
    Pink,
    Gray,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Font {
    Serif,
    Mono,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TextSize {
    Small,
    Large,
    Xlarge,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Attachment {
    pub id: Uuid,
    pub name: String,
    pub mime: String,
    pub size: u64,
    pub key: String,
    pub small: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotation: Option<u16>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Run {
    pub text: String,
    pub marks: Vec<Mark>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<TextColor>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font: Option<Font>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub size: Option<TextSize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file: Option<Attachment>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Style {
    Title,
    Heading,
    Subheading,
    Text,
    Mono,
    Quote,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum List {
    Text,
    Dash,
    Task,
    Bullet,
    Number,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Paragraph {
    pub id: Uuid,
    pub style: Style,
    pub list: List,
    pub indent: u8,
    pub checked: bool,
    pub folded: bool,
    pub runs: Vec<Run>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum Block {
    Paragraph(Paragraph),
    Table {
        id: Uuid,
        rows: Vec<Vec<Vec<Paragraph>>>,
    },
}

fn validate_paragraph(p: &Paragraph, ids: &mut HashSet<Uuid>, version: u32) -> Result<()> {
    if p.id.is_nil()
        || !ids.insert(p.id)
        || p.indent > 8
        || (p.checked && p.list != List::Task)
        || (p.folded && !matches!(p.style, Style::Heading | Style::Subheading))
    {
        return Err("invalid-paragraph");
    }
    for run in &p.runs {
        if let Some(file) = &run.file {
            if version != 3
                || file.id.is_nil()
                || file.name.trim().is_empty()
                || file.name.len() > 1024
                || file.name.contains(['/', '\\', '\0'])
                || file.mime.len() > 255
                || !file.mime.bytes().all(|b| b.is_ascii_graphic())
                || file.size > 1 << 40
                || !matches!(file.rotation, None | Some(90 | 180 | 270))
                || file.key.len() != 64
                || !file.key.bytes().all(|b| b.is_ascii_hexdigit())
                || run.text != "\u{fffc}"
                || !run.marks.is_empty()
                || run.font.is_some()
                || run.size.is_some()
                || run.color.is_some()
            {
                return Err("invalid-attachment");
            }
        }
        if run.text.is_empty()
            || run.marks.len() > 5
            || run.marks.iter().collect::<HashSet<_>>().len() != run.marks.len()
            || run
                .marks
                .iter()
                .filter(|m| {
                    !matches!(
                        m,
                        Mark::Bold | Mark::Italic | Mark::Underline | Mark::Strike
                    )
                })
                .count()
                > 1
        {
            return Err("invalid-run");
        }
    }
    Ok(())
}

pub fn validate(blocks: &[Block], version: u32) -> Result<()> {
    if blocks.is_empty() {
        return Err("empty-document");
    }
    let mut ids = HashSet::new();
    for block in blocks {
        match block {
            Block::Paragraph(p) => validate_paragraph(p, &mut ids, version)?,
            Block::Table { id, rows } => {
                let width = rows.first().map_or(0, Vec::len);
                if id.is_nil() || !ids.insert(*id) || width == 0 {
                    return Err("invalid-table");
                }
                for row in rows {
                    if row.len() != width {
                        return Err("invalid-table");
                    }
                    for cell in row {
                        if cell.is_empty() {
                            return Err("invalid-cell");
                        }
                        for p in cell {
                            validate_paragraph(p, &mut ids, version)?;
                        }
                    }
                }
            }
        }
    }
    Ok(())
}
