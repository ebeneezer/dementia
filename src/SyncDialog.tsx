import { useLayoutEffect, useRef, useState } from 'react'
import { Cloud, KeyRound, Smartphone, Trash2 } from 'lucide-react'
import { recovery } from './access'
import { explanation, type Sync } from './sync'
import { plain, titleOf, type Entry } from './model'

function describe(e:Entry) {
  if (e.kind === 'deleted') return 'Endgültig gelöscht'
  return (e.trashed ? 'Im Papierkorb · ' : '') + (e.kind === 'directory' ? e.name : titleOf(e))
}

function preview(e:Entry) {
  if (e.kind !== 'document') return describe(e)
  return e.blocks.map(block => block.kind === 'table'
    ? block.rows.map(row => row.map(cell => cell.map(plain).join(' ')).join(' · ')).join('\n')
    : (block.list === 'task' ? block.checked ? '☑ ' : '☐ ' : '') + plain(block)).join('\n')
}

function Code({value,label}:{value:string; label:string}) {
  return <label>{label}<input className="transfer" readOnly value={value}
    onFocus={e => e.currentTarget.select()} onClick={e => e.currentTarget.select()}/></label>
}

export function SyncDialog({sync,close}:{sync:Sync; close:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null)
  const current = sync.connection
  const [mode,setMode] = useState<'home'|'join'|'pair'|'create'|'logout'|'remove'|'renew'>('home')
  const [device,setDevice] = useState({id:'',name:''})
  const [invitation,setInvitation] = useState('')
  const [code,setCode] = useState('')
  const [problem,setProblem] = useState('')
  const [busy,setBusy] = useState(false)
  const access = current?.access
  const managed = !!access?.proof
  useLayoutEffect(() => {ref.current!.showModal()},[])
  const conflicts = [...sync.replica?.conflicts.values() ?? []]
  async function run(task:()=>Promise<void>) {
    if (busy) return
    setBusy(true)
    setProblem('')
    try { await task() }
    catch (error) { setProblem(explanation(error)) }
    finally { setBusy(false) }
  }
  function home() {
    setMode('home')
    setProblem('')
    setInvitation('')
    setCode('')
  }
  const cancel = <button type="button" onClick={home}>Abbrechen</button>
  const finish = <button type="button" className="primary" onClick={close}>Fertig</button>
  return <dialog className="syncDialog" aria-label="Abgleich" ref={ref}
    onCancel={e => { if (busy) e.preventDefault(); else close() }}>
    <h2><Cloud/> Abgleich</h2>
    <fieldset disabled={busy}>
      {mode === 'home' && (!current ? <>
        <p>Ihre Notizen liegen auf diesem Gerät. Sie können den Bestand verschlüsselt mit Ihren anderen Geräten abgleichen.</p>
        {sync.problem && <p role="alert">{sync.problem}</p>}
        <button className="wide primary" disabled={sync.enrolling} onClick={() => void run(()=>sync.automatic())}>
          {sync.enrolling ? sync.status : 'Dementia Cloud verbinden'}</button>
        <button className="wide" disabled={sync.enrolling} onClick={() => setMode('pair')}>Mit Code verbinden</button>
        <details><summary>Eigener S3-Speicher</summary>
          <button className="wide" disabled={sync.enrolling} onClick={() => setMode('join')}>Gerät verbinden oder wiederherstellen</button>
          <button className="wide" disabled={sync.enrolling} onClick={() => {setMode('create');setCode(recovery())}}>Neuen Speicher einrichten</button>
        </details>
        <div><button onClick={close}>Schließen</button></div>
      </> : <>
        <strong role="status">{sync.status}</strong>
        {managed ? <>
          <p>Dementia Cloud · Oldfire, Deutschland<br/>Kein festes Speicherlimit</p>
          {sync.usage && <p>{new Intl.NumberFormat('de-DE',{maximumFractionDigits:3}).format(sync.usage.bytes/1000000)} MB belegt · {sync.usage.objects} Objekte</p>}
          <p>Nach einem Monat ohne Lesen oder Ändern ist die Löschung des gesamten Cloud-Bestands vorgesehen. Die lokale Kopie bleibt erhalten.</p>
          {sync.devices && <p>Bewahren Sie den Wiederherstellungscode separat auf. Ohne ihn geht bei Geräteverlust der Zugriff verloren.</p>}
        </> : <p>{access!.bucket} · {new URL(access!.endpoint).hostname}</p>}
        {sync.problem && <p role="alert">{sync.problem}</p>}
        {!!sync.replica?.blocked.size && <p>Einträge fehlen oder warten auf zugehörige Ordner. Lokale Daten bleiben erhalten.</p>}
        {conflicts.map(c => <article key={c.local.id}>
          <b>Beide Fassungen sind erhalten.</b>
          <p>Hier · {describe(c.local)}<br/>Im Speicher · {describe(c.remote)}</p>
          <details><summary>Beide Fassungen prüfen</summary>
            <h3>Auf diesem Gerät</h3><pre>{preview(c.local)}</pre>
            <h3>Im Speicher</h3><pre>{preview(c.remote)}</pre>
          </details>
          {c.local.kind === 'document' && c.remote.kind === 'document' &&
            <button className="wide primary" onClick={() => void run(() => sync.resolve(c,'both'))}>Beide als eigene Notizen behalten</button>}
          <p>Wenn Sie eine Fassung wählen, ersetzt sie die andere auf allen Geräten.</p>
          <div>
            <button onClick={() => void run(() => sync.resolve(c,'local'))}>Lokale behalten</button>
            <button onClick={() => void run(() => sync.resolve(c,'remote'))}>Entfernte behalten</button>
          </div>
        </article>)}
        {sync.devices && <>
          <h3>Freigegebene Geräte</h3>
          {sync.devices.map(d => <div className="device" key={d.id}>
            <Smartphone/>{d.name}<button className="danger" aria-label={'Freigabe entziehen für '+d.name}
              onClick={() => {setDevice(d);setMode('remove')}}><Trash2/></button>
          </div>)}
          <form onSubmit={event => {
            event.preventDefault()
            const form = event.currentTarget
            const name = String(new FormData(form).get('name'))
            void run(async () => {setInvitation(await sync.manage({add:name})); form.reset()})
          }}>
            <label>Gerätename<input name="name" required maxLength={80} placeholder="z. B. MacBook" autoComplete="off"/></label>
            <button className="wide">Gerät freigeben</button>
          </form>
          {invitation && <>
            <Code label="Gerätecode" value={invitation}/>
            <p>Vertraulich übertragen. Wer den Code{managed ? '' : ' und S3-Zugang'} hat, kann Ihre Notizen öffnen.</p>
          </>}
          <details><summary><KeyRound/> Wiederherstellung</summary>
            <Code value={current.code} label="Wiederherstellungscode"/>
            <p>Dieser Code gibt auch die Geräteverwaltung frei. Separat sicher aufbewahren.</p>
            <button className="wide danger" onClick={() => {setMode('renew');setCode(recovery())}}>Alle Freigaben zurücksetzen …</button>
          </details>
        </>}
        <button className="wide" onClick={() => void run(() => sync.flush())}>Jetzt abgleichen</button>
        <button className="wide" onClick={() => setMode(managed?'pair':'join')}>{managed?'Mit Code verbinden':'Zugang erneuern'}</button>
        <div>{sync.writer.store.logout && <button className="danger" onClick={() => setMode('logout')}>Abmelden …</button>}{finish}</div>
      </>)}
      {mode==='pair' && <form onSubmit={event=>{
        event.preventDefault()
        void run(async()=>{await sync.pair(code.trim());home()})
      }}>
        <p>Den Code auf dem Hauptgerät unter „Gerät freigeben“ oder „Wiederherstellung“ abrufen.</p>
        {!current && !sync.pristine && <p>Alle lokalen Notizen und Ordner einschließlich Papierkorb werden abgeglichen.</p>}
        <label>Geräte- oder Wiederherstellungscode<input autoFocus required value={code}
          type="password" autoComplete="new-password" placeholder="D1.…" onChange={event=>setCode(event.target.value)}/></label>
        <div>{cancel}<button className="primary">Verbinden</button></div>
      </form>}
      {(mode === 'join' || mode === 'create') && <form autoComplete="off" onSubmit={event => {
        event.preventDefault()
        const fields = new FormData(event.currentTarget)
        const get = (name:string) => String(fields.get(name) ?? '').trim()
        void run(async () => {
          await sync.connect({
            endpoint:get('endpoint'),bucket:get('bucket'),region:get('region'),
            accessKeyId:get('accessKeyId'),secretAccessKey:get('secretAccessKey'),
            sessionToken:get('sessionToken') || undefined,
          },mode === 'create' ? code : get('code') || current?.code || '',mode === 'create')
          home()
        })
      }}>
        <p>{mode === 'create' ? 'Verwenden Sie einen leeren, privaten S3-Bucket.' : 'Verwenden Sie den S3-Zugang für dieses Gerät.'} Alle lokalen Notizen und Ordner einschließlich Papierkorb werden abgeglichen.</p>
        <label>S3-Adresse<input required name="endpoint" type="url" defaultValue={access?.endpoint} placeholder="https://…"/></label>
        <label>Bucket<input required name="bucket" defaultValue={access?.bucket} autoCapitalize="none"/></label>
        <label>Region<input required name="region" defaultValue={access?.region ?? 'us-east-1'} autoCapitalize="none"/></label>
        <label>Zugangskennung<input required name="accessKeyId" autoCapitalize="none" spellCheck={false}/></label>
        <label>Geheimer Zugangsschlüssel<input required type="password" autoComplete="new-password" name="secretAccessKey"/></label>
        <label>Sitzungstoken (optional)<input type="password" name="sessionToken" autoComplete="new-password"/></label>
        {mode === 'create' ? <>
          <Code label="Wiederherstellungscode" value={code}/>
          <p>Vertraulich und getrennt vom S3-Zugang aufbewahren. Ohne diesen Code ist die Wiederherstellung nach Geräteverlust unmöglich.</p>
          <label className="check"><input type="checkbox" required/>Code sicher verwahrt</label>
        </> : <label>Geräte- oder Wiederherstellungscode
          <input required={!current} type="password" name="code" autoComplete="new-password" placeholder={current ? 'Leer lassen, um den Code zu behalten' : 'D1.…'}/>
        </label>}
        <div>{cancel}<button className="primary">{mode === 'create' ? 'Einrichten' : 'Verbinden'}</button></div>
      </form>}
      {mode === 'renew' && <form onSubmit={event => {
        event.preventDefault()
        void run(async () => {await sync.renew(code); home()})
      }}>
        <p>{!managed && 'Bei Verlust des Hauptgeräts auch dessen S3-Zugang sperren. '}Der bisherige Wiederherstellungscode und alle Gerätecodes verlieren ihre Gültigkeit. Anschließend die übrigen Geräte neu freigeben.</p>
        <Code label="Neuer Wiederherstellungscode" value={code}/>
        <label className="check"><input type="checkbox" required/>Neuen Code sicher verwahrt</label>
        <div>{cancel}<button className="danger">Zurücksetzen</button></div>
      </form>}
      {mode === 'logout' && <>
        <p>Alle abgeglichenen Notizen, Schlüssel und Zugangsdaten aus diesem Browserprofil entfernen? Für die Rückkehr benötigen Sie einen gültigen Code{!managed && ' und S3-Zugang'}.</p>
        <div>{cancel}<button className="danger" onClick={() => void run(() => sync.logout())}>Abmelden</button></div>
      </>}
      {mode === 'remove' && <>
        <p>„{device.name}“ von künftigen Änderungen ausschließen? Bisherige lokale Kopien bleiben lesbar.{!managed && ' Sperren Sie auch den zugehörigen S3-Zugang.'}</p>
        <div>{cancel}<button className="danger" onClick={() => void run(async () => {
          await sync.manage({remove:device.id}); home()
        })}>Freigabe entziehen</button></div>
      </>}
    </fieldset>
    {problem && <p role="alert">{problem}</p>}
  </dialog>
}
