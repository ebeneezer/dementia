import type {MediaQueue} from './media'
import { duplicate, hierarchy, publishable, upgrade, type Entry } from './model'
import { readRecords, type RemoteRecord, type RgwStore } from './rgw'
import { Writer } from './storage'

interface Receipt {
  offline?: Entry
  base?: Entry
  etag: string
  revision: number | null
}
interface Checkpoint {
  account: string
  confirmed?: Receipt
  applying?: { target: Entry; receipt: Receipt }
}
export interface Conflict {
  installed?: Entry
  local: Entry
  remote: Entry
  etag: string
}
function parentOf(entry: Entry) {
  if (entry.kind === 'directory') return entry.parent
  if (entry.kind === 'document') return entry.folder
  return null
}

function parentsFirst(pending: Map<string, Entry>) {
  const visited = new Set<string>()
  const batch: Entry[] = []
  function visit(entry: Entry) {
    if (visited.has(entry.id)) return
    visited.add(entry.id)
    const parent = parentOf(entry)
    const folder = parent && pending.get(parent)
    if (folder) visit(folder)
    batch.push(entry)
  }
  pending.forEach(visit)
  // Tombstones follow child moves. A parent purge may have to wait for
  // a child tombstone from the same non-transactional listing.
  return batch.sort((a,b) => Number(a.kind === 'deleted') - Number(b.kind === 'deleted'))
}

function canonical(entry: Entry) {
  return JSON.stringify({...entry,revision:0,modified:0}, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(k => [k,value[k]])) : value)
}
function equal(a: Entry, b: Entry) {
  return canonical(a) === canonical(b)
}

// One writer per profile. Receipts and the common ancestor are encrypted
// under the device's local key, independently of gateway credentials.
export class Replica {
  private receipts = new Map<string,Receipt>()
  readonly conflicts = new Map<string,Conflict>()
  readonly blocked = new Set<string>()
  constructor(readonly writer: Writer, private account: string, private placeholder?: string,readonly media?:MediaQueue) {}

  async load() {
    const saved = Array.from(this.writer.saved)
    for (let offset=0; offset<saved.length; offset+=24) {
      const batch = saved.slice(offset,offset+24)
      const states = await Promise.all(batch.map(([id]) => this.writer.store.readState(id)))
      for (const [i,[id,entry]] of batch.entries()) {
        const json = states[i]
        if (!json) continue
        const {account,confirmed,applying}: Checkpoint = JSON.parse(json)
        if (account !== this.account) continue
        // A restart between the record replacement and its receipt must not
        // apply a three-way merge twice or acknowledge an unwritten revision.
        const receipt = applying && equal(entry,applying.target) ? applying.receipt : confirmed
        if (receipt) {
          this.receipts.set(id,receipt)
          if(receipt.base) this.media?.observe(receipt.base)
          if(receipt.offline && receipt.base) this.conflicts.set(id,{local:receipt.offline,installed:entry,remote:receipt.base,etag:receipt.etag})
        }
      }
    }
  }

  private skip(entry: Entry) {
    return entry.id === this.placeholder && !this.receipts.has(entry.id) && (entry.kind === 'deleted' ||
      (entry.kind === 'directory' && entry.revision === 1 &&
        !Array.from(this.writer.saved.values()).some(child => parentOf(child) === entry.id)))
  }

  get pending() {
    return new Map(Array.from(this.writer.saved).filter(([id,e]) =>
      this.receipts.get(id)?.revision !== e.revision && !this.skip(e)))
  }

  private async confirm(id:string, confirmed:Receipt) {
    await this.writer.store.writeState(id, JSON.stringify({account:this.account,confirmed}))
    this.receipts.set(id,confirmed)
    if(confirmed.offline && confirmed.base) {
      this.conflicts.set(id,{local:confirmed.offline,installed:this.writer.saved.get(id),remote:confirmed.base,etag:confirmed.etag})
    } else this.conflicts.delete(id)
  }

  // Remove the previous clear merge base before adding a password. Keep
  // the ETag for conditional upload and require a decision on concurrent edits.
  async forgetBase(id:string) {
    const prior=this.receipts.get(id)
    if(prior) await this.confirm(id,{etag:prior.etag,revision:prior.revision})
    else await this.writer.store.writeState(id,'{}')
  }

  private valid(next: Entry) {
    const records = this.writer.saved
    const parent = parentOf(next)
    if (parent && records.get(parent)?.kind !== 'directory') return false
    const current = records.get(next.id)
    if (current && current.kind !== 'deleted' && next.kind !== 'deleted' && current.kind !== next.kind) return false
    if (next.kind === 'document') return true
    const all = [...records.values()].filter(e => e.id !== next.id)
    if (next.kind === 'deleted' && all.some(e => parentOf(e) === next.id)) return false
    try {
      return hierarchy([...all,next].filter(e => e.kind === 'directory')).live.length > 0
    } catch { return false }
  }

  private async apply(local: Entry | undefined, target: Entry, base: Entry, etag: string,offline?:Entry) {
    const {id} = base
    if (!this.valid(target)) { this.blocked.add(id); return }
    const clean = equal(target,base)
    if (local && equal(local,target)) {
      await this.confirm(id,{base,etag,offline,revision:clean ? local.revision : null})
      return
    }
    const receipt = {base,etag,offline,revision:clean ? (local?.revision ?? 0) + 1 : null}
    const journal: Checkpoint = {
      account:this.account,confirmed:this.receipts.get(id),applying:{target,receipt},
    }
    await this.writer.store.writeState(id,JSON.stringify(journal))
    const saved = await this.writer.receive(local,target)
    if (!saved) { this.blocked.add(id); return }
    receipt.revision = clean ? saved.revision : null
    await this.confirm(id,receipt)
  }

  private async reconcile({entry,etag}: RemoteRecord) {
    const remote = upgrade(entry)
    this.media?.observe(remote)
    const {id} = remote
    const local = this.writer.saved.get(id)
    const receipt = this.receipts.get(id)
    // A remotely applied lock immediately replaces a stale clear editor,
    // including across restart. Keep unsent work only in the device-encrypted
    // conflict journal until the owner unlocks and compares both versions.
    if(receipt?.offline || (local && local.kind!=='deleted' && !local.protection &&
       remote.kind!=='deleted' && remote.protection && local.revision!==receipt?.revision)) {
      if(receipt?.offline && (remote.kind==='deleted' || !remote.protection)) {
        this.blocked.add(id)
        return
      }
      await this.apply(local,remote,remote,etag,receipt?.offline??local)
      return
    }
    if (!local || local.revision === receipt?.revision || equal(local,remote)) {
      await this.apply(local,remote,remote,etag)
      return
    }
    const combined = receipt?.base && await this.writer.store.merge(receipt.base,local,remote)
    if (!combined) {
      this.conflicts.set(id,{local,remote,etag})
      return
    }
    await this.apply(local,combined,remote,etag)
  }

  // Explicit choices are tied to both versions shown. A later remote edit
  // must still pass If-Match, even when choosing the local version.
  async resolve(conflict: Conflict, choice: 'local' | 'remote' | 'both', encode?:(entry:Entry)=>Entry) {
    const {local,remote,etag} = conflict
    const installed=conflict.installed??local
    const protectedConflict=(local.kind!=='deleted' && local.protection) || (remote.kind!=='deleted' && remote.protection)
    if(protectedConflict && (!encode || choice==='both')) throw Error('conflict-changed')
    if (this.writer.saved.get(local.id) !== installed || this.conflicts.get(local.id)?.etag !== etag ||
        this.writer.dirty) throw new Error('conflict-changed')
    if (choice === 'both') {
      if (local.kind !== 'document' || remote.kind !== 'document' || !this.valid(remote)) throw new Error('conflict-changed')
      // The independent copy must be durable before accepting the other version.
      const copy = {...duplicate(local),pinned:local.pinned,trashed:local.trashed}
      if (!await this.writer.receive(undefined,copy)) throw new Error('conflict-changed')
    }
    const chosen=choice==='local'?local:remote
    const target=protectedConflict && chosen.kind!=='deleted' && !chosen.protection ? encode!(chosen) : chosen
    if(protectedConflict && target.kind!=='deleted' && !target.protection) throw Error('conflict-changed')
    await this.apply(installed,target,remote,etag)
    if (this.conflicts.has(local.id)) throw new Error('conflict-changed')
  }

  async round(remote: RgwStore, index?: Map<string,string>, candidates = this.pending, initial?:Map<string,RemoteRecord>) {
    this.blocked.clear()
    let received=false
    if (index) {
      const needed: string[] = []
      const cached = new Map<string,RemoteRecord>()
      for (const [id,etag] of index) {
        if (this.receipts.get(id)?.etag === etag) {
          if(!this.receipts.get(id)?.offline) this.conflicts.delete(id)
          continue
        }
        const conflict = this.conflicts.get(id)
        if (conflict?.etag === etag && conflict.local === this.writer.saved.get(id)) continue
        const record=initial?.get(id)
        if (record?.etag===etag) cached.set(id,record)
        else needed.push(id)
      }
      const downloads = new Map<string,Entry>()
      for (const [id,result] of [...cached,...await readRecords(remote,needed)]) {
        downloads.set(id,upgrade(result.entry))
        index.set(id,result.etag)
      }
      for (const item of parentsFirst(downloads)) {
        await this.reconcile({entry:item,etag:index.get(item.id)!})
        received=true
      }
      // A missing object is never a tombstone. Do not silently repopulate
      // a lost bucket from an incomplete device.
      for (const id of this.receipts.keys()) {
        if (!index.has(id)) this.blocked.add(id)
      }
      if (this.placeholder) {
        const first = this.writer.saved.get(this.placeholder)
        if (first?.kind === 'directory' && this.skip(first) &&
            Array.from(this.writer.saved.values()).some(e => e.id!==first.id && e.kind==='directory' && !e.parent && !e.trashed)) {
          await this.writer.receive(first,{id:first.id,version:2,kind:'deleted',revision:1,modified:Date.now()})
        }
      }
    }
    const pending = this.pending
    for (const entry of parentsFirst(pending)) {
      const {id} = entry
      if (candidates.get(id) !== entry || this.writer.saved.get(id) !== entry || this.conflicts.has(id) || this.blocked.has(id)) continue
      const parent = parentOf(entry)
      if(parent && entry.kind!=='deleted') {
        const owner=this.writer.saved.get(parent)
        if(owner?.kind==='directory' && owner.protection && entry.protection?.salt!==owner.protection.salt) {
          this.blocked.add(id)
          continue
        }
      }
      if (parent && (pending.has(parent) || this.blocked.has(parent) || this.conflicts.has(parent))) continue
      if (entry.kind === 'deleted' && [...this.receipts.values()].some(r => r.base && parentOf(r.base) === id)) continue
      const base = this.receipts.get(id)
      if(this.media && entry.kind==='document' && entry.protection?.files.some(f=>!this.media!.ready(f))) continue
      const send=this.media ? publishable(entry,this.media.ready) : entry
      if(send!==entry && base?.base && equal(send,base.base)) continue
      const result = await remote.write(send,base?.etag ?? null)
      if (result.status === 'conflict') {
        await this.reconcile(result.remote)
        continue
      }
      await this.confirm(id,{base:send,etag:result.etag,revision:send===entry ? entry.revision : null})
      pending.delete(id)
    }
    return received
  }
}
