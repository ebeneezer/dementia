import { openDB, unwrap, type DBSchema, type IDBPDatabase } from 'idb'
import { v4 as uuid } from 'uuid'
import init, { Vault, mergeRecords } from './wasm/dementia_core'
import { upgrade, type Entry } from './model'
import {base64,unbase64} from './binary'

interface KeyEnvelope {
  wrappingKey: CryptoKey
  wrapped: ArrayBuffer
}

interface Records extends DBSchema {
  keys: { key: string; value: KeyEnvelope }
  sync: { key: string; value: Uint8Array }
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
    if (await db.count('records') || await db.count('sync')) throw new Error('missing-key')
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
  const db = await openDB<Records>('dementia', 2, {
    upgrade(database, version) {
      database.createObjectStore('sync')
      if (version) return
      const records = database.createObjectStore('records', { keyPath: 'slot' })
      records.createIndex('byId', 'id', { unique: true })
      database.createObjectStore('keys')
    },
  })
  // Local-only tabs may coexist. A synchronizing tab owns its profile for
  // the lifetime of the page, including its decrypted data and logout.
  const connected = !!(await db.getKey('sync','account'))
  if (connected && !navigator.locks) throw new Error('profile-lock')
  if (navigator.locks) {
    await new Promise<void>((ready, reject) => {
      void navigator.locks.request('dementia-profile', {
        mode:connected ? 'exclusive' : 'shared', ifAvailable:true,
      }, lock => {
        if (!lock) return reject(new Error('profile-in-use'))
        ready()
        return new Promise<void>(release => {
          window.addEventListener('pagehide', () => {
            document.documentElement.hidden = true
            db.close()
            release()
          }, {once:true})
          window.addEventListener('pageshow', event => { if (event.persisted) location.reload() })
        })
      }).catch(reject)
    })
  }
  // IndexedDB reads follow previously queued writes, even when their
  // completion events have not yet updated the in-memory slot map.
  const expectedSlots = () => new Set(new Map([...slots, ...queued]).values())
  async function alone() {
    if (!navigator.locks) throw new Error('profile-lock')
    const locks = await navigator.locks.query()
    if (locks.held?.filter(l => l.name === 'dementia-profile').length !== 1) throw new Error('profile-in-use')
    // A tab that closed before setup could have committed changes after our
    // snapshot. Never activate or clear the profile from a stale library.
    const expected = expectedSlots()
    const keys = await db.getAllKeys('records')
    if (expected.size !== keys.length || keys.some(k => !expected.has(k))) throw new Error('profile-in-use')
  }
  const vault = await browserKey(db)
  const decode = ({id, bytes}: Records['records']['value']): Entry => upgrade(JSON.parse(vault.open(id, bytes)))
  // A tab can be destroyed between the input event and IndexedDB's commit.
  // Journal the already sealed bytes synchronously. A later tab may replay
  // them only over a known predecessor of this exact chain of writes.
  const prefix='dementia.pending.'
  const tab=prefix+uuid()+'.'
  const chains=new Map<string,(string|null)[]>()
  function forget(key:string) {
    try {localStorage.removeItem(key)} catch { /* IndexedDB is authoritative. */ }
  }
  function journals() {
    try {return Object.keys(localStorage).filter(k=>k.startsWith(prefix))} catch {return []}
  }
  const pending=journals()
  if(pending.length && navigator.locks &&
      (await navigator.locks.query()).held?.filter(l=>l.name==='dementia-profile').length===1) {
    for(const key of pending) {
      const id=key.split('.').at(-1)!
      let next,chain,parent
      try {
        const data=JSON.parse(localStorage.getItem(key)!)
        next={id,slot:data.slot as string,bytes:unbase64(data.bytes)}
        chain=data.chain as (string|null)[]
        const entry=decode(next)
        if(entry.kind!=='document' || !Array.isArray(chain)) throw Error('journal')
        parent=entry.folder
      } catch {forget(key);continue}
      const tx=db.transaction('records','readwrite',{durability:'strict'})
      const index=tx.store.index('byId')
      const current=await index.getKey(id)
      if(chain.includes(current??null) && await index.getKey(parent)) {
        if(current) await tx.store.delete(current)
        await tx.store.add(next)
      }
      await tx.done
      forget(key)
    }
  }
  const rows = await db.getAll('records')
  const entries = rows.map(decode)
  const locations = new Map(entries.filter(e => e.kind === 'document').map(e => [e.id, e.folder]))
  const slots = new Map(rows.map(row => [row.id, row.slot]))
  const queued = new Map<string, string>()
  let localOnly = false
  try { localOnly = localStorage.getItem('dementia.localOnly')==='1' } catch { localOnly=true }
  return {
    entries,
    localOnly,
    orderedTransactions: true,
    alone,
    // Media parts are already encrypted with a per-file key. Using the
    // existing binary store also keeps logout atomic for all local data.
    async readPart(id:string,part:number) {
      const data=await db.get('sync','media/'+id+'/'+part)
      return data?.slice()
    },
    async writePart(id:string,part:number,data:Uint8Array<ArrayBuffer>) {
      const tx=db.transaction('sync','readwrite',{durability:'strict'})
      const key='media/'+id+'/'+part
      const prior=await tx.store.get(key)
      if(prior && (prior.length!==data.length || !data.every((b,i)=>prior[i]===b))) throw Error('part-conflict')
      if(!prior) await tx.store.add(data,key)
      await tx.done
    },
    async replaceRecords(entries:Entry[]) {
      const next=entries.map(e=>({slot:uuid(),id:e.id,bytes:vault.seal(JSON.stringify(e))}))
      await navigator.locks.request('dementia-open',async()=>{
        await alone()
        const tx=db.transaction('records','readwrite',{durability:'strict'})
        const keys=await tx.store.getAllKeys()
        const expected=expectedSlots()
        if(keys.length!==expected.size || keys.some(k=>!expected.has(k))) throw Error('profile-in-use')
        await Promise.all([...next.flatMap(row=>[tx.store.delete(slots.get(row.id)!),tx.store.add(row)]),tx.done])
        for(const row of next) slots.set(row.id,row.slot)
      })
    },
    async restore(empty:string,entries:Entry[]) {
      const next=entries.map(e=>({slot:uuid(),id:e.id,bytes:vault.seal(JSON.stringify(e))}))
      await navigator.locks.request('dementia-open',async()=>{
        await alone()
        const tx=db.transaction(['records','sync'],'readwrite',{durability:'strict'})
        const records=tx.objectStore('records'), sync=tx.objectStore('sync')
        const account=await sync.get('account')
        const keys=await records.getAllKeys()
        if(keys.length!==1 || keys[0]!==slots.get(empty) ||
          (account && !JSON.parse(vault.openState('account',account)).pending)) throw Error('not-empty')
        localStorage.setItem('dementia.localOnly','1')
        await Promise.all([records.clear(),sync.delete('account'),...next.map(row=>records.add(row)),tx.done])
      })
    },
    async readState(slot: string) {
      const bytes = await db.get('sync',slot)
      return bytes ? vault.openState(slot,bytes) : null
    },
    async writeState(slot: string, json: string) {
      const bytes = vault.sealState(slot,json)
      const save = async () => {
        if (slot === 'account') await alone()
        const tx = db.transaction('sync','readwrite',{durability:'strict'})
        await tx.store.put(bytes,slot)
        await tx.done
      }
      if (slot === 'account') await navigator.locks.request('dementia-open',save)
      else await save()
    },
    async merge(base: Entry, local: Entry, remote: Entry): Promise<Entry | null> {
      return JSON.parse(mergeRecords(JSON.stringify([base,local,remote])))
    },
    async logout() {
      await navigator.locks.request('dementia-open', async () => {
        await alone()
        localStorage.setItem('dementia.localOnly','1')
        const tx = db.transaction(['records','keys','sync'],'readwrite',{durability:'strict'})
        await Promise.all([tx.objectStore('records').clear(),tx.objectStore('keys').clear(),
          tx.objectStore('sync').clear(),tx.done])
        vault.free()
        journals().forEach(forget)
        try {Object.keys(localStorage).filter(k=>k.startsWith('dementia.passkey.')).forEach(forget)}
        catch { /* Optional local passkey envelopes. */ }
        try { localStorage.removeItem('dateGrouping') } catch { /* Optional display preference. */ }
        db.close()
      })
    },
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
          if (queued.get(entry.id) === slot) {
            queued.delete(entry.id)
            if(chains.delete(entry.id)) forget(tab+entry.id)
          }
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
            const expected = expectedSlots()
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
          if(!structural) {
            const chain=chains.get(entry.id)??[]
            chain.push(previous??null)
            chains.set(entry.id,chain)
            try {localStorage.setItem(tab+entry.id,JSON.stringify({slot,chain,bytes:base64(bytes)}))}
            catch {forget(tab+entry.id)} // Quota or disabled storage. Keep the strict transaction.
          }
          queued.set(entry.id, slot)
        } catch (error) {
          tx.abort()
          reject(error)
        }
      })
    },
  }
}
