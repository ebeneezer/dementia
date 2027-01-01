import {t} from '../language'
import {imageExtension,ingest} from '../media'
import {hierarchy,newFolder,newNote,type Folder,type Note} from '../model'
import type {Sync} from '../sync'
import {convert,type Preview} from './convert'
import {failure,recordId,type PageRef,type Source,type Section} from './source'

export type Row={
  section:Section;page:PageRef;id:string;preview?:Preview
  result?:'imported'|'existing'|'changed'|'removed';problem?:string
}
export type Plan={rows:Row[];unreadable:{section:Section;reason:string}[]}
export type Context={sync:Sync;shared:(id:string,created?:boolean)=>boolean}

function existing({sync}:Context,id:string,page:PageRef):Row['result'] {
  const prior=sync.writer.saved.get(id)
  if(!prior) return
  if(prior.kind!=='document'||prior.trashed) return 'removed'
  return prior.protection || page.modified>0 && prior.modified!==page.modified?'changed':'existing'
}

export type Target={id:string|null;name?:string;created:Set<string>}
const folderId=(root:string|null,source:string)=>recordId('folder',JSON.stringify([root,source]))

function eligible({sync,shared}:Context,id:string|null,created?:Set<string>) {
  while(id) {
    const folder=sync.writer.saved.get(id)
    if(folder?.kind!=='directory'||folder.trashed||folder.protection||shared(id,created?.has(id))) return false
    id=folder.parent
  }
  return true
}

export function destinations(context:Context) {
  const tree=hierarchy([...context.sync.writer.saved.values()].filter(e=>e.kind==='directory'))
  return tree.live.filter(({folder})=>eligible(context,folder.id)).map(({folder})=>({
    id:folder.id,path:tree.path(folder.id).map(f=>f.name).join(' › ')
  }))
}

// Recover a previous choice from the synchronized folder IDs, never from
// display names. A manually created folder called OneNote is unrelated.
export function previousRoot(context:Context,section:Section) {
  for(const entry of context.sync.writer.saved.values()) {
    if(entry.kind==='directory' && !entry.trashed && !entry.protection &&
      entry.id===folderId(entry.parent,section.path[0].id) && eligible(context,entry.parent)) {
      return entry.parent??'top'
    }
  }
  return 'new'
}

function destination(context:Context,section:Section,target:Target) {
  const {sync,shared}=context
  let parent=target.id
  const create:Folder[]=[]
  if(parent && target.name && !sync.writer.saved.has(parent)) {
    create.push({...newFolder(target.name),id:parent})
  } else if(!eligible(context,parent,target.created)) throw Error('blocked')

  for(const item of section.path) {
    const id=folderId(target.id,item.id)
    const folder=sync.writer.saved.get(id)
    if(!item.name.trim() || (folder && (folder.kind!=='directory'||folder.parent!==parent||
       folder.trashed||folder.protection||shared(id,target.created.has(id))))) throw Error('blocked')
    if(!folder) create.push({...newFolder(item.name,parent),id})
    parent=id
  }
  if(!parent) throw Error('blocked')
  return {folder:parent,create}
}

export async function inspect(source:Source,sections:Section[],context:Context,signal:AbortSignal,
  progress:(name:string)=>void):Promise<Plan> {
  const plan:Plan={rows:[],unreadable:[]}
  const seen=new Set<string>()
  for(const section of sections) {
    signal.throwIfAborted()
    progress(section.path.at(-1)!.name)
    let pages:PageRef[]
    try {pages=await source.pages(section,signal)}
    catch(e) {signal.throwIfAborted();plan.unreadable.push({section,reason:failure(e)});continue}
    for(const page of pages) {
      signal.throwIfAborted()
      const row:Row={section,page,id:''}
      try {
        row.id=recordId('page',page.guid||page.id)
        if(seen.has(row.id)) continue
        seen.add(row.id)
        row.result=existing(context,row.id,page)
        if(!row.result) {
          progress(page.title)
          const html=await source.content(page,signal)
          signal.throwIfAborted()
          row.preview=convert(page.title,html)
        }
      } catch(e) {signal.throwIfAborted();row.problem=failure(e)}
      plan.rows.push(row)
    }
  }
  return plan
}

// A page is the unit of resumption. Never insert an incomplete placeholder
// which would prevent a retry from fetching the missing original.
async function copy(source:Source,context:Context,row:Row,target:Target,signal:AbortSignal) {
  const {sync}=context,{writer}=sync
  const {page,preview,id,section}=row
  if(!preview || row.result) return
  const check=()=>{
    signal.throwIfAborted()
    if(writer.dirty || sync.revoked || sync.replica?.conflicts.size || sync.insertingFiles) throw Error('not-clean')
    row.result=existing(context,id,page)
    return destination(context,section,target)
  }
  check()
  if(row.result) return
  const {blocks,files}=preview
  for(const ref of files) {
    if(ref.run.file) continue
    try {ref.data??=await (ref.render?ref.render():source.resource(ref.url,signal,section))}
    catch(e) {
      signal.throwIfAborted()
      row.problem=(/expired|large-file/.test(String(e))?failure(e):t('Anhang fehlt'))+' · '+ref.name
      return
    }
  }
  // Missing originals and interrupted downloads leave no encrypted orphan
  // blocks. Reuse earlier downloads when retrying within this preview.
  check()
  if(row.result) return
  for(const ref of files) {
    if(ref.run.file) continue
    signal.throwIfAborted()
    const blob=ref.data!
    const file=await ingest(writer.store,new File([blob],ref.name,{type:blob.type||ref.mime}))
    const ext=ref.unnamed && imageExtension(file.mime)
    if(ext) file.name='Image.'+ext
    delete ref.data
    Object.assign(ref.run,{text:'\ufffc',file})
  }
  async function insert(entry:Folder|Note) {
    if(!await writer.receive(undefined,entry)) throw Error('not-clean')
    if(entry.kind==='directory') target.created.add(entry.id)
    writer.onCommit()
  }
  for(const folder of check().create) {
    if(row.result) return
    await insert(folder)
    check()
  }
  const {folder}=check()
  if(row.result) return
  const note={...newNote(folder),id,blocks,pinned:page.pinned===true}
  if(files.length) note.version=3
  const modified=page.modified||page.created
  if(modified && modified>0 && modified<=8.64e15) note.modified=modified
  await insert(note)
  row.result='imported'
}

export async function execute(source:Source,plan:Plan,context:Context,target:Target,signal:AbortSignal,progress:(name:string)=>void) {
  for(const row of plan.rows) {
    if(row.result || !row.preview) continue
    signal.throwIfAborted()
    progress(row.page.title)
    row.problem=undefined
    try {await copy(source,context,row,target,signal)}
    catch(e) {signal.throwIfAborted();row.problem=failure(e)}
  }
}
