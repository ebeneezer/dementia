//! Local attachment mapping from AppleNotesImporter.resolveAttachment,
//! NoteConverter.formatAttachment and ScanConverter. No downloads.
use super::{
    proto::{self, Attachment},
    NoteRef, Result, Source,
};
use rusqlite::Connection;

pub struct Resource {
    pub account: String,
    pub path: Vec<String>,
    pub name: String,
}

pub enum Item {
    Text(String),
    Link(String, String),
    Table(proto::Data),
    Files(Vec<Resource>),
}

struct Metadata {
    media: Option<i64>,
    generation: Option<String>,
    pdf: Option<String>,
    dimensions: Option<(f64, f64)>,
    text: String,
    token: String,
    title: String,
    url: String,
    merged: Option<Vec<u8>>,
}

fn metadata(db: &Connection, pk: i64, id: &str, need_data: bool) -> Result<Metadata> {
    db.prepare_cached(
        "SELECT ZMEDIA, ZFALLBACKIMAGEGENERATION, ZFALLBACKPDFGENERATION, ZSIZEWIDTH, ZSIZEHEIGHT,
            ifnull(ZALTTEXT,''),ifnull(ZTOKENCONTENTIDENTIFIER,''),ifnull(ZTITLE,''),ifnull(ZURLSTRING,''),
            CASE WHEN ?3 THEN ZMERGEABLEDATA1 END
         FROM (SELECT *, NULL AS ZMEDIA, NULL AS ZFALLBACKIMAGEGENERATION, NULL AS ZFALLBACKPDFGENERATION,
              NULL AS ZSIZEWIDTH, NULL AS ZSIZEHEIGHT, NULL AS ZALTTEXT, NULL AS ZTOKENCONTENTIDENTIFIER,
              NULL AS ZTITLE, NULL AS ZURLSTRING, NULL AS ZMERGEABLEDATA1, NULL AS ZMARKEDFORDELETION
              FROM ZICCLOUDSYNCINGOBJECT)
         WHERE ZIDENTIFIER=?1 AND (ZNOTE=?2 OR ZNOTE IS NULL)
            AND ifnull(ZISPASSWORDPROTECTED,0)=0 AND ifnull(ZMARKEDFORDELETION,0)=0"
    ).and_then(|mut s| s.query_row((id,pk,need_data), |r| Ok(Metadata {
        media:r.get(0)?, generation:r.get(1)?, pdf:r.get(2)?,
        dimensions:r.get::<_,Option<f64>>(3)?.zip(r.get(4)?),
        text:r.get(5)?, token:r.get(6)?, title:r.get(7)?, url:r.get(8)?, merged:r.get(9)?,
    }))).map_err(|_| "missing")
}

fn file(
    page: &NoteRef,
    dir: &str,
    uuid: &str,
    generation: Option<String>,
    filename: &str,
    name: &str,
) -> Resource {
    let mut path = vec![dir.to_owned()];
    if !uuid.is_empty() {
        path.push(uuid.to_owned());
    }
    if let Some(generation) = generation.filter(|s| !s.is_empty()) {
        path.push(generation);
    }
    path.push(filename.to_owned());
    Resource {
        account: page.account.clone(),
        path,
        name: name.to_owned(),
    }
}

fn original(db: &Connection, page: &NoteRef, pk: Option<i64>) -> Result<Resource> {
    db.prepare_cached(
        "SELECT ZIDENTIFIER,ZGENERATION1,ZFILENAME
         FROM (SELECT *, NULL AS ZGENERATION1, NULL AS ZMARKEDFORDELETION FROM ZICCLOUDSYNCINGOBJECT)
         WHERE Z_PK=?1 AND Z_ENT=(SELECT Z_ENT FROM Z_PRIMARYKEY WHERE Z_NAME='ICMedia')
            AND ifnull(ZISPASSWORDPROTECTED,0)=0 AND ifnull(ZMARKEDFORDELETION,0)=0"
    ).and_then(|mut s| s.query_row([pk], |r| {
        let name: String = r.get(2)?;
        Ok(file(page,"Media",&r.get::<_,String>(0)?,r.get(1)?,&name,&name))
    })).map_err(|_| "missing")
}

pub fn resolve(source: &Source, page: &NoteRef, a: &Attachment) -> Result<Item> {
    let db = &source.db;
    let id = a.id.as_str();
    if id.is_empty() {
        return Err("missing");
    }
    let uti = a.uti.as_str();
    let row = metadata(
        db,
        page.pk,
        id,
        matches!(uti, "com.apple.notes.table" | "com.apple.notes.gallery"),
    )?;
    let item = match uti {
        "com.apple.notes.inlinetextattachment.hashtag"
        | "com.apple.notes.inlinetextattachment.mention" => return Ok(Item::Text(row.text)),
        "com.apple.notes.inlinetextattachment.link" => return Ok(Item::Link(row.text, row.token)),
        "public.url" => return Ok(Item::Link(row.title, row.url)),
        "com.apple.notes.table" => {
            return Ok(Item::Table(proto::merged(
                row.merged.as_deref().ok_or("missing")?,
            )?))
        }
        "com.apple.notes.gallery" => {
            let scan = proto::merged(row.merged.as_deref().ok_or("missing")?)?;
            let mut files = Vec::new();
            for map in scan.objects.iter().filter_map(|o| o.map.as_ref()) {
                let page_id = &map
                    .entries
                    .first()
                    .and_then(|e| e.value.as_ref())
                    .ok_or("missing")?
                    .string;
                if page_id.is_empty() {
                    continue;
                }
                let image = metadata(db, page.pk, page_id, false)?;
                if let Some((w, h)) = image.dimensions {
                    let preview = file(
                        page,
                        "Previews",
                        "",
                        None,
                        &format!("{page_id}-1-{w}x{h}-0.jpeg"),
                        "Scan.jpg",
                    );
                    if source.dir.exists(&preview.account, &preview.path) {
                        files.push(preview);
                        continue;
                    }
                }
                files.push(original(db, page, image.media)?);
            }
            if files.is_empty() {
                return Err("missing");
            }
            return Ok(Item::Files(files));
        }
        "com.apple.paper.doc.scan" => file(
            page,
            "FallbackPDFs",
            id,
            row.pdf,
            "FallbackPDF.pdf",
            "Scan.pdf",
        ),
        "com.apple.paper" | "com.apple.drawing" | "com.apple.drawing.2" => {
            if row.generation.as_ref().is_some_and(|g| !g.is_empty()) {
                file(
                    page,
                    "FallbackImages",
                    id,
                    row.generation,
                    "FallbackImage.png",
                    "Drawing.png",
                )
            } else {
                file(
                    page,
                    "FallbackImages",
                    "",
                    None,
                    &format!("{id}.jpg"),
                    "Drawing.jpg",
                )
            }
        }
        _ => original(db, page, row.media)?,
    };
    Ok(Item::Files(vec![item]))
}
