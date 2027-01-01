import {base64,unbase64} from './binary'
import {t} from './language'
import {prepareFiles,protectedFiles,rememberFiles} from './media'
import {hierarchy,type Entry,type Note,type Folder} from './model'
import type {Store} from './storage'
import type {Vault} from './wasm/dementia_core'

type Item=Note|Folder
export type Layer={root:string;salt:string;vault:Vault;devices?:string}
const parent=(item:Item)=>item.kind==='document'?item.folder:item.parent
const topLevel='00000000-0000-0000-0000-000000000000'

// Keep a closed item's body intact. Its original parent remains bound to
// the ciphertext, even after several moves before the next unlock.
function relocate(item:Item,destination:string):Item {
  const next=item.kind==='document'?{...item,folder:destination}:{...item,parent:destination||null}
  if(item.protection) {
    if(item.protection.root!==item.id) throw Error('lock-changed')
    const sealed=item.protection.sealedParent??parent(item)??topLevel
    next.protection={...item.protection}
    if(sealed===(destination||topLevel)) delete next.protection.sealedParent
    else next.protection.sealedParent=sealed
  }
  return {...next,modified:Date.now()}
}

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

// Only the item's name crosses its own lock. Exclude soft line breaks,
// subsequent text, tables and attachment names from the visible title.
export function lockTitle(item:Item) {
  if(item.protection) return item.protection.title
  const first=item.kind==='document' ? item.blocks[0] : undefined
  const text=item.kind==='directory' ? item.name : first?.kind==='paragraph'
    ? first.runs.map(r=>r.file?'':r.text).join('').split(/[\r\n]/,1)[0].trim() : ''
  return Array.from(text.slice(0,512)).slice(0,256).join('').trim() || undefined
}

// Each layer encloses a complete, validated record. Even a nested lock's
// encrypted payload stays inside the enclosing folder's authentication.
function wrap(item:Item,{root,salt,vault,devices}:Layer):Item {
  const body=base64(vault.seal(JSON.stringify({...item,revision:item.revision||1})))
  const protection={root,salt,body,files:protectedFiles(item),...(root===item.id?{title:lockTitle(item),devices}:{})}
  const header={id:item.id,modified:item.modified,revision:item.revision,trashed:item.trashed,version:4 as const,protection}
  return item.kind==='document'
    ? {...header,kind:'document',blocks:[],pinned:false,folder:item.folder}
    : {...header,kind:'directory',name:'',parent:item.parent}
}
function unwrap(item:Item,key:Layer):Item {
  const lock=item.protection
  if(!lock || key.root!==lock.root || key.salt!==lock.salt) throw Error('lock-changed')
  const inner:Item=JSON.parse(key.vault.open(item.id,unbase64(lock.body)))
  if(inner.kind!==item.kind || (parent(inner)??topLevel)!==(lock.sealedParent??parent(item)??topLevel) ||
      inner.trashed!==(lock.sealedTrash??item.trashed)) throw Error('lock-changed')
  rememberFiles(lock.files)
  if(inner.kind==='document' && item.kind==='document') inner.folder=item.folder
  if(inner.kind==='directory' && item.kind==='directory') inner.parent=item.parent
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
  close(inScope?: (id:string)=>boolean) {
    this.generation++
    // Closing a folder also ends independent sessions below it.
    const before=this.keys.size
    for(const [id,key] of this.keys) {
      if(inScope && !inScope(id)) continue
      key.vault.free()
      this.keys.delete(id)
    }
    if(!inScope || this.keys.size!==before) this.decoded=new WeakMap()
    for(const key of this.comparisons.values()) key.vault.free()
    this.comparisons.clear()
  }
  verify(item:Item,key:Layer) { return unwrap(item,key) }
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
    if(current.protection && current.kind==='directory') current={...current,name:current.protection.title ?? t('Gesperrter Ordner')}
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
      // Only the root changes parent. Descendants need new outer layers
      // only when the path crosses a protection boundary.
      move:async (store:Store,records:Map<string,Entry>,target:Item,destination:string,verified?:Layer)=>{
        const from=keys(target,true)
        const folder=tree.byId.get(destination)
        if(destination && !folder || !destination && target.kind==='document' ||
          tree.hidden.has(destination) || tree.within(destination,target.id)) throw Error('not-clean')
        const to=folder?keys(folder,!!verified):[]
        if(verified) {
          if(!folder?.protection || folder.id!==verified.root || folder.protection.salt!==verified.salt)
            throw Error('lock-changed')
          to.push(verified)
        }
        const root=records.get(target.id)
        if(!root || root.kind!==target.kind || root.trashed || parent(root)!==parent(target)) throw Error('not-clean')
        const subtree=target.kind==='directory' && (from.length!==to.length || from.some((k,i)=>k!==to[i]))
        const next:Item[]=[]
        for(const entry of subtree?records.values():[root]) {
          if(entry.kind==='deleted' || entry!==root && !tree.within(parent(entry)??'',target.id)) continue
          let current:Item=entry
          for(const k of from) current=unwrap(current,k)
          if(entry===root) {
            const own=this.keys.get(target.id)
            current=own?wrap(relocate(unwrap(current,own),destination),own):relocate(current,destination)
          }
          if(to.length && !from.length && !current.protection) await prepareFiles(store,current)
          next.push(seal(current,to))
        }
        return next
      },
      // Only edit the authenticated outer metadata of an independently
      // locked item. Preserve its body, file manifest and enclosing locks.
      updateLock:(item:Item,change:{trashed:boolean}|{devices?:string;title?:string})=>{
        const lock=item.protection
        if(!lock || lock.root!==item.id) throw Error('lock-changed')
        const outer=keys(item,true)
        if(!('trashed' in change)) {
          // A locked folder's displayed name is not part of its empty record.
          const raw=item.kind==='directory'?{...item,name:''}:item
          return seal({...raw,protection:{...lock,...change}},outer)
        }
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
        (tree.byId.has(id) ? tree.within(id,item.id) : rawNotes.some(n=>n.id===id && tree.within(n.folder,item.id))),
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

export type LockRequest={item:Item;mode:'set'|'open'|'remove'|'compare'|'code'|'delete'|'restore'|'purge';salt:string;move?:Item}
