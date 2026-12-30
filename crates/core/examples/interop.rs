// Fixed key and input exclusively for the two-way WASM integration test.
use dementia_core::{Record, Vault};
use std::io::{self, Read, Write};

fn main() {
    let vault = Vault::from_key(&[42; 32]).unwrap();
    let data = if std::env::args().nth(1).as_deref() == Some("media") {
        include_str!("../tests/media.json")
    } else if std::env::args().nth(1).as_deref() == Some("arbeit") {
        include_str!("../tests/arbeit.json")
    } else {
        include_str!("../tests/einkauf.json")
    };
    let record: Record = serde_json::from_str(data).unwrap();
    let mut bytes = vec![];
    io::stdin().read_to_end(&mut bytes).unwrap();
    if bytes.is_empty() {
        io::stdout()
            .write_all(&vault.seal(&record).unwrap())
            .unwrap();
    } else {
        assert_eq!(vault.open(record.id, &bytes).unwrap(), record);
    }
}
