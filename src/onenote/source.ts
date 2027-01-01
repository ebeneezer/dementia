import {invoke} from '@tauri-apps/api/core'
import {v5 as stable} from 'uuid'
import {german,t} from '../language'

export type FolderRef={id:string;name:string}
export type PageRef={id:string;guid?:string;title:string;modified:number;created?:number;pinned?:boolean;html?:string}
export type Section={path:FolderRef[];file?:number;pages?:PageRef[];warnings?:number}
export type Book={sections:Section[];warnings:number;locked?:number}
export type Source=Book & {
  close?:()=>void
  fileErrors?:string[]
  batch?:boolean
  pages:(section:Section,signal:AbortSignal)=>Promise<PageRef[]>
  content:(page:PageRef,signal:AbortSignal)=>Promise<string>
  resource:(url:string,signal:AbortSignal,section:Section)=>Promise<Blob>
}

// Keep the same ID through rename, edits, sync, trash, purge and restore.
// Native exports and OneNote client links often expose the same page GUID.
export function recordId(kind:'page'|'folder',id:string) {
  const guid=/^\{?([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\}?$/i.exec(id)?.[1]
  if(!id || guid==='00000000-0000-0000-0000-000000000000') throw Error('missing-id')
  return stable('onenote/'+kind+'/'+(guid?.toLowerCase()??id),'8c87e60a-f4be-48ae-be5e-2b2766fa5ae6')
}

export async function fileSource(names:string[],signal:AbortSignal,progress:(name:string)=>void,
  read:(file:number)=>Promise<Book>,resource:(file:number,index:number)=>Promise<ArrayBuffer>,close?:()=>void):Promise<Source> {
  const sections:Section[]=[],fileErrors:string[]=[]
  let warnings=0
  // Ctrl+A in an unpacked export may also select OneNote's table of contents.
  const entries=names.map((name,file)=>({name,file})).filter(f=>!/[.]onetoc2$/i.test(f.name))
  for(const [i,{name,file}] of entries.entries()) {
    signal.throwIfAborted()
    progress(entries.length>1?(i+1)+'/'+entries.length+' · '+name:name)
    try {
      if(!/[.]one(pkg)?$/i.test(name)) throw Error('invalid-file')
      const book=await read(file)
      signal.throwIfAborted()
      if(!book.sections.length) throw Error('invalid-file')
      for(const section of book.sections) sections.push({...section,file})
      warnings+=book.warnings
    } catch(e) {
      signal.throwIfAborted()
      if(entries.length===1) throw e
      fileErrors.push(name+' · '+failure(e))
    }
  }
  if(!entries.length) throw Error('invalid-file')
  return {sections,warnings,fileErrors,batch:entries.length>1,close,
    pages:async section=>section.pages!,content:async page=>page.html!,
    async resource(url,signal,section) {
      signal.throwIfAborted()
      if(section.file===undefined || !/^local:\d+$/.test(url)) throw Error('missing')
      const data=await resource(section.file,Number(url.slice(6)))
      return new Blob([data])
    }}
}

export async function local(session:string,signal:AbortSignal,progress:(name:string)=>void):Promise<Source|undefined> {
  const names=await invoke<string[]>('onenote_open',{session})
  if(names.length) return fileSource(names,signal,progress,
    file=>invoke<Book>('onenote_read',{session,file}),
    (file,index)=>invoke<ArrayBuffer>('onenote_resource',{session,file,index}))
}

const root='https://graph.microsoft.com/v1.0/me/onenote/'
type Parent={id:string;displayName:string}
type Entity=Parent & {parentNotebook:Parent;parentSectionGroup?:Parent}
type PageInfo={id:string;title:string;lastModifiedDateTime:string;links?:{oneNoteClientUrl?:{href:string}}}
type Collection<T>={value:T[];'@odata.nextLink'?:string}

function pause(ms:number,signal:AbortSignal) {
  return new Promise<void>((resolve,reject)=>{
    const cancel=()=>{clearTimeout(timer);reject(signal.reason)}
    const timer=setTimeout(()=>{signal.removeEventListener('abort',cancel);resolve()},ms)
    signal.addEventListener('abort',cancel,{once:true})
  })
}

// Rebuild even legacy OneNote resource links on Graph. Never follow a URL
// embedded by the author with an Authorization header.
function resourceUrl(raw:string) {
  const url=new URL(raw)
  if(!['https://graph.microsoft.com','https://www.onenote.com'].includes(url.origin)) throw Error('missing')
  const id=/\/resources\/([^/]+)\/(?:\$|%24)value$/i.exec(url.pathname)?.[1]
  if(!id || /[/\\?#]/.test(decodeURIComponent(id))) throw Error('missing')
  return root+'resources/'+id+'/$value'
}

async function body(response:Response,limit:number) {
  if(!response.body) throw Error('missing')
  const reader=response.body.getReader()
  const chunks:Uint8Array<ArrayBuffer>[]=[]
  let size=0
  while(true) {
    const {value,done}=await reader.read()
    if(done) break
    size+=value.byteLength
    if(size>limit) {await reader.cancel();throw Error('large-file')}
    chunks.push(value)
  }
  return new Blob(chunks,{type:response.headers.get('Content-Type')??''})
}

export async function microsoft(clientId:string,signal:AbortSignal):Promise<Source> {
  const token=await invoke<string>('onenote_login',{clientId,german})
  if(!token) throw Error('denied')
  async function get(url:string,signal:AbortSignal) {
    if(!new URL(url).href.startsWith(root)) throw Error('invalid-graph-url')
    for(let i=0;;i++) {
      signal.throwIfAborted()
      const response=await fetch(url,{headers:{Authorization:'Bearer '+token},
        credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal})
      if(response.status===200) return response
      await response.body?.cancel()
      if(response.status===401) throw Error('expired')
      if(response.status===403) throw Error('denied')
      if(![429,503].includes(response.status) || i>=2) throw Error('graph')
      const delay=Number(response.headers.get('Retry-After')??2**i)
      if(!Number.isFinite(delay) || delay>60) throw Error('throttled')
      await pause(Math.max(delay,1)*1000,signal)
    }
  }
  async function list<T>(path:string,signal:AbortSignal) {
    const result:T[]=[],seen=new Set<string>()
    let next:string|undefined=root+path
    while(next) {
      if(seen.has(next) || new URL(next).pathname!==new URL(root+path).pathname) throw Error('invalid-page')
      seen.add(next)
      const page:Collection<T>=await (await get(next,signal)).json()
      if(!Array.isArray(page.value)) throw Error('invalid-page')
      result.push(...page.value)
      next=page['@odata.nextLink']
    }
    return result
  }
  // Both collections include their parents, including nested groups.
  const [sections,groups]=await Promise.all([list<Entity>('sections',signal),list<Entity>('sectionGroups',signal)])
  const byId=new Map(groups.map(g=>[g.id,g]))
  const folder=(e:Parent):FolderRef=>{
    if(!e?.id || !e.displayName?.trim()) throw Error('invalid-folder')
    return {id:e.id,name:e.displayName}
  }
  let warnings=0
  const paths:Section[]=[]
  for(const section of sections) {
    try {
      const path=[folder(section)],seen=new Set<string>()
      let group=section.parentSectionGroup
      while(group?.id) {
        const parent=byId.get(group.id)
        if(!parent || seen.has(group.id)) throw Error('invalid-folder')
        seen.add(group.id)
        path.unshift(folder(parent))
        group=parent.parentSectionGroup
      }
      path.unshift(folder(section.parentNotebook))
      paths.push({path})
    } catch {warnings++}
  }
  return {sections:paths,warnings,
    async pages(section,signal) {
      const id=encodeURIComponent(section.path.at(-1)!.id)
      const pages=await list<PageInfo>('sections/'+id+'/pages',signal)
      return pages.map(p=>{
        const link=p.links?.oneNoteClientUrl?.href
        const guid=link && /[?&#]page-id=(?:%7B|\{)?([0-9a-f-]{36})(?:%7D|\})?(?:&|$)/i.exec(link)?.[1]
        return {id:p.id,title:p.title||'',modified:Date.parse(p.lastModifiedDateTime),guid}
      })
    },
    async content(page,signal) {
      const url=root+'pages/'+encodeURIComponent(page.id)+'/content?includeInkML=true'
      const response=await get(url,signal)
      return (await body(response,16_000_000)).text()
    },
    async resource(url,signal) {return body(await get(resourceUrl(url),signal),128_000_000)}
  }
}

export function failure(e:unknown) {
  const message=String(e)
  if(message.includes('apple-folder')) return t('Bitte den Ordner „group.com.apple.notes“ auswählen.')
  if(message.includes('apple-access')) return t('Kein Lesezugriff auf Apple Notizen.')
  if(message.includes('apple-database')) return t('Datenbank von Apple Notizen nicht lesbar.')
  if(message.includes('apple-note')) return t('Notiz nicht lesbar.')
  if(message.includes('large-package')) return t('Paket über 256 MB. Bitte einzelne Abschnitte öffnen.')
  if(message.includes('large-file')) return t('Datei zu groß.')
  if(message.includes('invalid-file')) return t('OneNote-Datei nicht lesbar.')
  if(message.includes('expired')) return t('Bitte erneut bei Microsoft anmelden.')
  if(message.includes('denied')) return t('Microsoft hat den Lesezugriff nicht erteilt.')
  if(message.includes('throttled')) return t('Microsoft begrenzt die Anfragen. Bitte später erneut versuchen.')
  if(message.includes('not-clean')) return t('Bitte zuerst die lokalen Änderungen sichern und Konflikte lösen.')
  if(message.includes('blocked')) return t('Zielordner verschoben, geteilt, gesperrt oder gelöscht.')
  if(message.includes('storage') || message.includes('write')) return t('Änderungen nicht gesichert. Prüfen Sie den freien Speicherplatz.')
  return t('Quelle nicht lesbar. Bitte erneut versuchen.')
}
