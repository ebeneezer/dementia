//! Synthetic Apple Notes container for decoder and WebKit tests.
use flate2::{write::GzEncoder, Compression};
use rusqlite::Connection;
use std::io::Write;
use tempfile::{tempdir, TempDir};

pub const DB: &str = "NoteStore.sqlite";

pub fn setup() -> (TempDir, Connection) {
    let dir = tempdir().unwrap();
    let db = Connection::open(dir.path().join(DB)).unwrap();
    db.execute_batch("
        CREATE TABLE Z_PRIMARYKEY(Z_NAME TEXT, Z_ENT INTEGER);
        INSERT INTO Z_PRIMARYKEY VALUES ('ICAccount',9),('ICFolder',2),('ICNote',11),('ICMedia',4),('ICAttachment',7);
        CREATE TABLE ZICCLOUDSYNCINGOBJECT(
            Z_PK INTEGER PRIMARY KEY, Z_ENT INTEGER, ZIDENTIFIER TEXT, ZNAME TEXT,
            ZTITLE1 TEXT, ZTITLE2 TEXT, ZOWNER INTEGER, ZPARENT INTEGER, ZFOLDERTYPE INTEGER,
            ZFOLDER INTEGER, ZISPASSWORDPROTECTED INTEGER, ZMARKEDFORDELETION INTEGER,
            ZMODIFICATIONDATE1 REAL, ZCREATIONDATE1 REAL, ZNOTE INTEGER, ZFILENAME TEXT, ZMEDIA INTEGER,
            ZMERGEABLEDATA1 BLOB, ZALTTEXT TEXT, ZTOKENCONTENTIDENTIFIER TEXT
        );
        CREATE TABLE ZICNOTEDATA(Z_PK INTEGER PRIMARY KEY, ZNOTE INTEGER, ZDATA BLOB);
        INSERT INTO ZICCLOUDSYNCINGOBJECT(Z_PK,Z_ENT,ZIDENTIFIER,ZNAME) VALUES (10,9,'A','Account');
        INSERT INTO ZICCLOUDSYNCINGOBJECT(Z_PK,Z_ENT,ZIDENTIFIER,ZTITLE2,ZOWNER,ZPARENT,ZFOLDERTYPE)
            VALUES (20,2,'folder','Work',10,NULL,0),(21,2,'child','Sub',10,20,0),
            (22,2,'trash','Trash',10,NULL,1),(23,2,'smart','Smart',10,NULL,3);
        INSERT INTO ZICCLOUDSYNCINGOBJECT(Z_PK,Z_ENT,ZIDENTIFIER,ZTITLE1,ZFOLDER,ZMODIFICATIONDATE1,
          ZCREATIONDATE1,ZISPASSWORDPROTECTED,ZMARKEDFORDELETION)
            VALUES (1,11,'NOTE','Hello',21,100.25,99,0,0),
            (2,11,'LOCKED','Never show',21,100,98,1,0),
            (3,11,'TRASH','Removed',22,100,99,0,0),
            (4,11,'DELETED','Deleted',21,100,99,0,1),
            (5,11,'SMART','Smart',23,100,99,0,0);
    ").unwrap();
    (dir, db)
}

pub fn packed(data: &[u8]) -> Vec<u8> {
    let mut zip = GzEncoder::new(Vec::new(), Compression::fast());
    zip.write_all(data).unwrap();
    zip.finish().unwrap()
}
