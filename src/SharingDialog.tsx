import {Dialog} from './Dialog'
import {useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react'
import {Check,ChevronLeft,Clipboard,Copy,FileText,Folder,UserRoundPlus,UsersRound} from 'lucide-react'
import type {Editor} from '@tiptap/core'
import {t} from './language'
import {createEditor,receiveBlocks} from './editor'
import {FileDialog,Thumbnail,type SelectedFile} from './Attachments'
import {AttachmentTools} from './AttachmentTools'
import {saveFile,shareFile} from './files'
import {android,iosApp} from './platform'
import {pdf} from './export'
import {safeName} from './media'
import {titleOf,matches,hierarchy,attachments,type Note} from './model'
import type {Store} from './storage'
import type {Original} from './shareScope'
import {Sharing,type Share,type Role} from './sharing'
import type {Sync} from './sync'
import './sharing.css'

// Sharing is enabled in the preview clients. Local-only builds can opt out.
export const sharingEnabled=import.meta.env.VITE_SHARING!=='0'
const empty=()=>0
const noop=()=>()=>{}
export function useSharing(sync:Sync) {
  const connection=sync.revoked ? undefined : sync.connection
  const manager=useMemo(()=>sharingEnabled && connection?.access.proof ?
    new Sharing(sync.writer,connection,()=>sync.canBackup && sync.connection?.account===connection.account) : undefined,
    [sync,connection?.account,connection?.access.proof])
  useSyncExternalStore(manager?.subscribe??noop,manager?.snapshot??empty)
  useEffect(()=>manager?.start(),[manager])
  return manager
}

export function shareLabel(item:Original,manager?:Sharing) {
  const managed=manager?.outgoing.some(s=>s.root===item.id || s.scope?.records.includes(item.id))
  return item.kind==='document' ? managed?t('Geteilte Notiz verwalten'):t('Notiz teilen')
    : managed?t('Geteilten Ordner verwalten'):t('Ordner teilen')
}
const nameOf=(x:Original)=>x.kind==='document'?titleOf(x):x.name
const permission=(role:Role)=>role==='edit'?t('Bearbeiten'):t('Nur ansehen')
const person=(id:string)=>id.slice(0,8)
export function SharedMove({cancel,move}:{cancel:()=>void;move:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{ref.current!.showModal()},[])
  return <Dialog ref={ref} onCancel={cancel} aria-label={t('Verschieben')}>
    <p>{t('Nach dem Verschieben können weitere Personen auf diesen Inhalt zugreifen. Fortfahren?')}</p>
    <div><button onClick={cancel}>{t('Abbrechen')}</button>
      <button className="primary" onClick={move}>{t('Verschieben')}</button></div>
  </Dialog>
}
function failure(e:unknown) {
  if(/invalid-contact|share-missing/.test(String(e))) return t('Bitte prüfen Sie den Kontaktcode.')
  if(String(e).includes('not-clean')) return t('Es gibt noch unbestätigte Änderungen. Bitte zuerst den Abgleich abschließen.')
  if(String(e).includes('share-conflict')) return t('Überlappende Änderungen. Beide Fassungen bleiben erhalten.')
  if(String(e).includes('access-conflict')) return t('Die Freigabe wurde bereits geändert. Bitte prüfen Sie die Liste.')
  return t('Freigaben konnten nicht abgeglichen werden.')
}
function Permission({value,onChange,disabled}:{value:Role;onChange:(role:Role)=>void;disabled:boolean}) {
  return <select value={value} aria-label={t('Berechtigung')} disabled={disabled} onChange={e=>onChange(e.target.value as Role)}>
    <option value="view">{permission('view')}</option>
    <option value="edit">{permission('edit')}</option>
  </select>
}

function SharedNote({manager,grant,note,store}:{manager:Sharing;grant:Share;note:Note;store:Store}) {
  const host=useRef<HTMLDivElement>(null)
  const page=useRef<HTMLDivElement>(null)
  const editor=useRef<Editor|null>(null)
  const [attachment,setAttachment]=useState<SelectedFile>()
  const [file,setFile]=useState<SelectedFile>()
  const latest=useRef(note)
  latest.current=note
  useLayoutEffect(()=>{
    const instance=createEditor(host.current!,note,blocks=>{
      if(grant.role==='edit') manager.edit(grant.id,{...latest.current,blocks,modified:Date.now()})
    },{store,shared:grant.role,select:setAttachment,busy:()=>{},error:()=>{}})
    instance.setEditable(grant.role==='edit',false)
    editor.current=instance
    return ()=>{instance.destroy();editor.current=null}
  },[store,grant.id,grant.role,note.id,manager])
  useLayoutEffect(()=>{
    const instance=editor.current
    if(instance && !instance.view.composing) receiveBlocks(instance,note.blocks,page.current!)
  },[note.blocks])
  return <>
    <div className="page" ref={page}><div className="paper" ref={host}/>
      {attachment && !file && <AttachmentTools key={attachment.file.id} readonly selected={attachment} store={store} preview={setFile}/>}
    </div>
    {file && attachments(note).some(f=>f.id===file.file.id) &&
      <FileDialog readonly store={store} selected={file} close={()=>setFile(undefined)}/>}
  </>
}

function Received({manager,grant,store}:{manager:Sharing;grant:Share;store:Store}) {
  const [query,setQuery]=useState('')
  const [selected,select]=useState<string>()
  const scoped=useMemo(()=>({...store,readPart:(id:string,i:number)=>manager.readPart(grant.id,id,i),
    writePart:async()=>{throw Error('readonly')}}),[store,manager,grant.id])
  const entries=manager.entries(grant.id)
  const tree=hierarchy(entries.filter(item=>item.kind==='directory'))
  const notes=entries.filter(item=>item.kind==='document')
  const note=notes.find(n=>n.id===(grant.kind==='note'?grant.root:selected))
  if(note) return <>
    {grant.kind==='folder' && <button onClick={()=>select(undefined)}><ChevronLeft/>{t('Notizen')}</button>}
    <SharedNote key={note.id+grant.role} store={scoped} manager={manager} grant={grant} note={note}/>
  </>
  return <>
    <input type="search" aria-label={t('Suchen')} placeholder={t('Suchen')} value={query} onChange={e=>setQuery(e.target.value)}/>
    {tree.live.map(({folder,depth})=>{
      const list=notes.filter(n=>n.folder===folder.id && matches(n,query.trim().toLocaleLowerCase()))
      if(query && !list.length) return null
      return <section key={folder.id} style={{paddingInlineStart:depth*14}}>
        <h3>{folder.name}</h3>
        {list.map(n=><button key={n.id} onClick={()=>select(n.id)}>
          {attachments(n)[0]?<Thumbnail store={scoped} file={attachments(n)[0]}/>:<FileText/>}{titleOf(n)}
        </button>)}
      </section>
    })}
  </>
}

export function SharingDialog({manager,store,item,lookup,close,choose}:{
  manager?:Sharing;store:Store;item?:Original;lookup:(id:string)=>Original|undefined;close:()=>void;choose:(id:string)=>void
}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const [code,setCode]=useState('')
  const [role,setRole]=useState<Role>('view')
  const [inviting,setInviting]=useState(false)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [opened,setOpened]=useState<string>()
  const [copied,setCopied]=useState(false)
  const [confirm,setConfirm]=useState<{label:string;run:()=>Promise<void>}>()
  const direct=manager?.outgoing.filter(g=>g.root===item?.id)??[]
  const inherited=new Set(manager?.outgoing.filter(g=>item && g.root!==item.id && g.scope?.records.includes(item.id)).map(g=>g.root))
  const grant=manager?.incoming.find(g=>g.id===opened && g.status==='accepted')
  const title=item?shareLabel(item,manager):t('Mit mir geteilt')
  useLayoutEffect(()=>{dialog.current!.showModal()},[])
  useEffect(()=>{
    if(!manager) return
    let cancelled=false
    void manager.connect().catch(e=>{if(!cancelled && navigator.onLine)setError(failure(e))})
    return ()=>{cancelled=true}
  },[manager])
  async function run(fn:()=>Promise<unknown>) {
    setBusy(true);setError('');setConfirm(undefined)
    try {await fn()} catch(e) {if(!(e instanceof DOMException && e.name==='AbortError')) setError(failure(e))}
    finally {setBusy(false)}
  }
  async function copy(note:Note) {
    const file=new File([await pdf(store,note)],safeName(titleOf(note).slice(0,170))+'.pdf',{type:'application/pdf'})
    if(android || iosApp || navigator.canShare?.({files:[file]})) await shareFile(file)
    else await saveFile(file,file.name)
  }
  return <Dialog className={'shareDialog'+(grant?' reading':'')} aria-label={title} ref={dialog} onCancel={e=>busy?e.preventDefault():close()}>
    <header>
      {grant && <button aria-label={t('Zurück')} onClick={()=>setOpened(undefined)}><ChevronLeft/></button>}
      <strong>{grant?permission(grant.role):title}</strong>
      {grant && manager?.pending(grant.id) && <small>{t('Änderungen ausstehend')}</small>}
    </header>
    {(error || manager?.error) && <p role="alert">{error || failure(manager?.error)}</p>}
    {confirm?<section>
      <p>{t('Bereits gesicherte Kopien bleiben erhalten.')}</p>
      <button className="danger" onClick={()=>void run(confirm.run)}>{confirm.label}</button>
      <button onClick={()=>setConfirm(undefined)}>{t('Abbrechen')}</button>
    </section>:<>
      {item && <h3>{nameOf(item)}</h3>}
      {!manager && <p>{item?t('Zum Einladen von Personen verbinden Sie Dementia mit der Cloud.'):t('Wird abgeglichen …')}</p>}
      {manager && item && <>
        {!inviting?<button onClick={()=>setInviting(true)}><UserRoundPlus/>{t('Person einladen')}</button>:
          <form onSubmit={e=>{e.preventDefault();void run(async()=>{
            await manager.invite(item.id,code,role)
            setCode('');setRole('view');setInviting(false)
          })}}>
            <input autoFocus aria-label={t('Kontaktcode')} placeholder={t('Kontaktcode')} value={code}
              autoCorrect="off" autoCapitalize="none" spellCheck={false} onChange={e=>setCode(e.target.value)}/>
            <Permission value={role} onChange={setRole} disabled={busy}/>
            {item.kind==='directory' && <small>{t('Auch künftige Notizen und Unterordner werden geteilt.')}</small>}
            <button type="submit" disabled={busy || !code.trim()}><Check/>{t('Einladen')}</button>
          </form>}
        {!!direct.length && <h3>{t('Eigentümer')} · {t('Ich')} ({person(manager.person)})</h3>}
        {direct.map(g=>{
          const remove=g.status==='pending'?t('Einladung widerrufen'):t('Zugriff entziehen')
          return <section key={g.id}>
            <strong>{person(g.recipient)} {g.status==='pending' && ' · '+t('Eingeladen')}</strong>
            <Permission value={g.role} disabled={busy} onChange={role=>void run(()=>manager.manage('role',g.id,role))}/>
            <button className="danger" disabled={busy} onClick={()=>setConfirm({label:remove,run:()=>manager.manage('revoke',g.id)})}>{remove}</button>
          </section>
        })}
        {!!direct.length && <button className="danger" disabled={busy} onClick={()=>setConfirm({
          label:t('Nicht mehr teilen'),run:()=>manager.manage('stop',item.id)})}>{t('Nicht mehr teilen')}</button>}
        {[...inherited].map(id=>{
          const parent=lookup(id)
          return parent && <button key={id} onClick={()=>choose(id)}><Folder/>{t('Geteilt über')} · {nameOf(parent)}</button>
        })}
      </>}
      {item?.kind==='document' && <button disabled={busy} onClick={()=>void run(()=>copy(item))}><Copy/>{t('Kopie senden')} (PDF)</button>}
      {manager && !item && (grant ? <>
        <Received key={grant.id} grant={grant} manager={manager} store={store}/>
        <button className="danger" disabled={busy} onClick={()=>setConfirm({
          label:t('Freigabe verlassen'),run:()=>manager.manage('leave',grant.id)})}>{t('Freigabe verlassen')}</button>
      </>:<>
        <h3>{t('Mein Kontaktcode')}</h3>
        <small>{t('Geben Sie diesen Code der Person, die Sie einladen möchte.')}</small>
        <input readOnly aria-label={t('Mein Kontaktcode')} value={manager.code??''} onFocus={e=>e.target.select()}/>
        <button disabled={!manager.code} onClick={()=>void run(async()=>{
          await navigator.clipboard.writeText(manager.code!);setCopied(true)
        })}>{copied?<Check/>:<Clipboard/>}{t('Code kopieren')}</button>
        {manager.incoming.map(g=>{
          const root=manager.entries(g.id).find(x=>x.id===g.root)
          return <section key={g.id}>
            <small>{t('Eigentümer')} · {person(g.owner)} · {permission(g.role)}</small>
            {g.status==='pending'?<>
              <button disabled={busy} onClick={()=>void run(async()=>{await manager.manage('accept',g.id);setOpened(g.id)})}>
                <UsersRound/>{g.kind==='folder'?t('Ordner'):t('Notiz')} · {t('Annehmen')}</button>
              <button disabled={busy} onClick={()=>void run(()=>manager.manage('leave',g.id))}>{t('Ablehnen')}</button>
            </>:<button disabled={!root} onClick={()=>setOpened(g.id)}>
              {g.kind==='folder'?<Folder/>:<FileText/>}{root?nameOf(root):t('Wird abgeglichen …')}
            </button>}
          </section>
        })}
      </>)}
    </>}
  </Dialog>
}
