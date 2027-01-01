use dementia_onenote::Book;
use std::{fs, io::Write, path::Path};

#[test]
fn rejects_broken_files() {
    let dir = tempfile::tempdir().unwrap();
    for file in ["Section.one", "Notebook.onepkg", "Bad.txt"] {
        let path = dir.path().join(file);
        fs::write(&path, b"not a OneNote notebook").unwrap();
        assert!(Book::read(&path).is_err());
    }
}

// Use the pinned public parser samples. Do not copy users' notebooks into CI.
#[test]
#[ignore = "set ONENOTE_SAMPLES to the parser sample directory"]
fn section_and_package() {
    let dir = tempfile::tempdir().unwrap();
    let source = std::env::var("ONENOTE_SAMPLES").unwrap();
    let sample = Path::new(&source);
    let name = "New Section 1.one";
    let toc = "Open Notebook.onetoc2";
    let loose = Book::read(&sample.join(name)).unwrap();
    let mut cabinet = cab::CabinetBuilder::new();
    let folder = cabinet.add_folder(cab::CompressionType::MsZip);
    folder.add_file(toc);
    folder.add_file(name);
    let path = dir.path().join("Projekt.onepkg");
    let mut output = cabinet.build(fs::File::create(&path).unwrap()).unwrap();
    while let Some(mut file) = output.next_file().unwrap() {
        let bytes = fs::read(sample.join(file.file_name())).unwrap();
        file.write_all(&bytes).unwrap();
    }
    drop(output.finish().unwrap());
    let package = Book::read(&path).unwrap();
    let read = |b: &Book| serde_json::to_value(b).unwrap()["sections"][0].clone();
    assert_eq!(read(&package)["path"][0]["name"], "Projekt");
    assert_eq!(read(&loose)["path"][0], read(&package)["path"][1]);
    assert_eq!(read(&loose)["pages"], read(&package)["pages"]);
    assert_eq!(read(&loose)["pages"][0]["title"], "Test Page");
    assert_eq!(package.resource(0).unwrap(), loose.resource(0).unwrap());
    assert!(loose.resource(1).is_err());
}

// Emulate an export without the outline-level modification time. Change
// only its property ID to an unknown four-byte property. Leave the actual
// page timestamps, property lengths and section structure intact.
#[test]
#[ignore = "set ONENOTE_SAMPLES to the parser sample directory"]
fn outline_without_time_and_literal_filename() {
    let dir = tempfile::tempdir().unwrap();
    let source = std::env::var("ONENOTE_SAMPLES").unwrap();
    let path = Path::new(&source).join("New Section 1.one");
    let original = Book::read(&path).unwrap();
    let mut bytes = fs::read(&path).unwrap();
    let pattern = [0x14001d7a_u32, 0x24001c20, 0x1c001c12, 0x0c001c03]
        .into_iter()
        .flat_map(u32::to_le_bytes)
        .collect::<Vec<_>>();
    let offsets: Vec<_> = bytes
        .windows(pattern.len())
        .enumerate()
        .filter_map(|(i, w)| (w == pattern).then_some(i))
        .collect();
    assert!(!offsets.is_empty());
    for i in offsets {
        bytes[i..i + 4].copy_from_slice(&0x1400fffe_u32.to_le_bytes());
    }
    let file = dir.path().join("Büro + März #1.one");
    fs::write(&file, bytes).unwrap();
    let read = Book::read(&file).unwrap();
    let actual = serde_json::to_value(&read).unwrap();
    let expected = serde_json::to_value(&original).unwrap();
    assert_eq!(actual["sections"][0]["path"][0]["name"], "Büro + März #1");
    assert_eq!(
        actual["sections"][0]["pages"],
        expected["sections"][0]["pages"]
    );
    assert_eq!(read.resource(0).unwrap(), original.resource(0).unwrap());
}
