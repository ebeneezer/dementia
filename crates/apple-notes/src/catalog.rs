//! Adapted from AppleNotesImporter.readFolders, resolveFolder and resolveNote.
//! Resolve Core Data entity numbers from this store, never from a sample file.
use super::{Book, Folder, NoteRef, Page, Section};
use rusqlite::{Connection, Result};
use std::collections::{BTreeMap, HashMap, HashSet};

struct Container {
    id: String,
    name: String,
    parent: Option<i64>,
    owner: i64,
    skip: bool,
}

fn path(
    folders: &HashMap<i64, Container>,
    accounts: &HashMap<i64, (String, String)>,
    mut pk: i64,
) -> Option<(Vec<Folder>, String)> {
    let owner = folders.get(&pk)?.owner;
    let (account, name) = accounts.get(&owner)?;
    if account.is_empty() {
        return None;
    }
    let mut path = Vec::new();
    let mut seen = HashSet::new();
    loop {
        let f = folders.get(&pk)?;
        if f.owner != owner
            || f.id.is_empty()
            || f.name.trim().is_empty()
            || !seen.insert(pk)
            || seen.len() > 128
        {
            return None;
        }
        if f.skip {
            return Some((Vec::new(), String::new()));
        }
        path.push(Folder {
            id: format!("apple:folder:{account}:{}", f.id),
            name: f.name.clone(),
        });
        let Some(parent) = f.parent else { break };
        pk = parent;
    }
    if accounts.len() > 1 {
        path.push(Folder {
            id: format!("apple:account:{account}"),
            name: if name.trim().is_empty() {
                account.clone()
            } else {
                name.clone()
            },
        });
    }
    path.reverse();
    Some((path, account.clone()))
}

fn millis(time: Option<f64>) -> i64 {
    time.filter(|t| t.is_finite() && *t > 0.0)
        .map(|t| ((t + 978_307_200.) * 1000.).floor() as i64)
        .unwrap_or(0)
}

pub(super) fn read(db: &Connection) -> Result<(HashMap<String, NoteRef>, Book)> {
    let entity = |name| {
        db.query_row(
            "SELECT Z_ENT FROM Z_PRIMARYKEY WHERE Z_NAME=?1",
            [name],
            |r| r.get::<_, i64>(0),
        )
    };
    // As in the Importer, appended NULL aliases provide defaults when
    // opening older schemas. Always require the actual note protection flag.
    let accounts = db
        .prepare(
            "SELECT Z_PK, ifnull(ZIDENTIFIER,''), ifnull(ZNAME,'')
         FROM (SELECT *, NULL AS ZMARKEDFORDELETION FROM ZICCLOUDSYNCINGOBJECT)
         WHERE Z_ENT=?1 AND ifnull(ZMARKEDFORDELETION,0)=0",
        )?
        .query_map([entity("ICAccount")?], |r| {
            Ok((r.get(0)?, (r.get(1)?, r.get(2)?)))
        })?
        .collect::<Result<HashMap<_, _>>>()?;
    let folders = db.prepare(
        "SELECT Z_PK, ifnull(ZIDENTIFIER,''), ifnull(ZTITLE2,''), ZPARENT, ifnull(ZOWNER,-1),
            ifnull(ZFOLDERTYPE,0) IN (1,3) OR ifnull(ZMARKEDFORDELETION,0)<>0 OR ifnull(ZISHIDDENNOTECONTAINER,0)<>0
         FROM (SELECT *, NULL AS ZMARKEDFORDELETION, NULL AS ZISHIDDENNOTECONTAINER FROM ZICCLOUDSYNCINGOBJECT)
         WHERE Z_ENT=?1"
    )?.query_map([entity("ICFolder")?], |r| Ok((r.get(0)?,Container {
        id:r.get(1)?, name:r.get(2)?, parent:r.get(3)?, owner:r.get(4)?, skip:r.get(5)?
    })))?.collect::<Result<HashMap<_,_>>>()?;

    let mut book = Book::default();
    let mut sections = BTreeMap::new();
    for &pk in folders.keys() {
        match path(&folders, &accounts, pk) {
            Some((path, account)) if !path.is_empty() => {
                sections.insert(
                    pk,
                    (
                        Section {
                            path,
                            pages: Vec::new(),
                        },
                        account,
                    ),
                );
            }
            Some(_) => (),
            None => book.warnings += 1,
        }
    }
    let mut notes = HashMap::new();
    let mut stmt = db.prepare(
        "SELECT n.Z_PK, n.ZFOLDER, ifnull(n.ZISPASSWORDPROTECTED,0),
            CASE WHEN ifnull(n.ZISPASSWORDPROTECTED,0)=0 THEN n.ZTITLE1 END,
            n.ZIDENTIFIER, n.ZMODIFICATIONDATE1,
            coalesce(nullif(n.ZCREATIONDATE3,0),nullif(n.ZCREATIONDATE2,0),n.ZCREATIONDATE1),
            ifnull(n.ZISPINNED,0), d.Z_PK
         FROM (SELECT *, NULL AS ZCREATIONDATE3, NULL AS ZCREATIONDATE2,
               NULL AS ZISPINNED, NULL AS ZMARKEDFORDELETION FROM ZICCLOUDSYNCINGOBJECT) n
         LEFT JOIN ZICNOTEDATA d ON d.ZNOTE=n.Z_PK AND ifnull(n.ZISPASSWORDPROTECTED,0)=0
         WHERE n.Z_ENT=?1 AND ifnull(n.ZMARKEDFORDELETION,0)=0
         ORDER BY n.ZMODIFICATIONDATE1 DESC, n.Z_PK",
    )?;
    let mut rows = stmt.query([entity("ICNote")?])?;
    while let Some(row) = rows.next()? {
        let Some(folder) = row.get::<_, Option<i64>>(1)? else {
            continue;
        };
        let Some((section, account)) = sections.get_mut(&folder) else {
            continue;
        };
        if row.get::<_, bool>(2)? {
            book.locked += 1;
            book.warnings += 1;
            continue;
        }
        let Some(uuid) = row.get::<_, Option<String>>(4)?.filter(|s| !s.is_empty()) else {
            book.warnings += 1;
            continue;
        };
        let id = format!("apple:{}", uuid.to_ascii_lowercase());
        if notes.contains_key(&id) {
            book.warnings += 1;
            continue;
        }
        let title = row.get::<_, Option<String>>(3)?.unwrap_or_default();
        notes.insert(
            id.clone(),
            NoteRef {
                pk: row.get(0)?,
                data: row.get(8)?,
                account: account.clone(),
                title: title.clone(),
                handles: None,
            },
        );
        section.pages.push(Page {
            id,
            title,
            modified: millis(row.get(5)?),
            created: millis(row.get(6)?),
            pinned: row.get(7)?,
        });
    }
    book.sections = sections
        .into_values()
        .map(|(s, _)| s)
        .filter(|s| !s.pages.is_empty())
        .collect();
    book.sections.sort_by(|a, b| {
        a.path
            .iter()
            .map(|f| &f.name)
            .cmp(b.path.iter().map(|f| &f.name))
    });
    Ok((notes, book))
}
