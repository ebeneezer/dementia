//! Read-only OneNote sources. No plaintext export directory or Obsidian runtime.
#[cfg(not(target_arch = "wasm32"))]
pub mod auth;
#[cfg(target_arch = "wasm32")]
mod portable;
mod selection;

use onenote_parser::{
    contents::{
        Content, EmbeddedFile, EmbeddedObject, FileDataStatus, Image, Ink, OutlineElement,
        OutlineItem, RichText,
    },
    page::{Page, PageContent},
    section::{Section, SectionEntry},
    Parser,
};
use serde::Serialize;
use std::{
    fmt::Write,
    io::{Read, Seek},
    path::Path,
};
use typed_path::TypedPath;

pub type Result<T> = std::result::Result<T, &'static str>;

// The package reader expands the entire cabinet in memory. Individual .one
// files are lazy and do not have this limit.
const PACKAGE_LIMIT: u64 = 256_000_000;
const RESOURCE_LIMIT: u64 = 128_000_000;

#[derive(Default, Serialize)]
pub struct Book {
    pub sections: Vec<SourceSection>,
    pub warnings: usize,
    #[serde(skip)]
    files: Vec<Resource>,
}

#[derive(Clone, Serialize)]
pub struct Folder {
    id: String,
    name: String,
}

#[derive(Serialize)]
pub struct SourceSection {
    path: Vec<Folder>,
    pages: Vec<SourcePage>,
    warnings: usize,
}

#[derive(Serialize)]
pub struct SourcePage {
    id: String,
    title: String,
    modified: i64,
    html: String,
}

enum Resource {
    Image(Image),
    File(EmbeddedFile),
}

fn check_package(file: impl Read + Seek) -> Result<usize> {
    let cab = cab::Cabinet::new(file).map_err(|_| "invalid-file")?;
    let mut total = 0u64;
    let mut count = 0usize;
    for entry in cab.folder_entries().flat_map(|f| f.file_entries()) {
        total += u64::from(entry.uncompressed_size());
        if total > PACKAGE_LIMIT {
            return Err("large-package");
        }
        if entry.name().to_ascii_lowercase().ends_with(".one")
            && !entry
                .name()
                .split(['/', '\\'])
                .any(|s| s.eq_ignore_ascii_case("OneNote_RecycleBin"))
        {
            count += 1;
        }
    }
    Ok(count)
}

impl Book {
    #[cfg(not(target_arch = "wasm32"))]
    pub fn read(path: &Path) -> Result<Self> {
        let parser = Parser::new_with_fs(selection::Selection(path));
        Self::load(path, parser, || {
            let file = std::fs::File::open(path).map_err(|_| "invalid-file")?;
            if file.metadata().map_err(|_| "invalid-file")?.len() > PACKAGE_LIMIT {
                return Err("large-package");
            }
            check_package(file)
        })
    }

    fn load(
        path: &Path,
        parser: Parser<impl onenote_parser::FileSystem>,
        check_package: impl FnOnce() -> Result<usize>,
    ) -> Result<Self> {
        let mut book = Self::default();
        let stem = path.file_stem().unwrap_or_default().to_string_lossy();
        match path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase()
            .as_str()
        {
            "one" => {
                // Use the literal basename for sections without embedded names.
                // The selected OS path is kept separately for all actual I/O.
                let name = format!("{stem}.one");
                let section = parser
                    .parse_section(TypedPath::unix(name.as_bytes()))
                    .map_err(|_| "invalid-file")?;
                book.section(&[], &section);
                if section.display_name().trim().is_empty() {
                    book.sections[0].path[0].name = stem.into_owned();
                }
            }
            "onepkg" => {
                let count = check_package()?;
                let notebook = parser
                    .parse_package(TypedPath::unix(b"Notebook.onepkg"))
                    .map_err(|_| "invalid-file")?;
                book.warnings = notebook.report().warnings().len();
                let root = Folder {
                    id: notebook.file_identity().to_string(),
                    name: path
                        .file_stem()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .into_owned(),
                };
                book.entries(&[root], notebook.entries());
                book.warnings = book.warnings.max(count.saturating_sub(book.sections.len()));
            }
            _ => return Err("invalid-file"),
        }
        if book.sections.is_empty() {
            return Err("invalid-file");
        }
        Ok(book)
    }

    fn entries(&mut self, path: &[Folder], entries: &[SectionEntry]) {
        for entry in entries {
            match entry {
                SectionEntry::Section(section) => self.section(path, section),
                SectionEntry::SectionGroup(group) => {
                    let mut next = path.to_vec();
                    next.push(Folder {
                        id: group.file_identity().to_string(),
                        name: group.display_name().into(),
                    });
                    self.entries(&next, group.entries());
                }
            }
        }
    }

    fn section(&mut self, parent: &[Folder], section: &Section) {
        let mut path = parent.to_vec();
        path.push(Folder {
            id: section.file_identity().to_string(),
            name: section.display_name().into(),
        });
        let pages = section
            .page_series()
            .iter()
            .flat_map(|series| series.pages())
            .map(|page| self.page(page))
            .collect();
        self.sections.push(SourceSection {
            path,
            pages,
            warnings: section.report().warnings().len(),
        });
    }

    pub fn resource(&self, index: usize) -> Result<Vec<u8>> {
        let (reader, size) = match self.files.get(index) {
            Some(Resource::Image(image)) if image.data_status() == FileDataStatus::Available => (
                image.read().ok_or("missing")?,
                image.size().ok_or("missing")?,
            ),
            Some(Resource::File(file)) if file.data_status() == FileDataStatus::Available => {
                (file.read(), file.size())
            }
            _ => return Err("missing"),
        };
        if size > RESOURCE_LIMIT {
            return Err("large-file");
        }
        let mut bytes = Vec::new();
        reader
            .take(size + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| "missing")?;
        if bytes.len() as u64 != size {
            return Err("missing");
        }
        Ok(bytes)
    }

    // Only the inert converter sees this markup. Escape all source text,
    // including file names, and never expose local paths to the WebView.
    fn page(&mut self, page: &Page) -> SourcePage {
        let mut html = String::new();
        if page.contents().len() > 1 {
            html.push_str("<div data-layout></div>");
        }
        for item in page.contents() {
            match item {
                PageContent::Outline(outline) => self.items(&mut html, outline.items(), 0),
                PageContent::EmbeddedFile(file) => self.file(&mut html, file),
                PageContent::Image(image) => self.image(&mut html, image),
                PageContent::Ink(drawing) => ink(&mut html, drawing),
                PageContent::Unknown => html.push_str("<div data-unknown></div>"),
            }
        }
        if let Some(ink) = page.ink_recognition() {
            let _ = write!(html, "<p data-ink>{}</p>", escape(&ink.text()));
        }
        SourcePage {
            id: page.link_target_id().into(),
            title: page.title_text().unwrap_or_default().into(),
            modified: page.updated_time().unix_timestamp().saturating_mul(1000),
            html,
        }
    }

    fn file(&mut self, html: &mut String, file: &EmbeddedFile) {
        let _ = write!(
            html,
            r#"<object data="local:{}" data-attachment="{}"></object>"#,
            self.files.len(),
            escape(file.filename())
        );
        self.files.push(Resource::File(file.clone()));
    }

    fn image(&mut self, html: &mut String, image: &Image) {
        // Keep the extension hint separate so unnamed pictures can be named
        // from the actual format once the importer reads their bytes.
        let extension = image
            .extension()
            .unwrap_or_default()
            .trim_start_matches('.');
        let _ = write!(
            html,
            r#"<img src="local:{}" data-attachment="{}" data-extension="{}">"#,
            self.files.len(),
            escape(image.image_filename().unwrap_or_default()),
            escape(extension)
        );
        self.files.push(Resource::Image(image.clone()));
        if !image.embeds().is_empty() {
            html.push_str("<div data-unknown></div>");
        }
    }

    fn items(&mut self, html: &mut String, items: &[OutlineItem], depth: usize) {
        for item in items {
            match item {
                OutlineItem::Group(group) => self.items(html, group.outlines(), depth + 1),
                OutlineItem::Element(element) => self.element(html, element, depth),
            }
        }
    }

    fn element(&mut self, html: &mut String, element: &OutlineElement, depth: usize) {
        for item in element.contents() {
            match item {
                Content::RichText(text) => {
                    let list = element
                        .list_contents()
                        .first()
                        .map(|l| {
                            if l.list_format().first() == Some(&'\u{fffd}') {
                                "number"
                            } else {
                                "bullet"
                            }
                        })
                        .unwrap_or("text");
                    rich_text(html, text, depth, list);
                    for object in text.embedded_objects() {
                        if let EmbeddedObject::Ink(container) = object {
                            ink(html, container.ink())
                        }
                    }
                }
                Content::Image(image) => self.image(html, image),
                Content::EmbeddedFile(file) => self.file(html, file),
                Content::Ink(drawing) => ink(html, drawing),
                Content::Unknown => html.push_str("<div data-unknown></div>"),
                Content::Table(table) => {
                    html.push_str("<table>");
                    for row in table.contents() {
                        html.push_str("<tr>");
                        for cell in row.contents() {
                            html.push_str("<td>");
                            for child in cell.contents() {
                                self.element(html, child, 0)
                            }
                            html.push_str("</td>");
                        }
                        html.push_str("</tr>");
                    }
                    html.push_str("</table>");
                }
            }
        }
        self.items(html, element.children(), depth + 1);
    }
}

// Convert page offsets (half-inches) and stroke paths to the same ink
// units (hundredths of a millimeter). No source markup is emitted.
fn ink(html: &mut String, drawing: &Ink) {
    for group in drawing.child_groups() {
        ink(html, group)
    }
    let x = drawing.offset_horizontal().unwrap_or_default() * 1270.;
    let y = drawing.offset_vertical().unwrap_or_default() * 1270.;
    for stroke in drawing.ink_strokes() {
        html.push_str(r#"<div data-ink=""#);
        for (i, point) in stroke.absolute_path().iter().enumerate() {
            if i > 0 {
                html.push(',')
            }
            let _ = write!(html, "{:.1} {:.1}", x + point.x(), y + point.y());
        }
        html.push_str(r#""></div>"#);
    }
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn rich_text(html: &mut String, text: &RichText, depth: usize, list: &str) {
    let tag = match text.paragraph_style().style_id() {
        Some("h1" | "h2") => "h2",
        Some("h3" | "h4" | "h5" | "h6") => "h3",
        _ => "p",
    };
    let _ = write!(html, r#"<{tag} data-indent="{depth}" data-list="{list}""#);
    if let Some(task) = text.note_tags().iter().find(|t| {
        t.item_status().task_tag() || t.definition().is_some_and(|d| d.shape().is_checkable())
    }) {
        html.push_str(if task.item_status().completed() {
            r#" data-tag="to-do:completed""#
        } else {
            r#" data-tag="to-do""#
        });
    }
    if !text.embedded_objects().is_empty() {
        html.push_str(" data-ink");
    }
    if !text.math_inline_objects().is_empty() {
        html.push_str(" data-unknown");
    }
    html.push('>');
    let chars: Vec<_> = text.text().encode_utf16().collect();
    let mut start = 0;
    for (i, end) in text
        .text_run_indices()
        .iter()
        .map(|&v| v as usize)
        .chain([chars.len()])
        .enumerate()
    {
        let end = end.clamp(start, chars.len());
        let style = text
            .text_run_formatting()
            .get(i)
            .unwrap_or(text.paragraph_style());
        if !style.hidden() && end > start {
            let marks = [
                ("b", style.bold()),
                ("i", style.italic()),
                ("u", style.underline()),
                ("s", style.strikethrough()),
                ("mark", style.highlight().is_some()),
            ];
            for (name, on) in marks {
                if on {
                    let _ = write!(html, "<{name}>");
                }
            }
            html.push_str(&escape(&String::from_utf16_lossy(&chars[start..end])));
            for (name, on) in marks.into_iter().rev() {
                if on {
                    let _ = write!(html, "</{name}>");
                }
            }
        }
        start = end;
    }
    for link in text.hyperlinks() {
        let _ = write!(html, r#"<a href="{}"></a>"#, escape(link.target()));
    }
    let _ = write!(html, "</{tag}>");
}
