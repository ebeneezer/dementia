use dementia_core::{disk::Store, merge::merge, Record, Vault};
use serde_json::{json, Value};

fn base() -> Value {
    let mut value: Value = serde_json::from_str(include_str!("arbeit.json")).unwrap();
    let mut paragraph = value["blocks"][0].clone();
    paragraph["id"] = json!("21212121-4343-4343-9898-989898989898");
    paragraph["runs"][0]["text"] = json!("Brot");
    paragraph["list"] = json!("task");
    paragraph["style"] = json!("text");
    paragraph["folded"] = json!(false);
    value["blocks"].as_array_mut().unwrap().push(paragraph);
    value
}
fn reconcile(old: &Value, left: &Value, right: &Value) -> Option<Value> {
    let record = |v: &Value| serde_json::from_value::<Record>(v.clone()).unwrap();
    let a = merge(&record(old), &record(left), &record(right));
    let b = merge(&record(old), &record(right), &record(left));
    assert_eq!(
        a.as_ref().map(|r| &r.content),
        b.as_ref().map(|r| &r.content)
    );
    a.map(|r| serde_json::to_value(r).unwrap())
}

#[test]
fn independent_edits_follow_moved_blocks_and_cells() {
    let old = base();
    let (mut left, mut right) = (old.clone(), old.clone());
    left["blocks"][0]["runs"][0]["text"] = json!("Tee");
    left["blocks"][1]["rows"][0][0][0]["runs"][0]["text"] = json!("Birnen");
    right["blocks"][1]["rows"][0][1][0]["runs"] = json!([{"text":"Saft","marks":[]}]);
    right["blocks"][2]["checked"] = json!(true);
    right["blocks"].as_array_mut().unwrap().swap(1, 2);
    let next = reconcile(&old, &left, &right).unwrap();
    assert_eq!(next["blocks"][0]["runs"][0]["text"], "Tee");
    assert_eq!(next["blocks"][1]["checked"], true);
    assert_eq!(
        next["blocks"][2]["rows"][0][0][0]["runs"][0]["text"],
        "Birnen"
    );
    assert_eq!(
        next["blocks"][2]["rows"][0][1][0]["runs"][0]["text"],
        "Saft"
    );
}

#[test]
fn separate_unicode_edits_are_merged_but_overlaps_and_delete_edit_are_conflicts() {
    let old = base();
    let (mut left, mut right) = (old.clone(), old.clone());
    left["blocks"][0]["runs"][0]["text"] = json!("Äpfel 🍏 Einkauf");
    right["blocks"][0]["runs"][0]["text"] = json!("Einkauf mit Brot");
    assert_eq!(
        reconcile(&old, &left, &right).unwrap()["blocks"][0]["runs"][0]["text"],
        "Äpfel 🍏 Einkauf mit Brot"
    );
    left["blocks"][0]["runs"][0]["text"] = json!("Tee");
    right["blocks"][0]["runs"][0]["text"] = json!("Milch");
    assert!(reconcile(&old, &left, &right).is_none());
    right = old.clone();
    right["trashed"] = json!(true);
    assert!(reconcile(&old, &left, &right).is_none());
    right = old.clone();
    right["blocks"].as_array_mut().unwrap().remove(0);
    assert!(reconcile(&old, &left, &right).is_none());
    let deleted = json!({"id":old["id"],"version":2,"kind":"deleted","revision":1,"modified":1});
    assert!(reconcile(&old, &left, &deleted).is_none());
    assert_eq!(reconcile(&old, &old, &deleted).unwrap()["kind"], "deleted");
}

#[test]
fn concurrent_insertions_at_one_boundary_preserve_both_in_a_stable_order() {
    let old = base();
    let (mut left, mut right) = (old.clone(), old.clone());
    for (record, id) in [(&mut left, 1), (&mut right, 2)] {
        let mut item = old["blocks"][2].clone();
        item["id"] = json!(uuid::Uuid::from_u128(id));
        record["blocks"].as_array_mut().unwrap().insert(1, item);
    }
    let next = reconcile(&old, &left, &right).unwrap();
    assert_eq!(next["blocks"].as_array().unwrap().len(), 5);
    assert_eq!(next["blocks"][1], left["blocks"][1]);
    assert_eq!(next["blocks"][2], right["blocks"][1]);
}

#[test]
fn native_receipts_are_encrypted_bound_to_the_slot_and_survive_restart() {
    let dir = tempfile::tempdir().unwrap();
    let open = || Store::load(dir.path(), |_| Vault::from_key(&[4; 32])).unwrap();
    let store = open();
    for slot in ["account", "4c54b39d-04f7-4502-8124-093a9225513b"] {
        assert_eq!(store.read_state(slot).unwrap(), None);
        store.write_state(slot, "Testzugang-7712").unwrap();
        let data = std::fs::read(dir.path().join(format!("{slot}.sync"))).unwrap();
        assert!(!data.windows(6).any(|s| s == b"Testzu"));
        assert!(Vault::from_key(&[4; 32])
            .unwrap()
            .open_state("other", &data)
            .is_err());
    }
    assert!(store.write_state("../account", "data").is_err());
    assert!(store.all().unwrap().is_empty());
    drop(store);
    assert_eq!(
        open().read_state("account").unwrap().as_deref(),
        Some("Testzugang-7712")
    );
}

#[test]
fn attachments_require_version_three_and_survive_independent_text_edits() {
    let v: Value = serde_json::from_str(include_str!("media.json")).unwrap();
    let mut old = v.clone();
    old["version"] = json!(2);
    let vault = Vault::from_key(&[32; 32]).unwrap();
    assert!(vault
        .seal(&serde_json::from_value(old.clone()).unwrap())
        .is_err());
    old["blocks"][1]["runs"] = json!([]);
    let mut text = old.clone();
    text["blocks"][0]["runs"][0]["text"] = json!("Reise 2027");
    let merged = reconcile(&old, &text, &v).unwrap();
    assert_eq!(merged["version"], 3);
    assert_eq!(merged["blocks"][0], text["blocks"][0]);
    assert_eq!(merged["blocks"][1], v["blocks"][1]);
    let mut invalid = v;
    invalid["blocks"][1]["runs"][0]["file"]["name"] = json!("../out");
    assert!(vault
        .seal(&serde_json::from_value(invalid).unwrap())
        .is_err());
}

#[test]
fn attachment_rotation_is_optional_and_only_accepts_quarter_turns() {
    let mut note: Value = serde_json::from_str(include_str!("media.json")).unwrap();
    let vault = Vault::from_key(&[32; 32]).unwrap();
    for angle in [90, 180, 270, 45, 360] {
        note["blocks"][1]["runs"][0]["file"]["rotation"] = json!(angle);
        let record: Record = serde_json::from_value(note.clone()).unwrap();
        assert_eq!(vault.seal(&record).is_ok(), matches!(angle, 90 | 180 | 270));
    }
}

#[test]
fn native_restore_replaces_only_the_empty_library_and_can_resume_after_restart() {
    let dir = tempfile::tempdir().unwrap();
    let open = || Store::load(dir.path(), |_| Vault::from_key(&[1; 32])).unwrap();
    let note: Record = serde_json::from_str(include_str!("media.json")).unwrap();
    let default = json!({"id":"2d70d4c8-1969-44dd-9852-2b220b41cd97","version":2,
        "revision":1,"modified":1,"kind":"directory","name":"Notizen","parent":null,"trashed":false});
    let empty: Record = serde_json::from_value(default.clone()).unwrap();
    let mut next = default;
    next["id"] = json!("af95945c-2080-4028-b532-76ce463817b6");
    next["name"] = json!("Übernommen");
    let folder: Record = serde_json::from_value(next).unwrap();
    let items = vec![folder.clone(), note.clone()];
    let file = uuid::Uuid::from_u128(77);
    {
        let store = open();
        store.save(&empty).unwrap();
        store.write_part(file, 0, &[5; 36]).unwrap();
        assert!(store.write_part(file, 0, &[6; 36]).is_err());
        store.restore(empty.id, &items).unwrap();
        assert!(store.restore(folder.id, &items).is_err());
    }
    let raw = std::fs::read(dir.path().join(format!("{}.note", note.id))).unwrap();
    assert!(!String::from_utf8_lossy(&raw).contains("Äpfel.pdf"));
    let json = serde_json::to_string(&(empty.id, &items)).unwrap();
    let journal = Vault::from_key(&[1; 32])
        .unwrap()
        .seal_state("restore", &json)
        .unwrap();
    std::fs::write(dir.path().join("restore.pending"), journal).unwrap();
    std::fs::remove_file(dir.path().join(format!("{}.note", note.id))).unwrap();
    let store = open();
    let got = store.all().unwrap();
    assert_eq!(got.len(), 2);
    assert!(got.contains(&folder) && got.contains(&note));
    assert_eq!(store.read_part(file, 0).unwrap(), [5; 36]);
    assert!(!dir.path().join("restore.pending").exists());
    // A reloaded webview may still hold the same store. Do not mix new
    // changes with the unfinished journal or show a partial collection.
    let pending = Vault::from_key(&[1; 32])
        .unwrap()
        .seal_state("restore", &json)
        .unwrap();
    std::fs::write(dir.path().join("restore.pending"), pending).unwrap();
    std::fs::remove_file(dir.path().join(format!("{}.note", note.id))).unwrap();
    assert_eq!(store.save(&note), Err("restore-pending"));
    assert_eq!(store.write_state("account", "{}"), Err("restore-pending"));
    assert!(store.all().unwrap().contains(&note));
}
