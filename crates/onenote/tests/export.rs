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
