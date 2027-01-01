import {base64,unbase64} from './binary'
import {t} from './language'
import {prepareFiles,protectedFiles,rememberFiles} from './media'
import {hierarchy,type Entry,type Note,type Folder} from './model'
import type {Store} from './storage'
import type {Vault} from './wasm/dementia_core'

type Item=Note|Folder
type Layer={root:string;salt:string;vault:Vault;devices?:string}
const parent=(item:Item)=>item.kind==='document'?item.folder:item.parent

export async function derivePassword(password:string,salt:string) {
  const utf8=new TextEncoder()
  const bytes=utf8.encode(password)
  try {
    const source=await crypto.subtle.importKey('raw',bytes,'PBKDF2',false,['deriveBits'])
    return new Uint8Array(await crypto.subtle.deriveBits({
      name:'PBKDF2',hash:'SHA-256',salt:utf8.encode('dementia/protection/1/'+salt),iterations:600000,
    },source,256))
  } finally {bytes.fill(0)}
}

export async function layer(root:string,salt:string,bytes:Uint8Array,devices?:string):Promise<Layer> {
  const core=await import('./wasm/dementia_core')
  await core.default()
  return {root,salt,vault:new core.Vault(bytes),devices}
}

// Each layer encloses a complete, validated record. Even a nested lock's
// encrypted payload stays inside the enclosing folder's authentication.
function wrap(item:Item,{root,salt,vault,devices}:Layer):Item {
  const body=base64(vault.seal(JSON.stringify({...item,revision:item.revision||1})))
  const protection={root,salt,body,files:protectedFiles(item),...(root===item.id && devices?{devices}:{})}
  const header={id:item.id,modified:item.modified,revision:item.revision,trashed:item.trashed,version:4 as const,protection}
  return item.kind==='document'
    ? {...header,kind:'document',blocks:[],pinned:false,folder:item.folder}
    : {...header,kind:'directory',name:'',parent:item.parent}
}
function unwrap(item:Item,key:Layer):Item {
  const lock=item.protection
  if(!lock || key.root!==lock.root || key.salt!==lock.salt) throw Error('lock-changed')
  const inner:Item=JSON.parse(key.vault.open(item.id,unbase64(lock.body)))
  if(inner.kind!==item.kind || parent(inner)!==parent(item) ||
      inner.trashed!==(lock.sealedTrash??item.trashed)) throw Error('lock-changed')
  rememberFiles(lock.files)
  return {...inner,revision:item.revision,trashed:item.trashed,modified:item.modified}
}
function seal(item:Item,keys:Layer[]) {
  return keys.reduceRight(wrap,item)
}

export class Locks {
  private keys=new Map<string,Layer>()
  private comparisons=new Map<string,Layer>()
  private decoded=new WeakMap<Item,Item>()
  generation=0
  get active() { return this.keys.size>0 }
  salt(id:string) { return this.keys.get(id)?.salt }
  close(note?:Note) {
    this.generation++
    // A note's own layer is independent of every enclosing folder.
    // A newly sealed note has no open key and the store replaces its record.
    if(note) {
      const key=this.keys.get(note.id)
      if(key) {
        key.vault.free()
        this.keys.delete(note.id)
        this.decoded=new WeakMap()
      }
    } else {
      for(const key of this.keys.values()) key.vault.free()
      this.keys.clear()
      this.decoded=new WeakMap()
    }
    for(const key of this.comparisons.values()) key.vault.free()
    this.comparisons.clear()
  }
  verify(item:Item,key:Layer) { unwrap(item,key) }
  compare(key:Layer) {
    this.comparisons.get(key.salt)?.vault.free()
    this.comparisons.set(key.salt,key)
  }
  unlock(key:Layer) {
    this.keys.get(key.root)?.vault.free()
    this.keys.set(key.root,key)
    this.decoded=new WeakMap()
  }
  read(item:Item) {
    if(!item.protection) return item
    const cached=this.decoded.get(item)
    if(cached) return cached
    let current=item
    while(current.protection) {
      const key=this.keys.get(current.protection.root)
      if(!key || key.salt!==current.protection.salt) break
      try {current=unwrap(current,key)} catch {break}
    }
    if(current.protection && current.kind==='directory') current={...current,name:t('Gesperrter Ordner')}
    this.decoded.set(item,current)
    return current
  }

  view(rawFolders:Folder[],rawNotes:Note[]) {
    const allFolders=rawFolders.map(f=>this.read(f) as Folder)
    const tree=hierarchy(allFolders)
    const path=(item:Item)=>[...tree.path(parent(item)??''),item]
    const hidden=(item:Item)=>tree.path(parent(item)??'').some(f=>!!f.protection)
    const folders=allFolders.filter(f=>!hidden(f))
    const notes=rawNotes.filter(n=>!hidden(n)).map(n=>this.read(n) as Note)
    const blocked=new Set<string>()
    const protectedIds=new Set<string>()
    for(const item of [...rawFolders,...rawNotes]) if(item.protection) {
      protectedIds.add(item.id)
      for(const ancestor of path(item)) blocked.add(ancestor.id)
    }
    const keys=(item:Item,parentsOnly=false)=>(parentsOnly?path(item).slice(0,-1):path(item)).flatMap(f=>{
      if(f.protection) throw Error('locked')
      const key=this.keys.get(f.id)
      return key?[key]:[]
    })
    return {folders,notes,blocked,protectedIds,
      encode:(item:Item)=>seal(item,keys(item)),
      // Only edit the authenticated outer metadata of an independently
      // locked item. Preserve its body, file manifest and enclosing locks.
      updateLock:(item:Item,change:{trashed:boolean}|{devices:string})=>{
        const lock=item.protection
        if(!lock || lock.root!==item.id) throw Error('lock-changed')
        const outer=keys(item,true)
        if('devices' in change) return seal({...item,protection:{...lock,...change}},outer)
        if(item.kind!=='document' || item.trashed===change.trashed) throw Error('lock-changed')
        const protection={...lock}
        if(lock.sealedTrash===undefined) protection.sealedTrash=item.trashed
        else delete protection.sealedTrash
        return seal({...item,protection,trashed:change.trashed,modified:Date.now()},outer)
      },
      inspect:(entry:Entry):Entry|undefined=>{
        if(entry.kind==='deleted') return entry
        let current=this.read(entry)
        if(hidden(current)) return
        while(current.protection) {
          const key=this.comparisons.get(current.protection.salt)
          if(!key) break
          try {current=unwrap(current,key)} catch {break}
        }
        return current
      },
      inside:(item:Item)=>tree.path(parent(item)??'').some(f=>protectedIds.has(f.id)),
      contains:(item:Item,id:string)=>item.id===id || item.kind==='directory' &&
        (tree.within(id,item.id) || rawNotes.some(n=>n.id===id && tree.within(n.folder,item.id))),
      // A child created offline before this device learned about a new
      // parent lock must be enclosed before its first upload.
      pendingChildren:async (store:Store,pending:Entry[],folder:Folder,key:Layer)=>{
        const next:Item[]=[]
        const parents=tree.path(folder.parent??'').flatMap(f=>this.keys.get(f.id)??[])
        for(const entry of pending) {
          if(entry.kind==='deleted' || !tree.within(parent(entry)??'',folder.id)) continue
          let current:Item=entry
          for(const k of parents) current=unwrap(current,k)
          if(current.protection?.salt===key.salt) continue
          await prepareFiles(store,current)
          next.push(seal(wrap(current,key),parents))
        }
        return next
      },
      // Strip only enclosing layers. Independent inner locks are opaque,
      // including when their owners have an open editing session.
      change:async (store:Store,records:Entry[],target:Item,key:Layer,remove:boolean)=>{
        const enclosing=keys(target,true)
        const next:Item[]=[]
        for(const entry of records) {
          if(entry.kind==='deleted' || (entry.id!==target.id &&
            (target.kind!=='directory' || !tree.within(parent(entry)??'',target.id)))) continue
          let current:Item=entry
          for(const k of enclosing) current=unwrap(current,k)
          if(remove) current=unwrap(current,key)
          else {
            await prepareFiles(store,current)
            current=wrap(current,key)
          }
          next.push(seal(current,enclosing))
        }
        if(!next.some(e=>e.id===target.id)) throw Error('not-clean')
        return next
      },
    }
  }
}

export type LockRequest={item:Item;mode:'set'|'open'|'remove'|'compare'|'code'|'delete'|'restore'|'purge';salt:string}
