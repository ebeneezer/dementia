//! Obsidian Importer NoteConverter adapted to Dementia's inert HTML reader.
//! Attribute lengths are NSString (UTF-16) units, never UTF-8 byte offsets.
use super::{
    media::{self, Item, Resource},
    proto::{Note, Run, Style},
    NoteRef, Result, Source,
};
use std::fmt::Write;

const HTML_LIMIT: usize = 16_000_000;

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn length(text: &str, mut units: u32) -> Result<usize> {
    for (offset, c) in text.char_indices() {
        if units == 0 {
            return Ok(offset);
        }
        units = units
            .checked_sub(c.len_utf16() as u32)
            .ok_or("apple-note")?;
    }
    if units == 0 {
        Ok(text.len())
    } else {
        Err("apple-note")
    }
}

struct Writer<'a> {
    source: &'a Source,
    page: &'a NoteRef,
    html: String,
    files: Vec<Resource>,
    paragraph: Option<&'static str>,
}

impl Writer<'_> {
    fn start(&mut self, style: Option<&Style>) {
        if self.paragraph.is_some() {
            return;
        }
        let kind = style.and_then(|s| s.kind).unwrap_or(-1);
        let tag = if style.is_some_and(|s| s.quote) {
            "blockquote"
        } else {
            match kind {
                0 => "h1",
                1 => "h2",
                2 => "h3",
                4 => "pre",
                _ => "p",
            }
        };
        self.paragraph = Some(tag);
        self.html.push('<');
        self.html.push_str(tag);
        match kind {
            100 | 101 => self.html.push_str(" data-list=\"bullet\""),
            102 => self.html.push_str(" data-list=\"number\""),
            103 if style
                .and_then(|s| s.checklist.as_ref())
                .is_some_and(|c| c.done) =>
            {
                self.html.push_str(" data-tag=\"to-do:completed\"")
            }
            103 => self.html.push_str(" data-tag=\"to-do\""),
            -1 | 0 | 1 | 2 | 4 => (),
            _ => self.html.push_str(" data-unknown"),
        }
        if let Some(style) = style {
            if style.indent > 0 {
                let _ = write!(self.html, " data-indent=\"{}\"", style.indent.min(8));
            }
            if style.alignment != 0 {
                self.html.push_str(" data-unknown");
            }
        }
        self.html.push('>');
    }

    fn end(&mut self) {
        if let Some(tag) = self.paragraph.take() {
            let _ = write!(self.html, "</{tag}>");
        }
    }

    fn link(&mut self, label: &str, url: &str) {
        let url = url.trim();
        let lower = url.to_ascii_lowercase();
        let mut text = label;
        if let Some(target) = lower.strip_prefix("applenotes:note/") {
            let id = target.split('?').next().unwrap_or_default();
            if let Some(linked) = self.source.notes.get(&format!("apple:{id}")) {
                if text.is_empty() {
                    text = &linked.title;
                }
            } else {
                self.html.push_str("<span data-unknown></span>");
            }
        } else if !["https://", "http://", "mailto:"]
            .iter()
            .any(|prefix| lower.starts_with(prefix))
        {
            let _ = write!(self.html, "<span data-unknown>{}</span>", escape(label));
            return;
        }
        let _ = write!(
            self.html,
            "<a href=\"{}\">{}</a>",
            escape(url),
            escape(if text.is_empty() { url } else { text })
        );
    }

    fn text(&mut self, run: &Run, value: &str) {
        self.start(run.style.as_ref());
        let marks = [
            ("b", matches!(run.weight, 1 | 3)),
            ("i", matches!(run.weight, 2 | 3)),
            ("u", run.underline),
            ("s", run.strike),
            ("mark", run.emphasis > 0),
        ];
        for (tag, _) in marks.iter().filter(|(_, on)| *on) {
            let _ = write!(self.html, "<{tag}>");
        }
        if run.baseline != 0 {
            self.html.push_str("<span data-unknown></span>");
        }
        if run.link.is_empty() {
            self.html.push_str(&escape(value));
        } else {
            self.link(value, &run.link);
        }
        for (tag, _) in marks.iter().rev().filter(|(_, on)| *on) {
            let _ = write!(self.html, "</{tag}>");
        }
    }

    fn attachment(&mut self, run: &Run, in_cell: bool) -> Result<()> {
        let item = run
            .attachment
            .as_ref()
            .ok_or("missing")
            .and_then(|a| media::resolve(self.source, self.page, a));
        if let Ok(Item::Table(data)) = item {
            self.end();
            if in_cell {
                return Err("apple-note");
            }
            let table = data.table().ok_or("apple-note")?;
            self.html.push_str("<table>");
            for row in table {
                self.html.push_str("<tr>");
                for cell in row {
                    self.html.push_str("<td>");
                    if let Some(cell) = cell {
                        self.note(cell, true)?;
                    }
                    self.html.push_str("</td>");
                }
                self.html.push_str("</tr>");
            }
            self.html.push_str("</table>");
            return Ok(());
        }
        self.start(run.style.as_ref());
        match item {
            Ok(Item::Text(text)) if !text.is_empty() => self.html.push_str(&escape(&text)),
            Ok(Item::Link(text, url)) => self.link(&text, &url),
            Ok(Item::Files(files)) => {
                for file in files {
                    let mime = mime_guess::from_path(&file.name).first_or_octet_stream();
                    let start = self
                        .page
                        .handles
                        .as_ref()
                        .map_or(self.source.files.len(), |r| r.start);
                    let index = start + self.files.len();
                    let _ = write!(
                        self.html,
                        "<object data=\"local:{index}\" data-attachment=\"{}\" type=\"{mime}\"></object>",
                        escape(&file.name),
                    );
                    self.files.push(file);
                }
            }
            Err("large-file") => return Err("large-file"),
            // Missing resources keep the page retryable in the import dialog.
            _ => self.html.push_str("<object data-unknown></object>"),
        }
        Ok(())
    }

    fn fragment(&mut self, run: &Run, text: &str, in_cell: bool) -> Result<()> {
        let mut rest = text;
        for (offset, c) in text.match_indices(['\n', '\u{2028}', '\u{2029}', '\u{fffc}']) {
            let value = &text[text.len() - rest.len()..offset];
            if !value.is_empty() {
                self.text(run, value);
            }
            if c == "\u{fffc}" {
                self.attachment(run, in_cell)?;
            } else {
                if self.paragraph.is_none() && !self.html.ends_with("</table>") {
                    self.start(run.style.as_ref());
                }
                self.end();
            }
            if self.html.len() > HTML_LIMIT {
                return Err("large-file");
            }
            rest = &text[offset + c.len()..];
        }
        if !rest.is_empty() {
            self.text(run, rest);
        }
        Ok(())
    }

    fn note(&mut self, note: &Note, in_cell: bool) -> Result<()> {
        let first = note.text.split('\n').next().unwrap_or_default();
        let initial = note.runs.first();
        // Keep list semantics, attachments and link targets even on line 1.
        // A truncated stored title must never cause the full text to vanish.
        let skip = !in_cell
            && !first.is_empty()
            && first.trim() == self.page.title.trim()
            && !first.contains('\u{fffc}')
            && !initial.is_some_and(|r| {
                !r.link.is_empty() || r.style.as_ref().is_some_and(|s| s.kind() >= 4 || s.quote)
            });
        let cut = if skip {
            (first.len() + 1).min(note.text.len())
        } else {
            0
        };
        let mut pos = 0;
        for run in &note.runs {
            let end = pos + length(&note.text[pos..], run.length)?;
            if end > cut {
                self.fragment(run, &note.text[pos.max(cut)..end], in_cell)?;
            }
            if self.html.len() > HTML_LIMIT {
                return Err("large-file");
            }
            pos = end;
        }
        if pos < note.text.len() {
            self.fragment(&Run::default(), &note.text[pos.max(cut)..], in_cell)?;
        }
        self.end();
        if self.html.len() > HTML_LIMIT {
            return Err("large-file");
        }
        Ok(())
    }
}

pub fn render(source: &Source, page: &NoteRef, note: &Note) -> Result<(String, Vec<Resource>)> {
    let mut writer = Writer {
        source,
        page,
        html: String::new(),
        files: Vec::new(),
        paragraph: None,
    };
    writer.note(note, false)?;
    Ok((writer.html, writer.files))
}
