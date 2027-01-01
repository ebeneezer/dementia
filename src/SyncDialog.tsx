import {Dialog} from './Dialog'
import {t,locale,german} from './language'
import { useLayoutEffect, useRef, useState } from 'react'
import { Cloud, KeyRound, Plus, ScanLine, Smartphone, Trash2 } from 'lucide-react'
import { pairingQR, recovery } from './access'
import { Approval, DisplayQR, Scanner } from './Pairing'
import { explanation, type Sync } from './sync'
import { plain, titleOf, type Entry } from './model'

function describe(e:Entry) {
  if (e.kind === 'deleted') return t('Endgültig gelöscht')
  return (e.trashed ? t('Im Papierkorb · ') : '') + (e.kind === 'directory' ? e.name : titleOf(e))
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

export function SyncDialog({sync,close,inspect,encode,compare}:{
  compare:(item:Exclude<Entry,{kind:'deleted'}>)=>void
  sync:Sync;close:()=>void;inspect:(e:Entry)=>Entry|undefined;encode:(e:Entry)=>Entry
}) {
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
  const cancel = <button type="button" onClick={home}>{t('Abbrechen')}</button>
  const finish = <button type="button" className="primary" onClick={close}>{t('Fertig')}</button>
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
  const pairing=<div role="group" className="pairActions" aria-label={t('Geräte verbinden')}>
    <button disabled={sync.enrolling || sync.revoked} onClick={()=>void run(addDevice)}>
      <Plus/>{t('Gerät hinzufügen')}
    </button>
    <button disabled={sync.enrolling} onClick={()=>setMode('scan')}>
      <ScanLine/>{t('Code scannen')}
    </button>
  </div>
  const invite=<form onSubmit={event => {
    event.preventDefault()
    const form=event.currentTarget
    const name=String(new FormData(form).get('name')).trim() || t('Neues Gerät')
    void run(async()=>{
      setInvitation(await sync.manage({add:name}))
      form.reset()
    })
  }}>
    <label>{t('Gerätename')}{mode==='manual'?' (optional)':''}<input name="name" required={!managed && !sync.reserved} maxLength={80}
      placeholder={t('z. B. Android')} autoComplete="off"/></label>
    <button disabled={sync.enrolling} className="wide">{mode==='manual'?t('Code erstellen'):t('Gerät freigeben')}</button>
  </form>
  return <Dialog className="syncDialog" aria-label={t('Abgleich')} ref={ref}
    onCancel={e => { if (busy) e.preventDefault(); else close() }}>
    <h2><Cloud/> {mode==='request'?t('Gerät hinzufügen'):mode==='scan'?t('Code scannen'):
      mode==='manual'||mode==='pair'?t('Ohne Kamera'):mode==='wait'||mode==='connecting'?t('Gerät verbinden'):t('Abgleich')}</h2>
    <fieldset disabled={busy}>
      {mode === 'home' && (!current ? <>
        {sync.reserved && <p>{t('Schon Notizen auf einem anderen Gerät? Wählen Sie dort „Gerät hinzufügen“.')}</p>}
        {sync.problem && <p role="alert">{sync.problem}</p>}
        {pairing}
        {!sync.reserved && <details><summary>Dementia Cloud</summary>
          <button className="wide" disabled={sync.enrolling} onClick={() => void run(()=>sync.automatic())}>
            {sync.enrolling ? sync.status : t('Dementia Cloud verbinden')}</button></details>}
        <details><summary>{t('Eigener S3-Speicher')}</summary>
          <button className="wide" disabled={sync.enrolling} onClick={() => setMode('join')}>{t('Gerät verbinden oder wiederherstellen')}</button>
          <button className="wide" disabled={sync.enrolling} onClick={() => {setMode('create');setCode(recovery())}}>{t('Neuen Speicher einrichten')}</button>
        </details>
        <div><button onClick={close}>{t('Schließen')}</button></div>
      </> : <>
        <strong role="status">{sync.status}</strong>
        {managed && pairing}
        {managed ? <details><summary>{t('Speicher und Aufbewahrung')}</summary>
          <p>{t('Dementia Cloud · Oldfire, Deutschland')}<br/>{t('Kein festes Speicherlimit')}</p>
          {sync.usage && <p>{new Intl.NumberFormat(locale,{maximumFractionDigits:3}).format(sync.usage.bytes/1000000)} {t('MB belegt ·')} {sync.usage.objects} {t('Objekte')}</p>}
          <p>{t('Cloud-Löschung nach 30 Tagen Inaktivität')}</p>
          {sync.devices && <p>{t('Bewahren Sie den Wiederherstellungscode separat auf. Ohne ihn geht bei Geräteverlust der Zugriff verloren.')}</p>}
        </details> : <p>{access!.bucket} · {new URL(access!.endpoint).hostname}</p>}
        {sync.problem && <p role="alert">{sync.problem}</p>}
        {managed && sync.revoked && <button className="wide" onClick={()=>setMode('rebuild')}>{t('Lokale Kopie als neuen Bestand sichern …')}</button>}
        {!!sync.replica?.blocked.size && <p>{t('Einträge fehlen oder warten auf zugehörige Ordner. Lokale Daten bleiben erhalten.')}</p>}
        {conflicts.map(c => {
          const local=inspect(c.local),remote=inspect(c.remote)
          if(!c.installed && local && remote && remote.kind!=='deleted' && remote.protection &&
            (local.kind==='deleted' || !local.protection)) return <article key={c.local.id}>
            <button onClick={()=>compare(remote)}>{t('Entfernte Fassung entsperren')}</button>
          </article>
          if(!local || !remote || local.kind!=='deleted' && local.protection || remote.kind!=='deleted' && remote.protection) return <article key={c.local.id}>{t('Entsperren Sie den Inhalt, um beide Fassungen zu prüfen.')}</article>
          return <article key={c.local.id}>
          <b>{t('Beide Fassungen sind erhalten.')}</b>
          <p>{t('Hier ·')} {describe(local)}<br/>{t('Im Speicher ·')} {describe(remote)}</p>
          <details><summary>{t('Beide Fassungen prüfen')}</summary>
            <h3>{t('Auf diesem Gerät')}</h3><pre>{preview(local)}</pre>
            <h3>{t('Im Speicher')}</h3><pre>{preview(remote)}</pre>
          </details>
          {c.local.kind === 'document' && c.remote.kind === 'document' && !c.local.protection && !c.remote.protection &&
            <button className="wide primary" onClick={() => void run(() => sync.resolve(c,'both'))}>{t('Beide als eigene Notizen behalten')}</button>}
          <p>{t('Wenn Sie eine Fassung wählen, ersetzt sie die andere auf allen Geräten.')}</p>
          <div>
            <button onClick={() => void run(() => sync.resolve(c,'local',encode))}>{t('Lokale behalten')}</button>
            <button onClick={() => void run(() => sync.resolve(c,'remote',encode))}>{t('Entfernte behalten')}</button>
          </div>
        </article>})}
        {sync.devices && !sync.revoked && <>
          {sync.devices.length>0 && <h3>{t('Freigegebene Geräte')}</h3>}
          {sync.devices.map(d => <div className="device" key={d.id}>
            <Smartphone/>{d.name}<button className="danger" aria-label={t('Freigabe entziehen für ')+d.name}
              onClick={() => {setDevice(d);setMode('remove')}}><Trash2/></button>
          </div>)}
          {!managed && invite}
          {!managed && invitation && <>
            <Code label={t('Gerätecode')} value={invitation}/>
            <p>{t('Vertraulich übertragen. Wer den Code')}{managed ? '' : t(' und S3-Zugang')} {t('hat, kann Ihre Notizen öffnen.')}</p>
          </>}
          <details><summary><KeyRound/> {t('Wiederherstellung')}</summary>
            <Code value={current.code} label={t('Wiederherstellungscode')}/>
            <p>{t('Dieser Code gibt auch die Geräteverwaltung frei. Separat sicher aufbewahren.')}</p>
            <button className="wide danger" onClick={() => {setMode('renew');setCode(recovery())}}>{t('Alle Freigaben zurücksetzen …')}</button>
          </details>
        </>}
        <button className="wide" onClick={() => void run(() => sync.flush())}>{t('Jetzt abgleichen')}</button>
        {!managed && <button className="wide" onClick={() => setMode('join')}>{t('Zugang erneuern')}</button>}
        <div>{sync.writer.store.logout && <button className="danger" onClick={() => setMode('logout')}>{t('Abmelden …')}</button>}{finish}</div>
      </>)}
      {mode==='activate' && <>
        <p>{t('Ihre lokalen Notizen und Ordner einschließlich Papierkorb zuerst mit der Dementia Cloud verbinden?')}</p>
        <div>{cancel}<button className="primary" onClick={()=>void run(addDevice)}>{t('Verbinden')}</button></div>
      </>}
      {(mode==='scan'||mode==='request'||mode==='wait') && <>
        {mode==='scan' ? <Scanner scanned={scanned}/> :
          <DisplayQR owner={mode==='request'?request:undefined}
            scanned={mode==='wait'?request:undefined} approve={approve}
            received={input=>{setMode('connecting');void run(()=>join(input))}}/>}
        <div className="pairFooter">
          {mode==='request' && <button className="textButton" onClick={()=>{setProblem('');setMode('manual')}}>{t('Ohne Kamera')}</button>}
          {mode==='scan' && <button className="textButton" onClick={()=>{setProblem('');setMode('pair')}}>{t('Code eingeben')}</button>}
          {cancel}
        </div>
      </>}
      {mode==='manual' && <>
        {!invitation ? <><p>{t('Erstellen Sie einen Gerätecode und geben Sie ihn auf dem anderen Gerät unter „Code scannen → Code eingeben“ ein.')}</p>
          {invite}</> : <>
          <Code label={t('Gerätecode')} value={invitation}/>
          <p>{t('Halten Sie diesen Code geheim. Er gilt bis zum Widerruf.')}</p>
        </>}
        <div>{invitation?finish:cancel}</div>
      </>}
      {mode==='connecting' && (busy
        ? <p role="status">{sync.progress || t('Verbindung wird geprüft …')}</p>
        : <div>{cancel}{code
          ? <button onClick={()=>void run(()=>join(code))}>{t('Erneut versuchen')}</button>
          : <button onClick={()=>{setProblem('');setMode('scan')}}>{t('Erneut scannen')}</button>}
        </div>)}
      {mode==='approve' && <>
        <Approval submit={()=>approve(request)}/>
        <div>{cancel}</div>
      </>}
      {mode==='sent' && <><p>{t('Freigabe an das andere Gerät gesendet.')}</p><div>{finish}</div></>}
      {mode==='linked' && <>
        <p role="status">{sync.problem || t('Gerät verbunden.')}</p>
        <div>{finish}</div>
      </>}
      {mode==='transfer' && <>
        <h3>{t('Diesem Bestand beitreten?')}</h3>
        <p>{t('Alle lokalen Notizen und Ordner einschließlich Papierkorb werden für die anderen Geräte dieses Bestands sichtbar.')}</p>
        {current && <p>{t('Ihr bisheriger Cloud-Bestand bleibt erhalten. Der Abgleich mit ihm endet auf diesem Gerät. Bewahren Sie den bisherigen Code für eine Rückkehr separat auf.')}</p>}
        {current && <Code label={t('Bisheriger Code')} value={current.code}/>}
        <div>{cancel}<button className="primary" onClick={()=>void run(()=>join(code,true))}>{t('Übernehmen')}</button></div>
      </>}
      {mode==='pair' && <form onSubmit={event=>{
        event.preventDefault()
        void run(()=>join(code.trim()))
      }}>
        <p>{t('Den Gerätecode finden Sie auf dem anderen Gerät unter „Gerät hinzufügen → Ohne Kamera“.')}</p>
        {!current && !sync.pristine && <p>{t('Alle lokalen Notizen und Ordner einschließlich Papierkorb werden abgeglichen.')}</p>}
        <label>{t('Geräte- oder Wiederherstellungscode')}<input autoFocus required value={code}
          type="password" autoComplete="new-password" placeholder="D1.…" onChange={event=>setCode(event.target.value)}/></label>
        <div>{cancel}<button className="primary">{t('Verbinden')}</button></div>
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
        <p>{mode === 'create' ? t('Verwenden Sie einen leeren, privaten S3-Bucket.') : t('Verwenden Sie den S3-Zugang für dieses Gerät.')} {t('Alle lokalen Notizen und Ordner einschließlich Papierkorb werden abgeglichen.')}</p>
        <label>{t('S3-Adresse')}<input required name="endpoint" type="url" defaultValue={access?.endpoint} placeholder="https://…"/></label>
        <label>Bucket<input required name="bucket" defaultValue={access?.bucket} autoCapitalize="none"/></label>
        <label>Region<input required name="region" defaultValue={access?.region ?? 'us-east-1'} autoCapitalize="none"/></label>
        <label>{t('Zugangskennung')}<input required name="accessKeyId" autoCapitalize="none" spellCheck={false}/></label>
        <label>{t('Geheimer Zugangsschlüssel')}<input required type="password" autoComplete="new-password" name="secretAccessKey"/></label>
        <label>{t('Sitzungstoken (optional)')}<input type="password" name="sessionToken" autoComplete="new-password"/></label>
        {mode === 'create' ? <>
          <Code label={t('Wiederherstellungscode')} value={code}/>
          <p>{t('Vertraulich und getrennt vom S3-Zugang aufbewahren. Ohne diesen Code ist die Wiederherstellung nach Geräteverlust unmöglich.')}</p>
          <label className="check"><input type="checkbox" required/>{t('Code sicher verwahrt')}</label>
        </> : <label>{t('Geräte- oder Wiederherstellungscode')}
          <input required={!current} type="password" name="code" autoComplete="new-password" placeholder={current ? t('Leer lassen, um den Code zu behalten') : 'D1.…'}/>
        </label>}
        <div>{cancel}<button className="primary">{mode === 'create' ? t('Einrichten') : t('Verbinden')}</button></div>
      </form>}
      {mode === 'renew' && <form onSubmit={event => {
        event.preventDefault()
        void run(async () => {await sync.renew(code); home()})
      }}>
        <p>{!managed && t('Bei Verlust des Hauptgeräts auch dessen S3-Zugang sperren. ')}{t('Der bisherige Wiederherstellungscode und alle Gerätecodes verlieren ihre Gültigkeit. Anschließend die übrigen Geräte neu freigeben.')}</p>
        <Code label={t('Neuer Wiederherstellungscode')} value={code}/>
        <label className="check"><input type="checkbox" required/>{t('Neuen Code sicher verwahrt')}</label>
        <div>{cancel}<button className="danger">{t('Zurücksetzen')}</button></div>
      </form>}
      {mode === 'rebuild' && <>
        <h3>{t('Neuen Cloud-Bestand anlegen?')}</h3>
        <p>{t('Nur die auf diesem Gerät vorhandenen Notizen und Ordner einschließlich Papierkorb werden übernommen. Andere Geräte bleiben getrennt. Sichern Sie anschließend den neuen Wiederherstellungscode.')}</p>
        <p>{t('Hat ein anderes Gerät noch Zugriff auf den bisherigen Bestand, wählen Sie stattdessen „Code scannen“.')}</p>
        <div>{cancel}<button className="primary" onClick={()=>void run(()=>sync.rebuild())}>{t('Neu anlegen')}</button></div>
      </>}
      {mode === 'logout' && <>
        <p>{t('Alle abgeglichenen Notizen, Schlüssel und Zugangsdaten aus diesem Browserprofil entfernen? Für die Rückkehr benötigen Sie einen gültigen Code')}{!managed && t(' und S3-Zugang')}.</p>
        {sync.revoked && <p>{t('Der frühere Zugang ist gesperrt. Prüfen Sie vor dem Abmelden, ob Ihre Notizen auf einem anderen Gerät vorhanden sind.')}</p>}
        <div>{cancel}<button className="danger" onClick={() => void run(() => sync.logout())}>{t('Abmelden')}</button></div>
      </>}
      {mode === 'remove' && <>
        <p>{german?'„':'Exclude “'}{device.name}{t('“ von künftigen Änderungen ausschließen? Bisherige lokale Kopien bleiben lesbar.')}{!managed && t(' Sperren Sie auch den zugehörigen S3-Zugang.')}</p>
        <div>{cancel}<button className="danger" onClick={() => void run(async () => {
          await sync.manage({remove:device.id}); home()
        })}>{t('Freigabe entziehen')}</button></div>
      </>}
    </fieldset>
    {problem && <p role="alert">{problem}</p>}
  </Dialog>
}
