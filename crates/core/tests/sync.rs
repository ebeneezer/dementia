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
