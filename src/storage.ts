import {t} from './language'
import {base64} from './binary'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { hierarchy, newFolder, upgrade, type Stored, type Entry } from './model'

export interface Store {
  localOnly?: boolean
  readPart(id:string,part:number):Promise<Uint8Array<ArrayBuffer> | undefined>
  writePart(id:string,part:number,bytes:Uint8Array<ArrayBuffer>):Promise<void>
  restore(empty:string,entries:Entry[]):Promise<void>
  replaceRecords(entries:Entry[]):Promise<void>
  readState(slot: string): Promise<string | null>
  writeState(slot: string, json: string): Promise<void>
  merge(base: Entry, local: Entry, remote: Entry): Promise<Entry | null>
  logout?(): Promise<void>
  alone?(): Promise<void>
  entries: Entry[]
  orderedTransactions?: boolean
  save: (entry: Entry) => Promise<void>
}

export async function openStore(): Promise<Store> {
  if (!isTauri() && navigator.locks) {
    // Key creation and creation of the first folder must agree across tabs.
    return navigator.locks.request('dementia-open', initialize)
  }
  return initialize()
}

async function initialize(): Promise<Store> {
  const store: Store = isTauri()
    ? {
      localOnly: await invoke<boolean>('local_only'),
      entries: (await invoke<Stored[]>('load_records')).map(upgrade),
      async readPart(id,part) {
        const bytes=new Uint8Array(await invoke<ArrayBuffer>('read_part',{id,part}))
        return bytes.length ? bytes : undefined
      },
      writePart:(id,part,data)=>invoke('write_part',{id,part,data:base64(data)}),
      replaceRecords:entries=>invoke('replace_records',{entries}),
      restore:(empty,entries)=>invoke('restore_collection',{empty,entries}),
      save: record => invoke('save_record', { record }),
      readState: slot => invoke('read_state', {slot}),
      writeState: (slot, json) => invoke('write_state', {slot,json}),
      merge: (base,local,remote) => invoke('merge_records', {base,local,remote}),
    }
    : await (await import('./browser')).openBrowserStore()

  if (!store.entries.some(e => e.kind === 'directory' && !e.parent && !e.trashed)) {
    const folder = { ...newFolder(t('Notizen')), revision: 1 }
    await store.save(folder)
    store.entries.push(folder)
  }
  const {byId: folders} = hierarchy(store.entries.filter(e => e.kind === 'directory'))
  if (store.entries.some(e => e.kind === 'document' && !folders.has(e.folder))) {
    throw new Error('missing-folder')
  }
  return store
}

// IndexedDB serializes transactions itself. Submit each edit before the tab
// can close. Native IPC needs explicit ordering and coalesces pending edits.
export class Writer {
  private pending = new Map<string, Entry>()
  private active = new Map<string, Entry>()
  private revisions = new Map<string, number>()
  error = ''
  onChange = () => {}

  private receiving = new Set<string>()
  readonly saved = new Map<string, Entry>()
  onCommit = () => {}
  canReceive = (_incoming?:Entry) => true
  onReceive = (_entry: Entry) => {}

  constructor(readonly store: Store) {
    for (const item of store.entries) {
      this.revisions.set(item.id, item.revision)
      this.saved.set(item.id, item)
    }
  }

  get dirty() { return this.pending.size > 0 || this.receiving.size > 0 }

  // Reserve the next local revision. If the user types during the disk write,
  // queue that edit, leave the editor intact and reconcile against the old base.
  async receive(previous: Entry | undefined, incoming: Entry): Promise<Entry | undefined> {
    const {id} = incoming
    if (this.dirty || this.saved.get(id) !== previous || !this.canReceive(incoming)) return
    const next = {...incoming, revision:(this.revisions.get(id) ?? 0) + 1}
    this.receiving.add(id)
    try {
      await this.store.save(next)
      this.revisions.set(id, next.revision)
      this.saved.set(id,next)
      if (this.pending.has(id)) return
      this.onReceive(next)
      return next
    } finally {
      this.receiving.delete(id)
      this.flush()
    }
  }

  async replace(entries:Entry[]) {
    if(this.dirty || entries.some(e=>this.saved.get(e.id)?.revision!==e.revision)) throw Error('not-clean')
    const next=entries.map(e=>({...e,revision:e.revision+1}))
    for(const entry of next) this.receiving.add(entry.id)
    try {
      await this.store.replaceRecords(next)
      for(const entry of next) {
        this.saved.set(entry.id,entry)
        this.revisions.set(entry.id,entry.revision)
      }
      this.onCommit()
      return next
    } finally { this.receiving.clear() }
  }

  write(entry: Entry) {
    this.pending.set(entry.id, entry)
    this.flush()
  }

  flush() {
    for (const entry of this.pending.values()) {
      if (this.receiving.has(entry.id)) continue
      if (entry.kind === 'document' && this.pending.has(entry.folder)) continue
      if (entry.kind === 'directory' && entry.parent && this.pending.has(entry.parent)) continue
      const active = this.active.get(entry.id)
      if (active && (active === entry || !this.store.orderedTransactions)) continue
      void this.persist(entry)
    }
  }

  private async persist(entry: Entry) {
    const { id } = entry
    this.active.set(id, entry)
    const revision = (this.revisions.get(id) ?? 0) + 1
    this.revisions.set(id, revision)
    try {
      const durable = { ...entry, revision }
      await this.store.save(durable)
      this.saved.set(id,durable)
      this.onCommit()
    } catch (error) {
      if (this.active.get(id) !== entry) return
      this.active.delete(id)
      if (!this.store.orderedTransactions) this.revisions.set(id, revision - 1)
      this.error = String(error).includes('conflict')
        ? t('Notiz in einem anderen Fenster geändert. Bitte kopieren Sie Ihre Änderungen vor dem Neuladen.')
        : t('Änderungen nicht gesichert. Prüfen Sie den freien Speicherplatz.')
      this.onChange()
      return
    }
    if (this.active.get(id) !== entry) return
    this.active.delete(id)
    if (this.pending.get(id) === entry) this.pending.delete(id)
    if (!this.dirty) this.error = ''
    this.onChange()
    this.flush()
  }
}
