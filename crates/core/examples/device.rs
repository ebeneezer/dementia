// Test bridge only. Exercise the native disk/merge/vault implementation with
// the production JS client in a temporary directory, without a GUI or keychain.
use dementia_core::{disk::Store, merge, Record, Result, Vault};
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{self, BufRead};

#[derive(Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
enum Command {
    LocalOnly,
    LoadRecords,
    ReadPart {
        id: uuid::Uuid,
        part: u32,
    },
    WritePart {
        id: uuid::Uuid,
        part: u32,
        data: Vec<u8>,
    },
    ReplaceRecords {
        entries: Vec<Record>,
    },
    RestoreCollection {
        empty: uuid::Uuid,
        entries: Vec<Record>,
    },
    SaveRecord {
        record: Record,
    },
    ReadState {
        slot: String,
    },
    WriteState {
        slot: String,
        json: String,
    },
    MergeRecords {
        base: Record,
        local: Record,
        remote: Record,
    },
    SealRemote {
        key: Vec<u8>,
        record: Record,
    },
    OpenRemote {
        key: Vec<u8>,
        id: uuid::Uuid,
        bytes: Vec<u8>,
    },
}

fn run(store: &Store, command: Command) -> Result<Value> {
    use Command::*;
    Ok(match command {
        LocalOnly => json!(false),
        LoadRecords => json!(store.all()?),
        ReadPart { id, part } => json!(store.read_part(id, part)?),
        WritePart { id, part, data } => json!(store.write_part(id, part, &data)?),
        ReplaceRecords { entries } => json!(store.replace_records(&entries)?),
        RestoreCollection { empty, entries } => json!(store.restore(empty, &entries)?),
        SaveRecord { record } => json!(store.save(&record)?),
        ReadState { slot } => json!(store.read_state(&slot)?),
        WriteState { slot, json } => json!(store.write_state(&slot, &json)?),
        MergeRecords {
            base,
            local,
            remote,
        } => json!(merge::merge(&base, &local, &remote)),
        SealRemote { key, record } => json!(Vault::from_key(&key)?.seal(&record)?),
        OpenRemote { key, id, bytes } => json!(Vault::from_key(&key)?.open(id, &bytes)?),
    })
}

fn main() {
    let dir = tempfile::tempdir().unwrap();
    let mut key = [0; 32];
    getrandom::getrandom(&mut key).unwrap();
    let store = Store::load(dir.path(), |_| Vault::from_key(&key)).unwrap();
    for line in io::stdin().lock().lines() {
        let request = serde_json::from_str(&line.unwrap()).unwrap();
        println!("{}", serde_json::to_string(&run(&store, request)).unwrap());
    }
}
