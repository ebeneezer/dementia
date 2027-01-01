//! Feed the native importer's actual output to WebKit without a Mac or user data.
#[cfg(unix)]
#[path = "../fixtures/store.rs"]
mod store;

#[cfg(unix)]
fn main() {
    use dementia_apple_notes::Source;
    use serde_json::json;
    use std::fs;

    let (dir, db) = store::setup();
    db.execute_batch(
        "
        ALTER TABLE ZICCLOUDSYNCINGOBJECT ADD COLUMN ZISPINNED INTEGER;
        UPDATE ZICCLOUDSYNCINGOBJECT SET ZISPINNED=1 WHERE Z_PK=1;
        INSERT INTO ZICCLOUDSYNCINGOBJECT(Z_PK,Z_ENT,ZIDENTIFIER,ZNOTE,ZMEDIA)
            VALUES(30,7,'file',1,31);
        INSERT INTO ZICCLOUDSYNCINGOBJECT(Z_PK,Z_ENT,ZIDENTIFIER,ZFILENAME)
            VALUES(31,4,'media','fixture.pdf');
    ",
    )
    .unwrap();
    // Independent wire fixture. A title, a checked task and an attachment.
    let mut note = b"\x12\x0eHello\nDone\n\xef\xbf\xbc".to_vec();
    note.extend(b"\x2a\x02\x08\x06");
    note.extend(b"\x2a\x0a\x08\x05\x12\x06\x08\x67\x2a\x02\x10\x01");
    note.extend(b"\x2a\x19\x08\x01\x62\x15\x0a\x04file\x12\x0dcom.adobe.pdf");
    let mut document = vec![0x1a, note.len() as u8];
    document.extend(note);
    db.execute(
        "INSERT INTO ZICNOTEDATA VALUES(101,1,?1)",
        [store::packed(&document)],
    )
    .unwrap();
    let media = dir.path().join("Accounts/A/Media/media");
    fs::create_dir_all(&media).unwrap();
    let mut pdf = String::from("%PDF-1.4\n");
    let mut xref = String::from("xref\n0 4\n0000000000 65535 f \n");
    for (i, object) in [
        "/Type /Catalog /Pages 2 0 R",
        "/Type /Pages /Kids [3 0 R] /Count 1",
        "/Type /Page /Parent 2 0 R /MediaBox [0 0 10 10] /Resources <<>>",
    ]
    .iter()
    .enumerate()
    {
        xref.push_str(&format!("{:010} 00000 n \n", pdf.len()));
        pdf.push_str(&format!("{} 0 obj\n<< {object} >>\nendobj\n", i + 1));
    }
    pdf.push_str(&format!(
        "{xref}trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n{}\n%%EOF\n",
        pdf.len()
    ));
    fs::write(media.join("fixture.pdf"), pdf).unwrap();
    let (mut source, book) = Source::open(dir.path()).unwrap();
    let html = source.content("apple:note").unwrap();
    let bytes = source.resource(0).unwrap();
    println!(
        "{}",
        json!({"book":book, "content":{"apple:note":html}, "resources":[bytes]})
    );
}

#[cfg(not(unix))]
fn main() {}
