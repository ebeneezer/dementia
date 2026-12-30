use dementia_core::{disk::Store, Content, Line, Record, Vault};
use std::fs;

fn note() -> Record {
    serde_json::from_str(include_str!("einkauf.json")).unwrap()
}

#[test]
fn encryption_authenticates_the_record_and_its_slot() {
    let record = note();
    let vault = Vault::from_key(&[7; 32]).unwrap();
    let mut blob = vault.seal(&record).unwrap();
    assert_ne!(blob, vault.seal(&record).unwrap());
    assert_eq!(vault.open(record.id, &blob).unwrap(), record);
    assert!(!blob.windows(7).any(|w| w == b"Einkauf"));
    assert!(Vault::from_key(&[8; 32])
        .unwrap()
        .open(record.id, &blob)
        .is_err());
    assert!(vault.open(uuid::Uuid::nil(), &blob).is_err());
    assert!(vault.open(record.id, &blob[..10]).is_err());
    blob[16] ^= 1;
    assert!(vault.open(record.id, &blob).is_err());
}

#[test]
fn reject_unsupported_data_without_converting_it() {
    let mut record = note();
    let vault = Vault::from_key(&[7; 32]).unwrap();
    record.version = 2;
    assert!(vault.seal(&record).is_err());
    let changed = include_str!("einkauf.json").replace("dash", "unknown");
    assert!(serde_json::from_str::<Record>(&changed).is_err());
}

#[test]
fn last_committed_record_survives_partial_writes_and_stale_clients() {
    let dir = tempfile::tempdir().unwrap();
    let open = || Store::load(dir.path(), |_| Vault::from_key(&[8; 32]));
    let store = open().unwrap();
    assert!(open().is_err());
    let mut first = note();
    first.revision = 1;
    store.save(&first).unwrap();
    assert_eq!(store.save(&first), Err("conflict"));
    drop(store);
    fs::write(dir.path().join(".unfinished"), [0; 7]).unwrap();
    let recovered = open().unwrap();
    assert_eq!(recovered.all().unwrap(), vec![first.clone()]);
    let mut next = first;
    next.revision += 1;
    recovered.save(&next).unwrap();
    drop(recovered);
    assert_eq!(open().unwrap().all().unwrap(), vec![next]);
}

#[cfg(target_os = "linux")]
#[test]
#[ignore = "run with scripts/test-disk-full.sh on an isolated 1 MiB tmpfs"]
fn full_disk_preserves_last_commit_and_allows_retry() {
    let dir = tempfile::tempdir().unwrap();
    let open = || Store::load(dir.path(), |_| Vault::from_key(&[8; 32])).unwrap();
    let mut first = note();
    first.revision = 1;
    open().save(&first).unwrap();
    let mut next = first.clone();
    next.revision += 1;
    let Content::Note { lines, .. } = &mut next.content else {
        unreachable!()
    };
    lines.push(Line::Text {
        text: "Zitronen".into(),
    });

    // Bounded even if the test is accidentally run outside the wrapper.
    let filler = dir.path().join("filler");
    let err = fs::write(&filler, vec![1u8; 1024 * 1024]).unwrap_err();
    assert_eq!(err.kind(), std::io::ErrorKind::StorageFull);
    assert_eq!(open().save(&next), Err("storage"));
    assert_eq!(open().all().unwrap(), vec![first]);
    fs::remove_file(filler).unwrap();
    open().save(&next).unwrap();
    assert_eq!(open().all().unwrap(), vec![next]);
}

// D-08 experiment: a three-way merge by index only for unchanged line counts.
// No inference about concurrent moves, insertions or deletions.
#[test]
fn independent_changes_to_existing_lines_can_be_combined() {
    let Content::Note { mut lines, .. } = note().content else {
        unreachable!()
    };
    lines[5] = Line::Task {
        text: "Brot".into(),
        checked: false,
    };
    let (mut a, mut b) = (lines.clone(), lines.clone());
    a[1] = Line::Dash { text: "Tee".into() };
    b[5] = Line::Task {
        text: "Brot".into(),
        checked: true,
    };
    let merged: Vec<_> = lines
        .iter()
        .zip(&a)
        .zip(&b)
        .map(|((base, x), y)| {
            if base == x {
                y
            } else if base == y || x == y {
                x
            } else {
                panic!("conflict")
            }
        })
        .collect();
    assert_eq!(merged[1], &a[1]);
    assert_eq!(merged[5], &b[5]);
    assert_eq!(merged[2], &lines[2]);
    assert_eq!(merged[3], &lines[3]);
}

#[test]
fn text_color_is_optional_and_independent_of_the_marker() {
    let mut data: serde_json::Value = serde_json::from_str(include_str!("arbeit.json")).unwrap();
    let run = &mut data["blocks"][0]["runs"][0];
    run["marks"] = serde_json::json!(["bold", "italic", "underline", "strike", "yellow"]);
    let vault = Vault::from_key(&[7; 32]).unwrap();
    for color in ["red", "orange", "green", "blue", "purple", "pink", "gray"] {
        data["blocks"][0]["runs"][0]["color"] = color.into();
        let record: Record = serde_json::from_value(data.clone()).unwrap();
        let stored = vault
            .open(record.id, &vault.seal(&record).unwrap())
            .unwrap();
        assert_eq!(serde_json::to_value(stored).unwrap(), data);
    }
    for key in ["color", "font", "size"] {
        let mut invalid = data.clone();
        invalid["blocks"][0]["runs"][0][key] = "unknown".into();
        assert!(serde_json::from_value::<Record>(invalid).is_err());
    }
}

#[test]
fn rich_document_rejects_broken_tables_duplicate_ids_and_invalid_marks() {
    let source = include_str!("arbeit.json");
    let vault = Vault::from_key(&[7; 32]).unwrap();
    let record: Record = serde_json::from_str(source).unwrap();
    assert_eq!(
        vault
            .open(record.id, &vault.seal(&record).unwrap())
            .unwrap(),
        record
    );
    let mut bad: serde_json::Value = serde_json::from_str(source).unwrap();
    bad["blocks"][1]["rows"][0][0] = serde_json::json!([]);
    for invalid in [
        bad.to_string(),
        source.replace(
            "cfab1f72-c4e9-4ad4-a8de-2f8493577a0f",
            "a9203c7b-8b33-4594-9036-277af1988478",
        ),
        source.replace("bold", "pink"),
    ] {
        let record = serde_json::from_str(&invalid).unwrap();
        assert!(vault.seal(&record).is_err());
    }
}

#[test]
fn mixed_storage_leaves_other_legacy_notes_untouched() {
    let dir = tempfile::tempdir().unwrap();
    let store = Store::load(dir.path(), |_| Vault::from_key(&[5; 32])).unwrap();
    let mut first = note();
    first.revision = 1;
    let mut second = first.clone();
    second.id = uuid::Uuid::from_u128(2);
    store.save(&first).unwrap();
    store.save(&second).unwrap();
    let mut edited: Record = serde_json::from_str(include_str!("arbeit.json")).unwrap();
    edited.revision = 2;
    store.save(&edited).unwrap();
    let rows = store.all().unwrap();
    assert!(rows.contains(&edited) && rows.contains(&second));
}
