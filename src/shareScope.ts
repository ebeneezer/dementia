import {v5 as stable} from 'uuid'
import {attachments,newFolder,type Entry,type Note,type Folder} from './model'
import {fileMap} from './media'
import type {Store} from './storage'

export type Original = Note|Folder
export type Scope = {records:string[];attachments:string[]}
export type Projection = {scope:Scope;entries:Original[]}
const library=async()=>{
  const core=await import('./wasm/dementia_core')
  await core.default()
  return core.sharingScope
}
let ready:ReturnType<typeof library>|undefined
// A direct note needs a syntactically valid folder, without disclosing even
// the identifier of its parent. The placeholder is local to this projection.
const container=(root:string)=>stable('dementia/shared-note',root)
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)

export async function project(records:Entry[],root:string,locked:string[]=[]):Promise<Projection> {
  const scopeOf=await (ready??=library())
  const excluded=records.filter(e=>e.kind!=='deleted' && e.protection).map(e=>e.id)
  const scope:Scope=JSON.parse(scopeOf(JSON.stringify([records,root,[...locked,...excluded]])))
  const byId=new Map(records.map(record=>[record.id,record]))
  const entries=scope.records.map(id=>{
    const item=byId.get(id)
    if(!item || item.kind==='deleted' || item.trashed) throw Error('invalid-scope')
    // Device-specific revision counters and pins are not shared.
    const normalized=item.kind==='document' ? {...item,pinned:false,folder:id===root?container(root):item.folder}
      : {...item,parent:id===root?null:item.parent}
    return {...normalized,revision:1}
  })
  fileMap(entries)
  return {scope,entries}
}

// Untrusted encrypted content must also be a valid, closed tree with exactly
// the identifiers authorized by the service. No references into our library.
export async function validateProjection(entries:Original[],root:string,kind:'note'|'folder',expected:Scope) {
  const input:Entry[]=[...entries]
  if(kind==='note') input.push({...newFolder('Shared'),id:container(root),revision:1})
  const result=await project(input,root)
  if(!same(result.scope,expected) || !same(result.entries,entries) ||
      entries.find(e=>e.id===root)?.kind!==(kind==='note'?'document':'directory')) throw Error('invalid-scope')
  return result.entries
}

// Editors may change text and layout. Never accept structural moves, new file
// references or a file copied across note boundaries on their authority.
export function checkEdits(base:Original[],next:Original[]) {
  if(base.length!==next.length) throw Error('invalid-edits')
  const files=(n:Note)=>attachments(n).map(f=>[f.id,f.key,f.size,f.mime,f.name,f.rotation]).sort()
  for(let i=0;i<base.length;i++) {
    const a=base[i],b=next[i]
    if(a.kind==='directory' && same(a,b)) continue
    if(a.kind!=='document' || b.kind!=='document' || a.id!==b.id || a.folder!==b.folder ||
      a.trashed!==b.trashed || a.version!==b.version || !same(files(a),files(b))) throw Error('invalid-edits')
  }
}

// A moved-out or removed note is never restored by a late edit.
export async function mergeEdits(store:Store,base:Original[],latest:Original[],edits:Original[]) {
  checkEdits(base,edits)
  const positions=new Map(base.map((e,i)=>[e.id,i]))
  return Promise.all(latest.map(async current=>{
    const i=positions.get(current.id)
    if(i===undefined || current.kind!=='document') return current
    const original=base[i],edit=edits[i]
    if(original.kind!=='document' || edit.kind!=='document' || same(original.blocks,edit.blocks) ||
       same(current.blocks,edit.blocks)) return current
    const merged=await store.merge(original,current,edit)
    if(!merged || merged.kind!=='document') throw Error('share-conflict')
    return {...current,blocks:merged.blocks,modified:Math.max(current.modified,Math.min(edit.modified,Date.now()))}
  }))
}
