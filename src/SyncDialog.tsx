import { useLayoutEffect, useRef, useState } from 'react'
import { Cloud, KeyRound, Plus, ScanLine, Smartphone, Trash2 } from 'lucide-react'
import { pairingQR, recovery } from './access'
import { Approval, DisplayQR, Scanner } from './Pairing'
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

export function SyncDialog({sync,close}:{sync:Sync;close:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null)
  const current = sync.connection
  const [mode,setMode] = useState<'home'|'join'|'pair'|'create'|'logout'|'remove'|'renew'|'rebuild'|
    'scan'|'wait'|'request'|'connecting'|'approve'|'transfer'|'sent'|'linked'|'manual'|'activate'>('home')
  const [device,setDevice] = useState({id:'',name:''})
  const [invitation,setInvitation] = useState('')
  const [code,setCode] = useState('')
  const [request,setRequest]=useState('')
  const [problem,setProblem] = useState('')
  const [busy,setBusy] = useState(false)
  // The QR poll can retain a callback from the render that started the
  // scanner. Its busy state is stale by the time the grant arrives.
  const running=useRef(false)
  const access = current?.access
  const managed = !!access?.proof
  useLayoutEffect(() => {ref.current!.showModal()},[])
  useLayoutEffect(() => {ref.current!.scrollTop=0},[mode])
  const conflicts = [...sync.replica?.conflicts.values() ?? []]
  async function run(task:()=>Promise<void>) {
    if (running.current) return
    running.current=true
    setBusy(true)
    setProblem('')
    try { await task() }
    catch (error) { setProblem(explanation(error)) }
    finally { running.current=false;setBusy(false) }
  }
  function home() {
    setMode('home')
    setProblem('')
    setInvitation('')
    setCode('')
    setRequest('')
  }
  async function join(input:string,consent=false) {
    setCode(input)
    if(await sync.pair(input,consent)==='confirm') setMode('transfer')
    else setMode('linked')
  }
  function scanned(value:string) {
    setMode('connecting')
    void run(async()=>{
      const qr=await pairingQR(value)
      if(qr.kind==='A') {
        setRequest(value)
        setMode('wait')
      } else if(qr.kind==='W') {
        if(access?.proof) await qr.inspect(access.proof)
        else if(!sync.reserved) throw new Error('qr-source')
        setRequest(value)
        setMode('approve')
      } else {
        const input=await qr.collect()
        if(!input) throw new Error('invalid-qr')
        await join(input)
      }
    })
  }
  const cancel = <button type="button" onClick={home}>Abbrechen</button>
  const finish = <button type="button" className="primary" onClick={close}>Fertig</button>
  function approve(value:string,label='Computer') {
    void run(async()=>{
      const qr=await pairingQR(value)
      if(sync.reserved) await sync.automatic(true)
      const proof=sync.connection?.access.proof
      if(!proof) throw new Error('qr-source')
      await qr.inspect(proof)
      let name=label
      for(let i=2;sync.devices?.some(d=>d.name===name);i++) name=label+' '+i
      const invitation=await sync.manage({add:name})
      await qr.deliver(proof,invitation)
      setMode('sent')
    })
  }
  async function addDevice() {
    if(!current && !sync.reserved) {
      if(!sync.pristine && mode!=='activate') {setMode('activate');return}
      await sync.automatic()
      if(!sync.connection && !sync.reserved) {home();return}
    }
    setRequest(await sync.invitationProof())
    setMode('request')
  }
  const pairing=<div role="group" className="pairActions" aria-label="Geräte verbinden">
    <button disabled={sync.enrolling || sync.revoked} onClick={()=>void run(addDevice)}>
      <Plus/>Gerät hinzufügen
    </button>
    <button disabled={sync.enrolling} onClick={()=>setMode('scan')}>
      <ScanLine/>Code scannen
    </button>
  </div>
  const invite=<form onSubmit={event => {
    event.preventDefault()
    const form=event.currentTarget
    const name=String(new FormData(form).get('name')).trim() || 'Neues Gerät'
    void run(async()=>{
      setInvitation(await sync.manage({add:name}))
      form.reset()
    })
  }}>
    <label>Gerätename{mode==='manual'?' (optional)':''}<input name="name" required={!managed && !sync.reserved} maxLength={80}
      placeholder="z. B. Android" autoComplete="off"/></label>
    <button disabled={sync.enrolling} className="wide">{mode==='manual'?'Code erstellen':'Gerät freigeben'}</button>
  </form>
  return <dialog className="syncDialog" aria-label="Abgleich" ref={ref}
    onCancel={e => { if (busy) e.preventDefault(); else close() }}>
    <h2><Cloud/> {mode==='request'?'Gerät hinzufügen':mode==='scan'?'Code scannen':
      mode==='manual'||mode==='pair'?'Ohne Kamera':mode==='wait'||mode==='connecting'?'Gerät verbinden':'Abgleich'}</h2>
    <fieldset disabled={busy}>
      {mode === 'home' && (!current ? <>
        {sync.reserved && <p>Schon Notizen auf einem anderen Gerät? Wählen Sie dort „Gerät hinzufügen“.</p>}
        {sync.problem && <p role="alert">{sync.problem}</p>}
        {pairing}
        {!sync.reserved && <details><summary>Dementia Cloud</summary>
          <button className="wide" disabled={sync.enrolling} onClick={() => void run(()=>sync.automatic())}>
            {sync.enrolling ? sync.status : 'Dementia Cloud verbinden'}</button></details>}
        <details><summary>Eigener S3-Speicher</summary>
          <button className="wide" disabled={sync.enrolling} onClick={() => setMode('join')}>Gerät verbinden oder wiederherstellen</button>
          <button className="wide" disabled={sync.enrolling} onClick={() => {setMode('create');setCode(recovery())}}>Neuen Speicher einrichten</button>
        </details>
        <div><button onClick={close}>Schließen</button></div>
      </> : <>
        <strong role="status">{sync.status}</strong>
        {managed && pairing}
        {managed ? <details><summary>Speicher und Aufbewahrung</summary>
          <p>Dementia Cloud · Oldfire, Deutschland<br/>Kein festes Speicherlimit</p>
          {sync.usage && <p>{new Intl.NumberFormat('de-DE',{maximumFractionDigits:3}).format(sync.usage.bytes/1000000)} MB belegt · {sync.usage.objects} Objekte</p>}
          <p>Nach einem Kalendermonat ohne Lesen oder Ändern wird der gesamte Cloud-Bestand gelöscht. Die lokale Kopie bleibt erhalten. Offline-Nutzung zählt erst bei erneuter Verbindung.</p>
          {sync.devices && <p>Bewahren Sie den Wiederherstellungscode separat auf. Ohne ihn geht bei Geräteverlust der Zugriff verloren.</p>}
        </details> : <p>{access!.bucket} · {new URL(access!.endpoint).hostname}</p>}
        {sync.problem && <p role="alert">{sync.problem}</p>}
        {managed && sync.revoked && <button className="wide" onClick={()=>setMode('rebuild')}>Lokale Kopie als neuen Bestand sichern …</button>}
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
        {sync.devices && !sync.revoked && <>
          {sync.devices.length>0 && <h3>Freigegebene Geräte</h3>}
          {sync.devices.map(d => <div className="device" key={d.id}>
            <Smartphone/>{d.name}<button className="danger" aria-label={'Freigabe entziehen für '+d.name}
              onClick={() => {setDevice(d);setMode('remove')}}><Trash2/></button>
          </div>)}
          {!managed && invite}
          {!managed && invitation && <>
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
        {!managed && <button className="wide" onClick={() => setMode('join')}>Zugang erneuern</button>}
        <div>{sync.writer.store.logout && <button className="danger" onClick={() => setMode('logout')}>Abmelden …</button>}{finish}</div>
      </>)}
      {mode==='activate' && <>
        <p>Ihre lokalen Notizen und Ordner einschließlich Papierkorb zuerst mit der Dementia Cloud verbinden?</p>
        <div>{cancel}<button className="primary" onClick={()=>void run(addDevice)}>Verbinden</button></div>
      </>}
      {(mode==='scan'||mode==='request'||mode==='wait') && <>
        {mode==='scan' ? <Scanner scanned={scanned}/> :
          <DisplayQR owner={mode==='request'?request:undefined}
            scanned={mode==='wait'?request:undefined} approve={approve}
            received={input=>{setMode('connecting');void run(()=>join(input))}}/>}
        <div className="pairFooter">
          {mode==='request' && <button className="textButton" onClick={()=>{setProblem('');setMode('manual')}}>Ohne Kamera</button>}
          {mode==='scan' && <button className="textButton" onClick={()=>{setProblem('');setMode('pair')}}>Code eingeben</button>}
          {cancel}
        </div>
      </>}
      {mode==='manual' && <>
        {!invitation ? <><p>Erstellen Sie einen Gerätecode und geben Sie ihn auf dem anderen Gerät unter „Code scannen → Code eingeben“ ein.</p>
          {invite}</> : <>
          <Code label="Gerätecode" value={invitation}/>
          <p>Halten Sie diesen Code geheim. Er gilt bis zum Widerruf.</p>
        </>}
        <div>{invitation?finish:cancel}</div>
      </>}
      {mode==='connecting' && (busy
        ? <p role="status">{sync.progress || 'Verbindung wird geprüft …'}</p>
        : <div>{cancel}{code
          ? <button onClick={()=>void run(()=>join(code))}>Erneut versuchen</button>
          : <button onClick={()=>{setProblem('');setMode('scan')}}>Erneut scannen</button>}
        </div>)}
      {mode==='approve' && <>
        <Approval submit={()=>approve(request)}/>
        <div>{cancel}</div>
      </>}
      {mode==='sent' && <><p>Freigabe an das andere Gerät gesendet.</p><div>{finish}</div></>}
      {mode==='linked' && <>
        <p role="status">{sync.problem || 'Gerät verbunden.'}</p>
        <div>{finish}</div>
      </>}
      {mode==='transfer' && <>
        <h3>Diesem Bestand beitreten?</h3>
        <p>Alle lokalen Notizen und Ordner einschließlich Papierkorb werden für die anderen Geräte dieses Bestands sichtbar.</p>
        {current && <p>Ihr bisheriger Cloud-Bestand bleibt erhalten. Der Abgleich mit ihm endet auf diesem Gerät. Bewahren Sie den bisherigen Code für eine Rückkehr separat auf.</p>}
        {current && <Code label="Bisheriger Code" value={current.code}/>}
        <div>{cancel}<button className="primary" onClick={()=>void run(()=>join(code,true))}>Übernehmen</button></div>
      </>}
      {mode==='pair' && <form onSubmit={event=>{
        event.preventDefault()
        void run(()=>join(code.trim()))
      }}>
        <p>Den Gerätecode finden Sie auf dem anderen Gerät unter „Gerät hinzufügen → Ohne Kamera“.</p>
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
      {mode === 'rebuild' && <>
        <h3>Neuen Cloud-Bestand anlegen?</h3>
        <p>Nur die auf diesem Gerät vorhandenen Notizen und Ordner einschließlich Papierkorb werden übernommen. Andere Geräte bleiben getrennt. Sichern Sie anschließend den neuen Wiederherstellungscode.</p>
        <p>Hat ein anderes Gerät noch Zugriff auf den bisherigen Bestand, wählen Sie stattdessen „Code scannen“.</p>
        <div>{cancel}<button className="primary" onClick={()=>void run(()=>sync.rebuild())}>Neu anlegen</button></div>
      </>}
      {mode === 'logout' && <>
        <p>Alle abgeglichenen Notizen, Schlüssel und Zugangsdaten aus diesem Browserprofil entfernen? Für die Rückkehr benötigen Sie einen gültigen Code{!managed && ' und S3-Zugang'}.</p>
        {sync.revoked && <p>Der frühere Zugang ist gesperrt. Prüfen Sie vor dem Abmelden, ob Ihre Notizen auf einem anderen Gerät vorhanden sind.</p>}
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
