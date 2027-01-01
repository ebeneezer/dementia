import {invoke} from '@tauri-apps/api/core'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Dialog} from '../Dialog'
import {t} from '../language'
import {formats,obsidian,rootName,type Provider} from '../importer/source'
import {plain} from '../model'
import {macApp,windowsApp} from '../platform'
import {failure,local,microsoft,type Section,type Source} from './source'
import {destinations,previousRoot,execute,inspect,type Context,type Plan,type Row} from './import'
import './import.css'

const configured=import.meta.env.VITE_ONENOTE_CLIENT_ID?.trim()
const desktop=macApp || windowsApp
const path=(s:Section)=>s.path.map(f=>f.name).join(' › ')
const label=(row:Row)=>row.result==='imported'?t('Übernommen'):row.result==='changed'?t('Andere Fassung behalten'):
  row.result==='removed'?t('Gelöscht · übersprungen'):row.result==='existing'?t('Bereits vorhanden'):row.problem

function Preview({plan,done}:{plan:Plan;done:boolean}) {
  const count=plan.rows.length,imported=plan.rows.filter(r=>r.result==='imported').length
  const skipped=plan.rows.filter(r=>r.result && r.result!=='imported').length
  const errors=plan.rows.filter(r=>r.problem).length
  return <>
    <p role="status">{count===1?t('1 Notiz'):count+t(' Notizen')}
      {done && ' · '+t('Übernommen')+' '+imported}
      {!!skipped && ' · '+t('Übersprungen')+' '+skipped}
      {!!errors && ' · '+t('Fehlgeschlagen')+' '+errors}</p>
    <section className="importRows">
      {plan.unreadable.map(({section,reason},i)=><p role="alert" key={i}>{path(section)} · {reason}</p>)}
      {plan.rows.map((row,i)=>{
        const {page,preview,section}=row
        const title=page.title||t('Ohne Titel')
        const tables=preview?.blocks.filter(b=>b.kind==='table').length
        const sample=preview?.blocks.slice(1).flatMap(b=>b.kind==='paragraph'?[plain(b)]:b.rows.flat(2).map(plain))
          .filter(Boolean).join(' · ').slice(0,240)
        return <article key={i}>
          {section!==plan.rows[i-1]?.section && <h3>{path(section)}</h3>}
          <strong>{title}</strong>
          {label(row) && <span className={row.problem?'gap':''}>{label(row)}</span>}
          {!done && sample && <small>{sample}</small>}
          {!done && !!tables && <small>{t('Tabellen')} · {tables}</small>}
          {!done && !!preview?.files.length && <small>{t('Anhänge')} · {preview.files.map(f=>f.name).join(', ')}</small>}
          {preview?.warnings.map(w=><small className="gap" key={w}>{w}</small>)}
        </article>
      })}
    </section>
  </>
}

export default function ImportDialog({context,close}:{context:Context;close:(folder?:string)=>void}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const picker=useRef<HTMLInputElement>(null)
  const folderPicker=useRef<HTMLInputElement>(null)
  const [provider,setProvider]=useState<Provider>('onenote')
  const one=provider==='onenote'
  const apple=provider==='apple'
  const plugin=provider!=='onenote' && provider!=='apple'
  const directories=provider==='markdown'||provider==='html'||provider==='logseq'
  const groupName=one?t('Abschnitte'):t('Ordner')
  const locked=(count:number)=>t('Gesperrte Notizen übersprungen')+' · '+count
  const [session]=useState(()=>crypto.randomUUID())
  const active=useRef<AbortController|null>(null)
  const oneSession=useRef(false)
  const [client,setClient]=useState(configured??'')
  const [created]=useState(()=>new Set<string>())
  const [cancelled,setCancelled]=useState(false)
  const [target,setTarget]=useState('new')
  const [newId,setNewId]=useState<string>(()=>crypto.randomUUID())
  const [name,setName]=useState('OneNote')
  const [source,setSource]=useState<Source>()
  const [selection,select]=useState<Section[]>([])
  const [plan,setPlan]=useState<Plan>()
  const [done,setDone]=useState(false)
  const [busy,setBusy]=useState(false)
  const [status,setStatus]=useState('')
  const [problem,setProblem]=useState('')
  useLayoutEffect(()=>{dialog.current!.showModal()},[])
  useEffect(()=>()=>{active.current?.abort();if(oneSession.current) void invoke('onenote_close',{session}).catch(()=>{})},[session])
  useEffect(()=>()=>source?.close?.(),[source])

  function finish() {
    const first=plan?.rows.find(r=>r.result==='imported')
    const note=first && context.sync.writer.saved.get(first.id)
    close(note?.kind==='document'?note.folder:undefined)
  }
  function cancel() {
    if(!active.current) {finish();return}
    active.current.abort()
    if(one && desktop && !source) void invoke('onenote_close',{session}).catch(()=>{})
  }
  async function run(work:(s:AbortSignal)=>Promise<void>) {
    if(active.current) return
    const task=new AbortController()
    active.current=task
    setBusy(true);setStatus('');setProblem('')
    try {await work(task.signal)}
    catch(e) {if(!task.signal.aborted) setProblem(failure(e))}
    finally {active.current=null;setBusy(false)}
  }
  async function preview(book:Source,sections:Section[],signal:AbortSignal) {
    const next=await inspect(book,sections,context,signal,setStatus)
    signal.throwIfAborted()
    if(!plan) {
      const roots=new Set(sections.map(s=>previousRoot(context,s)).filter(id=>id!=='new'))
      setTarget(roots.size===1?[...roots][0]:'new')
      setNewId(crypto.randomUUID())
      const names=new Set(destinations(context).map(x=>x.path))
      const base=rootName(provider)
      let value=base
      for(let n=2;names.has(value);n++) value=base+' '+n
      setName(value)
    }
    setPlan(next);setDone(false)
  }
  function open(online:boolean,files?:File[]) {
    if(!files && (plugin || one && !desktop)) {picker.current?.click();return}
    void run(async signal=>{
      let book:Source|undefined
      oneSession.current=desktop && one
      if(provider==='apple') book=await (await import('../apple-notes/source')).appleNotes(session,signal)
      else if(provider!=='onenote') book=await obsidian(provider,files!,signal)
      else if(files && !import.meta.env.VITE_DESKTOP_READER) book=await (await import('./portable')).portable(files,signal,setStatus)
      else book=online?await microsoft(client.trim(),signal):await local(session,signal,setStatus)
      if(!book) return
      if(signal.aborted) {book.close?.();return}
      if(!book.sections.length) {
        book.close?.()
        if(book.locked) {setProblem(locked(book.locked));return}
        if(book.fileErrors?.length) {setProblem(book.fileErrors.join(' · '));return}
        throw Error('empty')
      }
      setSource(book)
      const selected=book.sections.length===1 || book.batch
      select(selected?book.sections:[])
      if(selected) await preview(book,book.sections,signal)
    })
  }
  function picked(input:HTMLInputElement) {
    const files=Array.from(input.files??[])
    input.value=''
    if(files.length) open(false,files)
  }
  function submit() {
    const root=target==='new'?{id:newId,name:name.trim(),created}:{id:target==='top'?null:target,created}
    void run(async signal=>{
      try {await execute(source!,plan!,context,root,signal,setStatus)}
      finally {setCancelled(signal.aborted);setDone(true)}
    })
  }
  const pending=plan?.rows.some(row=>row.preview && !row.result)
  const incomplete=plan && (plan.unreadable.length>0 || plan.rows.some(row=>!row.preview && row.problem))
  const folders=plan && !busy?destinations(context):[]
  const invalid=target==='new'?!name.trim() || (!done && folders.some(f=>f.id!==newId && f.path===name.trim())):
    target!=='top' && !folders.some(f=>f.id===target)
  const heading=done?t('Importergebnis'):plan?t('Vorschau'):t('Notizen importieren')
  return <Dialog ref={dialog} className="oneNote" aria-label={heading} onCancel={e=>{e.preventDefault();cancel()}}>
    <h2>{heading}</h2>
    {busy?<p role="status">{t('Bitte warten …')} {status}</p>:<>
      {!source?<section className="importSource">
        <label>{t('Quelle')}
          <select value={provider} onChange={event=>{setProvider(event.target.value as Provider);setProblem('')}}>
            <option value="onenote">Microsoft OneNote</option>
            <optgroup label="Obsidian Importer">
              {macApp && <option value="apple">{t('Apple Notizen')}</option>}
              {Object.entries(formats).map(([id,[label]])=><option key={id} value={id}>{label}</option>)}
            </optgroup>
          </select>
        </label>
        {apple?<button onClick={()=>open(false)}>{t('Apple Notizen öffnen …')}</button>:<>
          {provider!=='logseq' && <button onClick={()=>open(false)}>{t('Dateien öffnen …')}
            <small>{plugin?formats[provider][1]:'.one · .onepkg'}</small>
          </button>}
          {(plugin || !desktop) && <input hidden ref={picker} type="file" multiple={provider!=='csv'}
            onChange={e=>picked(e.currentTarget)}/>}
          {directories && <>
            <button onClick={()=>folderPicker.current?.click()}>{t('Ordner öffnen …')}</button>
            <input hidden ref={folderPicker} type="file" multiple {...{webkitdirectory:''}}
              onChange={e=>picked(e.currentTarget)}/>
          </>}
        </>}
        {one && desktop && !configured && <label>{t('Microsoft-Anwendungs-ID')}<input value={client} autoComplete="off" spellCheck={false}
          onChange={e=>setClient(e.target.value)}/></label>}
        {one && desktop && <button className="primary" disabled={!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(client.trim())}
          onClick={()=>open(true)}>{t('Bei Microsoft anmelden')}</button>}
      </section>:<>
        {!!source.locked && <p role="status">{locked(source.locked)}</p>}
        {!!(source.warnings>(source.locked??0) || selection.some(s=>s.warnings)) && <p role="alert">{t('Die Quelldatei enthält Lesefehler.')}</p>}
        {!!source.fileErrors?.length && <div role="alert" className="importErrors">
          {source.fileErrors.map((message,i)=><p key={i}>{message}</p>)}
        </div>}
        {plan && selection.length>1 && <h3>{groupName} · {selection.length}</h3>}
        {plan?<>{!done && <section className="importTarget">
            <label>{t('Zielordner')}
              <select value={target} onChange={e=>setTarget(e.target.value)}>
                <option value="new">{t('Neuer Hauptordner')}</option>
                <option value="top">{t('Oberste Ebene')}</option>
                {folders.map(f=><option key={f.id} value={f.id}>{f.path}</option>)}
              </select>
            </label>
            {target==='new' && <input aria-label={t('Ordnername')} value={name} onChange={e=>setName(e.target.value)}/>}
            {invalid && name.trim() && <small className="gap">{target==='new'?t('Ordnername bereits vergeben.'):t('Zielordner verschoben, geteilt, gesperrt oder gelöscht.')}</small>}
          </section>}
          {done && cancelled && <p>{t('Import abgebrochen')}</p>}
          <Preview plan={plan} done={done}/></>:<>
          <h3>{groupName}</h3>
          <section className="importRows">
            {source.sections.length>1 && <label><input type="checkbox" checked={selection.length===source.sections.length}
              onChange={e=>select(e.target.checked?source.sections:[])}/>{t('Alle auswählen')}</label>}
            {source.sections.map((s,i)=><label key={i}><input type="checkbox" checked={selection.includes(s)}
              onChange={e=>select(e.target.checked?[...selection,s]:selection.filter(x=>x!==s))}/>{path(s)}</label>)}
          </section>
        </>}
      </>}
      {problem && <p role="alert">{problem}</p>}
    </>}
    <div>
      {!busy && source && <button onClick={()=>{
        if(plan) {setPlan(undefined);setDone(false)}
        else {setSource(undefined);select([]);if(one && desktop) void invoke('onenote_close',{session})}
        setProblem('')
      }}>{t('Zurück')}</button>}
      <button onClick={cancel}>{!busy && (done || plan && !pending)?t('Fertig'):t('Abbrechen')}</button>
      {!busy && source && <>
        {(!plan || incomplete) && <button className="primary" disabled={!selection.length}
          onClick={()=>void run(signal=>preview(source,selection,signal))}>{plan?t('Erneut versuchen'):t('Vorschau')}</button>}
        {pending && <button className="primary" disabled={invalid} onClick={submit}>
          {done?incomplete || cancelled?t('Fortsetzen'):t('Erneut versuchen'):t('Importieren')}</button>}
      </>}
    </div>
  </Dialog>
}
