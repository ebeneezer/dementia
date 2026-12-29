import { invoke, isTauri } from '@tauri-apps/api/core'
import { hierarchy, newFolder, upgrade, type Stored, type Entry } from './model'

export interface Store {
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
    ? { entries: (await invoke<Stored[]>('load_records')).map(upgrade), save: record => invoke('save_record', { record }) }
    : await (await import('./browser')).openBrowserStore()

  if (!store.entries.some(e => e.kind === 'directory' && !e.parent && !e.trashed)) {
    const folder = { ...newFolder('Notizen'), revision: 1 }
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

  constructor(private store: Store) {
    for (const item of store.entries) this.revisions.set(item.id, item.revision)
  }

  get dirty() { return this.pending.size > 0 }

  write(entry: Entry) {
    this.pending.set(entry.id, entry)
    this.flush()
  }

  flush() {
    for (const entry of this.pending.values()) {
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
      await this.store.save({ ...entry, revision })
    } catch (error) {
      if (this.active.get(id) !== entry) return
      this.active.delete(id)
      if (!this.store.orderedTransactions) this.revisions.set(id, revision - 1)
      this.error = String(error).includes('conflict')
        ? 'Notiz in einem anderen Fenster geändert. Bitte kopieren Sie Ihre Änderungen vor dem Neuladen.'
        : 'Änderungen nicht gesichert. Prüfen Sie den freien Speicherplatz.'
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
