use dementia_core::{document::Block, sharing::scope, Content, Record};
use std::collections::HashSet;
use uuid::Uuid;

fn folder(id: Uuid, parent: Option<Uuid>) -> Record {
    Record {
        version: 2,
        id,
        revision: 1,
        modified: 1,
        content: Content::Directory {
            name: "Folder".into(),
            parent,
            trashed: false,
        },
    }
}

fn library() -> [Record; 4] {
    let note: Record = serde_json::from_str(include_str!("media.json")).unwrap();
    let Content::Document { folder: child, .. } = note.content else {
        unreachable!()
    };
    let root = Uuid::from_u128(1);
    [
        folder(root, None),
        folder(child, Some(root)),
        note,
        folder(Uuid::from_u128(2), None),
    ]
}

#[test]
fn single_note_includes_inline_and_table_files_but_no_parent() {
    let mut data = library();
    let Content::Document { blocks, .. } = &mut data[2].content else {
        unreachable!()
    };
    let Block::Paragraph(mut copy) = blocks[1].clone() else {
        unreachable!()
    };
    let original = copy.runs[0].file.as_ref().unwrap().id;
    let second = Uuid::from_u128(3);
    copy.id = Uuid::from_u128(4);
    copy.runs[0].file.as_mut().unwrap().id = second;
    blocks.push(Block::Table {
        id: Uuid::from_u128(5),
        rows: vec![vec![vec![copy]]],
    });
    let selected = scope(&data, data[2].id, &HashSet::new()).unwrap();
    assert_eq!(selected.records, [data[2].id].into());
    assert_eq!(selected.attachments, [original, second].into());
}

#[test]
fn original_follows_the_current_folder_tree() {
    let mut data = library();
    let unlocked = HashSet::new();
    let root = data[0].id;
    let other = data[3].id;
    let selected = scope(&data, root, &unlocked).unwrap();
    assert_eq!(selected.records, [root, data[1].id, data[2].id].into());
    let Content::Directory { parent, .. } = &mut data[1].content else {
        unreachable!()
    };
    *parent = Some(other);
    let after = scope(&data, root, &unlocked).unwrap();
    assert_eq!(after.records, [root].into());
    assert!(after.attachments.is_empty());
    assert_eq!(
        scope(&data, other, &unlocked).unwrap().attachments,
        selected.attachments
    );
}

#[test]
fn locked_items_block_sharing_and_trash_is_excluded() {
    let mut data = library();
    let [root, child, note, _] = data.each_ref().map(|r| r.id);
    assert!(scope(&data, root, &[note].into()).is_err());
    assert!(scope(&data, note, &[root].into()).is_err());
    let Content::Directory { trashed, .. } = &mut data[1].content else {
        unreachable!()
    };
    *trashed = true;
    let selected = scope(&data, root, &HashSet::new()).unwrap();
    assert_eq!(selected.records, [root].into());
    assert!(selected.attachments.is_empty());
    assert!(scope(&data, child, &HashSet::new()).is_err());
    assert!(scope(&data, note, &HashSet::new()).is_err());
}

#[test]
fn missing_ambiguous_and_cyclic_ancestry_never_grants_access() {
    let mut data = library();
    let note = data[2].id;
    let unlocked = HashSet::new();
    assert!(scope(&data[1..], note, &unlocked).is_err());
    data[3] = data[1].clone();
    assert!(scope(&data, note, &unlocked).is_err());
    data[0] = folder(data[0].id, Some(data[1].id));
    assert!(scope(&data[..3], note, &unlocked).is_err());
}
