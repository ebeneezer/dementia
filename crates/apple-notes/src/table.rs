//! Rust adaptation of the Obsidian Importer TableConverter. Rows and columns
//! have separate ordered UUIDs. The cell dictionaries refer to CRDT object IDs.
use super::proto::{Data, Id, Note, Object};
use std::collections::HashMap;

struct Locations<'a> {
    by_id: HashMap<&'a [u8], usize>,
    count: usize,
}

impl Data {
    fn object(&self, id: &Option<Id>) -> Option<&Object> {
        self.objects.get(id.as_ref()?.index? as usize)
    }

    fn uuid(&self, id: &Option<Id>) -> Option<&[u8]> {
        let map = self.object(id)?.map.as_ref()?;
        let index = map.entries.first()?.value.as_ref()?.uuid_index?;
        Some(self.uuids.get(index as usize)?)
    }

    fn locations(&self, object: &Object) -> Option<Locations<'_>> {
        let order = object.set.as_ref()?.ordering.as_ref()?;
        let sequence = &order.array.as_ref()?.attachments;
        let positions: HashMap<_, _> = sequence
            .iter()
            .enumerate()
            .map(|(i, a)| (a.uuid.as_slice(), i))
            .collect();
        let mut by_id = HashMap::new();
        for element in &order.contents.as_ref()?.elements {
            if let Some(&index) = positions.get(self.uuid(&element.key)?) {
                by_id.insert(self.uuid(&element.value)?, index);
            }
        }
        Some(Locations {
            by_id,
            count: sequence.len(),
        })
    }

    pub fn table(&self) -> Option<Vec<Vec<Option<&Note>>>> {
        let root = self
            .objects
            .iter()
            .filter_map(|obj| obj.map.as_ref())
            .find(|map| {
                self.types
                    .get(map.kind as usize)
                    .is_some_and(|s| s == "com.apple.notes.ICTable")
            })?;
        let get = |key| {
            root.entries
                .iter()
                .find(|entry| self.keys.get(entry.key as usize).is_some_and(|s| s == key))
                .and_then(|entry| self.object(&entry.value))
        };
        let rows = self.locations(get("crRows")?)?;
        let columns = self.locations(get("crColumns")?)?;
        if !(1..=100_000).contains(&rows.count.checked_mul(columns.count)?) {
            return None;
        }
        let mut table = vec![vec![None; columns.count]; rows.count];
        for col in &get("cellColumns")?.dictionary.as_ref()?.elements {
            let Some(&x) = columns.by_id.get(self.uuid(&col.key)?) else {
                continue;
            };
            for row in &self.object(&col.value)?.dictionary.as_ref()?.elements {
                let Some(&y) = rows.by_id.get(self.uuid(&row.key)?) else {
                    continue;
                };
                table[y][x] = Some(self.object(&row.value)?.note.as_ref()?);
            }
        }
        Some(table)
    }
}
