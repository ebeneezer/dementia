//! No home directory or Apple account is consulted. Every store is synthetic.
use super::{proto::*, *};
use flate2::{write::ZlibEncoder, Compression};
use prost::Message;
use std::{fs, fs::File, io::Write, os::unix::fs::symlink};
use tempfile::tempdir;

#[path = "../fixtures/store.rs"]
mod store;
use store::{packed, setup, DB};

fn body(db: &Connection, note: Note) {
    let bytes = packed(&Document { note: Some(note) }.encode_to_vec());
    db.execute("INSERT INTO ZICNOTEDATA VALUES (101,1,?1)", [bytes])
        .unwrap();
}

fn attachment(id: &str, uti: &str) -> Run {
    Run {
        length: 1,
        attachment: Some(Attachment {
            id: id.to_owned(),
            uti: uti.to_owned(),
        }),
        ..Default::default()
    }
}

#[test]
fn persistent_journal_must_be_inactive() {
    let (dir, db) = setup();
    db.execute_batch("PRAGMA journal_mode=PERSIST; UPDATE ZICCLOUDSYNCINGOBJECT SET ZTITLE1='Test' WHERE Z_PK=1;").unwrap();
    let path = dir.path().join("NoteStore.sqlite-journal");
    let journal = fs::read(&path).unwrap();
    assert!(!journal.is_empty());
    assert_eq!(&journal[..28], &[0; 28]);
    let (_, book) = Source::open(dir.path()).unwrap();
    assert_eq!(book.sections[0].pages[0].title, "Test");
    assert_eq!(fs::read(&path).unwrap(), journal);
    drop(db);
    fs::write(&path, [1; 1024]).unwrap();
    assert!(matches!(Source::open(dir.path()), Err("apple-database")));
}

#[test]
fn live_wal_private_snapshot_readonly_and_protected_filtered() {
    let (dir, db) = setup();
    db.execute_batch(
        "PRAGMA journal_mode=WAL;
        ALTER TABLE ZICCLOUDSYNCINGOBJECT ADD COLUMN ZCREATIONDATE3 REAL;
        ALTER TABLE ZICCLOUDSYNCINGOBJECT ADD COLUMN ZISPINNED INTEGER;
        UPDATE ZICCLOUDSYNCINGOBJECT SET ZCREATIONDATE3=80, ZISPINNED=1 WHERE Z_PK=1;
        INSERT INTO ZICCLOUDSYNCINGOBJECT(Z_PK,Z_ENT,ZIDENTIFIER,ZNAME) VALUES(15,9,'B','Local');
        INSERT INTO ZICNOTEDATA VALUES(102,2,X'00');
    ",
    )
    .unwrap();
    // Literal wire example also validates the tag numbers independently of prost.
    let bytes = packed(b"\x1a\x0d\x12\x0bHello\nWorld");
    db.execute("INSERT INTO ZICNOTEDATA VALUES(101,1,?1)", [bytes])
        .unwrap();
    let snapshot = || {
        [DB, "NoteStore.sqlite-wal", "NoteStore.sqlite-shm"]
            .map(|p| fs::read(dir.path().join(p)).unwrap())
    };
    let before = snapshot();
    let (mut source, book) = Source::open(dir.path()).unwrap();
    assert_eq!(snapshot(), before);
    assert!(source.db.is_readonly("main").unwrap());
    assert!(source.db.execute("DELETE FROM ZICNOTEDATA", []).is_err());
    assert!(!Path::new(source.db.path().unwrap()).exists());
    let value = serde_json::to_value(&book).unwrap();
    assert_eq!(value["locked"], 1);
    assert_eq!(value["warnings"], 1);
    assert!(!value.to_string().contains("Never show"));
    assert_eq!(book.sections.len(), 1);
    let s = &book.sections[0];
    assert_eq!(
        s.path.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(),
        ["Account", "Work", "Sub"]
    );
    assert_eq!(s.pages.len(), 1);
    let page = &s.pages[0];
    assert!(page.pinned);
    assert_eq!(
        (page.created, page.modified),
        (978_307_280_000, 978_307_300_250)
    );
    assert_eq!(page.id, "apple:note");
    db.execute("UPDATE ZICNOTEDATA SET ZDATA=NULL", []).unwrap();
    assert_eq!(source.content("apple:note").unwrap(), "<p>World</p>");
    for id in [
        "apple:locked",
        "apple:deleted",
        "apple:trash",
        "apple:smart",
        "apple:bogus",
    ] {
        assert_eq!(source.content(id), Err("apple-note"));
    }
}

#[test]
fn styles_utf16_checklist_soft_returns_and_html_escaping() {
    let (dir, db) = setup();
    let text = "Hello\n😀<b>\nDone\u{2028}A & B";
    body(
        &db,
        Note {
            text: text.into(),
            runs: vec![
                Run {
                    length: 6,
                    ..Default::default()
                },
                Run {
                    length: 6,
                    weight: 3,
                    underline: true,
                    strike: true,
                    ..Default::default()
                },
                Run {
                    length: 5,
                    style: Some(Style {
                        kind: Some(103),
                        indent: 2,
                        checklist: Some(Checklist { done: true }),
                        ..Default::default()
                    }),
                    ..Default::default()
                },
                Run {
                    length: 5,
                    link: "https://example.test/?x=1&y=\"".into(),
                    ..Default::default()
                },
            ],
        },
    );
    let (mut source, book) = Source::open(dir.path()).unwrap();
    assert_eq!(book.sections[0].pages[0].created, 978_307_299_000);
    assert_eq!(
        source.content("apple:note").unwrap(),
        concat!(
            "<p><b><i><u><s>😀&lt;b&gt;</s></u></i></b></p>",
            "<p data-tag=\"to-do:completed\" data-indent=\"2\">Done</p>",
            "<p><a href=\"https://example.test/?x=1&amp;y=&quot;\">A &amp; B</a></p>"
        )
    );
}

#[test]
fn zlib_wrapper_bad_input_and_size_bound() {
    let note = Note {
        text: "Wrapped".into(),
        ..Default::default()
    };
    let raw = Store {
        document: Some(Document {
            note: Some(note.clone()),
        }),
    }
    .encode_to_vec();
    let mut zip = ZlibEncoder::new(Vec::new(), Compression::fast());
    zip.write_all(&raw).unwrap();
    assert_eq!(proto::note(&zip.finish().unwrap()), Ok(note));
    assert_eq!(proto::note(b"no note"), Err("apple-note"));
    assert_eq!(proto::note(&packed(&[0x1a, 0xff])), Err("apple-note"));
    assert_eq!(
        proto::note(&packed(&vec![0; 16_000_001])),
        Err("large-file")
    );
}

#[test]
fn media_is_lazy_indexed_and_contained() {
    let (dir, db) = setup();
    db.execute_batch("
        ALTER TABLE ZICCLOUDSYNCINGOBJECT ADD COLUMN ZGENERATION1 TEXT;
        INSERT INTO ZICCLOUDSYNCINGOBJECT(Z_PK,Z_ENT,ZIDENTIFIER,ZNOTE,ZMEDIA) VALUES(30,7,'pic',1,31);
        INSERT INTO ZICCLOUDSYNCINGOBJECT(Z_PK,Z_ENT,ZIDENTIFIER,ZFILENAME,ZGENERATION1) VALUES(31,4,'image','x&y.png','G');
    ").unwrap();
    body(
        &db,
        Note {
            text: "\u{fffc}".into(),
            runs: vec![attachment("pic", "public.png")],
        },
    );
    let (mut source, _) = Source::open(dir.path()).unwrap();
    assert_eq!(source.resource(0), Err("missing"));
    assert_eq!(source.content("apple:note").unwrap(),
        "<p><object data=\"local:0\" data-attachment=\"x&amp;y.png\" type=\"image/png\"></object></p>");
    assert_eq!(source.resource(0), Err("missing"));
    let media = dir.path().join("Accounts/A/Media/image/G");
    fs::create_dir_all(&media).unwrap();
    let path = media.join("x&y.png");
    fs::write(&path, b"picture").unwrap();
    assert_eq!(source.resource(0).unwrap(), b"picture");
    assert!(source.content("apple:note").unwrap().contains("local:0"));
    assert_eq!(source.resource(1), Err("missing"));
    File::options()
        .write(true)
        .open(&path)
        .unwrap()
        .set_len(128_000_001)
        .unwrap();
    assert_eq!(source.resource(0), Err("large-file"));
    fs::remove_file(&path).unwrap();
    symlink(dir.path().join(DB), &path).unwrap();
    assert_eq!(source.resource(0), Err("missing"));
    fs::remove_file(&path).unwrap();
    fs::remove_dir(&media).unwrap();
    let other = tempdir().unwrap();
    fs::write(other.path().join("x&y.png"), b"outside").unwrap();
    symlink(other.path(), &media).unwrap();
    assert_eq!(source.resource(0), Err("missing"));
    source.files[0].path = vec!["..".to_owned(), DB.to_owned()];
    assert_eq!(source.resource(0), Err("missing"));
}

#[test]
fn wrong_folder_missing_security_field_or_symlink_fails_closed() {
    let (dir, db) = setup();
    let other = tempdir().unwrap();
    assert!(Source::open(other.path()).is_err());
    symlink(dir.path().join(DB), other.path().join(DB)).unwrap();
    assert!(Source::open(other.path()).is_err());
    db.execute_batch(
        "ALTER TABLE ZICCLOUDSYNCINGOBJECT RENAME COLUMN ZISPASSWORDPROTECTED TO LOCK_UNKNOWN",
    )
    .unwrap();
    assert!(Source::open(dir.path()).is_err());
}

#[test]
fn invalid_note_does_not_break_other_pages_or_cycles() {
    let (dir, db) = setup();
    db.execute_batch(
        "INSERT INTO ZICCLOUDSYNCINGOBJECT(Z_PK,Z_ENT,ZIDENTIFIER,ZTITLE1,ZFOLDER)
        VALUES(7,11,'GOOD','Second',21);
        INSERT INTO ZICCLOUDSYNCINGOBJECT(Z_PK,Z_ENT,ZIDENTIFIER,ZTITLE2,ZOWNER,ZPARENT,ZFOLDERTYPE)
        VALUES (28,2,'cycle','Loop',10,29,0),(29,2,'cycle2','Loop',10,28,0);
        INSERT INTO ZICNOTEDATA VALUES (101,1,X'FF');",
    )
    .unwrap();
    let good = packed(
        &Document {
            note: Some(Note {
                text: "Legible".into(),
                ..Default::default()
            }),
        }
        .encode_to_vec(),
    );
    db.execute("INSERT INTO ZICNOTEDATA VALUES (107,7,?1)", [good])
        .unwrap();
    let (mut source, book) = Source::open(dir.path()).unwrap();
    assert_eq!(book.sections.len(), 1);
    assert_eq!(book.sections[0].pages.len(), 2);
    assert_eq!(source.content("apple:note"), Err("apple-note"));
    assert_eq!(source.content("apple:good").unwrap(), "<p>Legible</p>");
}

#[test]
fn table_resolves_ordered_uuids_and_formats_cell_contents() {
    fn index(n: u32) -> Option<Id> {
        Some(Id {
            index: Some(n),
            ..Default::default()
        })
    }
    fn map(kind: u32, entries: Vec<Entry>) -> Object {
        Object {
            map: Some(Map { kind, entries }),
            ..Default::default()
        }
    }
    fn pointer(id: u64) -> Object {
        map(
            1,
            vec![Entry {
                key: 0,
                value: Some(Id {
                    uuid_index: Some(id),
                    ..Default::default()
                }),
            }],
        )
    }
    fn dict(key: u32, value: u32) -> Dictionary {
        Dictionary {
            elements: vec![Element {
                key: index(key),
                value: index(value),
            }],
        }
    }
    fn order(uuid: u8, key: u32, value: u32) -> Object {
        Object {
            set: Some(OrderedSet {
                ordering: Some(Ordering {
                    array: Some(Array {
                        attachments: vec![CellId { uuid: vec![uuid] }],
                    }),
                    contents: Some(dict(key, value)),
                }),
            }),
            ..Default::default()
        }
    }
    let data = Data {
        types: vec![
            "com.apple.notes.ICTable".into(),
            "com.apple.CRDT.NSUUID".into(),
        ],
        keys: vec!["crRows".into(), "crColumns".into(), "cellColumns".into()],
        uuids: vec![vec![1], vec![2], vec![3], vec![4]],
        objects: vec![
            map(
                0,
                (0..3)
                    .map(|key| Entry {
                        key,
                        value: index(key + 1),
                    })
                    .collect(),
            ),
            order(1, 4, 5),
            order(3, 6, 7),
            Object {
                dictionary: Some(dict(7, 8)),
                ..Default::default()
            },
            pointer(0),
            pointer(1),
            pointer(2),
            pointer(3),
            Object {
                dictionary: Some(dict(5, 9)),
                ..Default::default()
            },
            Object {
                note: Some(Note {
                    text: "Cell".into(),
                    runs: vec![Run {
                        length: 4,
                        weight: 1,
                        ..Default::default()
                    }],
                }),
                ..Default::default()
            },
        ],
    };
    let bytes = packed(
        &Merged {
            object: Some(MergedObject { data: Some(data) }),
        }
        .encode_to_vec(),
    );
    let (dir, db) = setup();
    db.execute(
        "INSERT INTO ZICCLOUDSYNCINGOBJECT(Z_PK,Z_ENT,ZIDENTIFIER,ZNOTE,ZMERGEABLEDATA1)
        VALUES(30,7,'table',1,?1)",
        [bytes],
    )
    .unwrap();
    body(
        &db,
        Note {
            text: "\u{fffc}".into(),
            runs: vec![attachment("table", "com.apple.notes.table")],
        },
    );
    let (mut source, _) = Source::open(dir.path()).unwrap();
    assert_eq!(
        source.content("apple:note").unwrap(),
        "<table><tr><td><p><b>Cell</b></p></td></tr></table>"
    );
}

#[test]
fn tags_links_drawings_and_missing_resources() {
    let (dir, db) = setup();
    db.execute_batch("INSERT INTO ZICCLOUDSYNCINGOBJECT(Z_PK,Z_ENT,ZIDENTIFIER,ZNOTE,ZALTTEXT,ZTOKENCONTENTIDENTIFIER)
        VALUES(30,7,'tag',1,'#Test&',NULL),(31,7,'link',1,NULL,'applenotes:note/NOTE'),
        (32,7,'ink',1,NULL,NULL),(33,7,'wrong',2,'private',NULL)").unwrap();
    body(
        &db,
        Note {
            text: "\u{fffc}".repeat(4),
            runs: vec![
                attachment("tag", "com.apple.notes.inlinetextattachment.hashtag"),
                attachment("link", "com.apple.notes.inlinetextattachment.link"),
                attachment("ink", "com.apple.paper"),
                attachment("wrong", "com.apple.notes.inlinetextattachment.mention"),
            ],
        },
    );
    let (mut source, _) = Source::open(dir.path()).unwrap();
    let html = source.content("apple:note").unwrap();
    assert!(html.contains("#Test&amp;<a href=\"applenotes:note/NOTE\">Hello</a>"));
    assert!(html.contains("Drawing.jpg"));
    assert!(html.contains("<object data-unknown>"));
    assert!(!html.contains("private"));
    let fallback = dir.path().join("FallbackImages");
    fs::create_dir(&fallback).unwrap();
    fs::write(fallback.join("ink.jpg"), b"legacy").unwrap();
    assert_eq!(source.resource(0).unwrap(), b"legacy");
}

#[test]
fn gallery_uses_cropped_preview_then_falls_back_to_raw_media() {
    let data = Data {
        objects: vec![Object {
            map: Some(Map {
                kind: 0,
                entries: vec![Entry {
                    key: 0,
                    value: Some(Id {
                        string: "page".into(),
                        ..Default::default()
                    }),
                }],
            }),
            ..Default::default()
        }],
        ..Default::default()
    };
    let bytes = packed(
        &Merged {
            object: Some(MergedObject { data: Some(data) }),
        }
        .encode_to_vec(),
    );
    let (dir, db) = setup();
    db.execute_batch("ALTER TABLE ZICCLOUDSYNCINGOBJECT ADD COLUMN ZSIZEWIDTH REAL;
        ALTER TABLE ZICCLOUDSYNCINGOBJECT ADD COLUMN ZSIZEHEIGHT REAL;
        INSERT INTO ZICCLOUDSYNCINGOBJECT(Z_PK,Z_ENT,ZIDENTIFIER,ZNOTE,ZMEDIA,ZSIZEWIDTH,ZSIZEHEIGHT)
            VALUES(31,7,'page',1,32,12.0,10.0);
        INSERT INTO ZICCLOUDSYNCINGOBJECT(Z_PK,Z_ENT,ZIDENTIFIER,ZFILENAME)
            VALUES(32,4,'raw','raw.jpg');").unwrap();
    db.execute(
        "INSERT INTO ZICCLOUDSYNCINGOBJECT(Z_PK,Z_ENT,ZIDENTIFIER,ZNOTE,ZMERGEABLEDATA1)
        VALUES(30,7,'gallery',1,?1)",
        [bytes],
    )
    .unwrap();
    body(
        &db,
        Note {
            text: "\u{fffc}".into(),
            runs: vec![attachment("gallery", "com.apple.notes.gallery")],
        },
    );
    fs::create_dir_all(dir.path().join("Media/raw")).unwrap();
    fs::write(dir.path().join("Media/raw/raw.jpg"), b"raw").unwrap();
    let (mut source, _) = Source::open(dir.path()).unwrap();
    assert!(source.content("apple:note").unwrap().contains("raw.jpg"));
    assert_eq!(source.resource(0).unwrap(), b"raw");
    fs::create_dir(dir.path().join("Previews")).unwrap();
    fs::write(dir.path().join("Previews/page-1-12x10-0.jpeg"), b"crop").unwrap();
    let (mut source, _) = Source::open(dir.path()).unwrap();
    assert!(source.content("apple:note").unwrap().contains("Scan.jpg"));
    assert_eq!(source.resource(0).unwrap(), b"crop");
}
