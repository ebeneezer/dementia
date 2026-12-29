import { openDB, unwrap, type DBSchema, type IDBPDatabase } from 'idb'
import { v4 as uuid } from 'uuid'
import init, { Vault } from './wasm/dementia_core'
import { upgrade, type Entry } from './model'

interface KeyEnvelope {
  wrappingKey: CryptoKey
  wrapped: ArrayBuffer
}

interface Records extends DBSchema {
  keys: { key: string; value: KeyEnvelope }
  records: {
    key: string
    value: { slot: string; id: string; bytes: Uint8Array }
    indexes: { byId: string }
  }
}

async function browserKey(db: IDBPDatabase<Records>): Promise<Vault> {
  const subtle = crypto.subtle
  let envelope = await db.get('keys', 'local')
  if (!envelope) {
    if (await db.count('records')) throw new Error('missing-key')
    const wrappingKey = await subtle.generateKey({ name: 'AES-KW', length: 256 }, false, ['wrapKey', 'unwrapKey'])
    const key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt'])
    const wrapped = await subtle.wrapKey('raw', key, wrappingKey, 'AES-KW')
    // Two tabs may start simultaneously. Only the first one creates the key.
    const tx = db.transaction('keys', 'readwrite', { durability: 'strict' })
    envelope = await tx.store.get('local')
    if (!envelope) {
      envelope = { wrappingKey, wrapped }
      await tx.store.add(envelope, 'local')
    }
    await tx.done
  }
  const key = await subtle.unwrapKey('raw', envelope.wrapped, envelope.wrappingKey, 'AES-KW',
    { name: 'AES-GCM' }, true, ['encrypt'])
  const bytes = new Uint8Array(await subtle.exportKey('raw', key))
  try { return new Vault(bytes) } finally { bytes.fill(0) }
}

export async function openBrowserStore() {
  await init()
  const db = await openDB<Records>('dementia', 1, {
    upgrade(database) {
      const records = database.createObjectStore('records', { keyPath: 'slot' })
      records.createIndex('byId', 'id', { unique: true })
      database.createObjectStore('keys')
    },
  })
  const vault = await browserKey(db)
  const decode = ({id, bytes}: Records['records']['value']): Entry => upgrade(JSON.parse(vault.open(id, bytes)))
  const rows = await db.getAll('records')
  const entries = rows.map(decode)
  const locations = new Map(entries.filter(e => e.kind === 'document').map(e => [e.id, e.folder]))
  const slots = new Map(rows.map(row => [row.id, row.slot]))
  const queued = new Map<string, string>()
  return {
    entries,
    orderedTransactions: true,
    save(entry: Entry) {
      const bytes = vault.seal(JSON.stringify(entry))
      const previous = queued.get(entry.id) ?? slots.get(entry.id)
      const slot = uuid()
      // Reparenting or purging a folder depends on other records too. Check
      // that snapshot in the same transaction to avoid cycles and orphans.
      const structural = entry.kind !== 'document'
      const destination = entry.kind === 'document' && locations.get(entry.id) !== entry.folder
        ? entry.folder : null
      return new Promise<void>((resolve, reject) => {
        const tx = unwrap(db).transaction('records', 'readwrite', { durability: 'strict' })
        const records = tx.objectStore('records')
        let conflict = false
        const finish = () => {
          if (queued.get(entry.id) === slot) queued.delete(entry.id)
        }
        tx.oncomplete = () => {
          slots.set(entry.id, slot)
          if (entry.kind === 'document') locations.set(entry.id, entry.folder)
          else locations.delete(entry.id)
          finish()
          resolve()
        }
        tx.onabort = () => {
          finish()
          reject(conflict || tx.error?.name === 'ConstraintError' ? new Error('conflict') : tx.error)
        }
        try {
          if (structural) {
            const expected = new Set(new Map([...slots, ...queued]).values())
            const keys = records.getAllKeys()
            keys.onsuccess = () => {
              if (keys.result.length !== expected.size || keys.result.some(k => !expected.has(String(k)))) {
                conflict = true
                tx.abort()
              }
            }
          } else if (destination) {
            const parent = records.index('byId').getKey(destination)
            const expected = queued.get(destination) ?? slots.get(destination)
            parent.onsuccess = () => {
              if (!expected || parent.result !== expected) {
                conflict = true
                tx.abort()
              }
            }
          }
          // Remove only our version. The unique index rejects stale replacements.
          if (previous) records.delete(previous)
          records.add({ slot, id: entry.id, bytes })
          if (!structural && !destination) tx.commit()
          queued.set(entry.id, slot)
        } catch (error) {
          tx.abort()
          reject(error)
        }
      })
    },
  }
}
