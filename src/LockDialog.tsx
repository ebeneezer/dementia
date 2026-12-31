import {useLayoutEffect,useRef,useState} from 'react'
import {isTauri} from '@tauri-apps/api/core'
import {ArrowRight,Check,Copy,Eye,EyeOff,Fingerprint,X} from 'lucide-react'
import {german,t} from './language'
import {biometric,method} from './biometry'
import {deviceFor} from './deviceLock'
import {derivePassword,type LockRequest} from './protection'

type NativeResult={token:string;op:'cancel'|'submit';value:string;repeat?:string;enabled:boolean}
type NativeEntry={postMessage:(s:string)=>void;onmessage:((event:MessageEvent<string>)=>void)|null}
const nativeEntry=isTauri()?(window as Window & {DementiaLockEntry?:NativeEntry}).DementiaLockEntry:undefined

export function LockDialog({request,close,submit}:{
  request:LockRequest;close:()=>void;submit:(key:Uint8Array<ArrayBuffer>,device?:'save'|'delete')=>Promise<void>
}) {
  const {item,mode,salt}=request
  const create=mode==='set'
  const [device]=useState(()=>deviceFor(salt,create))
  const ref=useRef<HTMLDialogElement>(null)
  const input=useRef<HTMLInputElement>(null)
  const repeat=useRef<HTMLInputElement>(null)
  const pendingSlot=useRef(false)
  const [view,setView]=useState<'system'|'password'|'code'>('system')
  const [code,setCode]=useState('')
  const [copied,setCopied]=useState(false)
  const [problem,setProblem]=useState('')
  const [status,setStatus]=useState('')
  const [enabled,setEnabled]=useState(false)
  const [visible,setVisible]=useState(false)
  const [busy,setBusy]=useState(false)
  const heading=mode==='code'?t('Sperrcode anzeigen'):mode==='compare'?t('Entfernte Fassung entsperren'):mode==='remove'?t('Sperre entfernen'):mode==='open'?t('Entsperren'):
    item.kind==='document'?t('Notiz sperren'):t('Ordner sperren')

  const action=create?t('Sperren'):mode==='compare'?t('Entsperren'):heading
  const hint=create?t('Passwort'):t('Passwort oder Code')
  const note=create?t('Mindestens 12 Zeichen. Kein Zurücksetzen möglich.'):
    mode==='remove'?t('Die Sperre wird auf allen Geräten entfernt.'):''
  const methodLabel=german?method+' auf diesem Gerät':'Use '+method+' on this device'
  const entryToken=useRef('')
  function report(message:string) {
    if(entryToken.current && nativeEntry) {
      nativeEntry.postMessage(JSON.stringify({op:'error',token:entryToken.current,problem:message}))
    } else setProblem(message)
  }

  function discardSlot() {
    if(pendingSlot.current) {
      pendingSlot.current=false
      void biometric('delete',device.id).catch(()=>{})
    }
  }
  function password() {
    discardSlot()
    setCode('')
    setView('password')
  }
  function failed(e:unknown) {
    const reason=String(e)
    report(reason.includes('wrong-password') ? t('Falsches Passwort oder beschädigter Inhalt.') :
      reason.includes('shared') ? t('Beenden Sie zuerst alle Freigaben für diesen Inhalt.') :
      reason.includes('profile-in-use') ? t('Schließen Sie die anderen Dementia-Tabs und laden Sie die Seite neu.') :
      t('Sperre konnte nicht geändert werden. Prüfen Sie den Abgleich und die lokalen Originale.'))
  }
  async function system() {
    // Do not mount a password input or open the keyboard behind an OS prompt.
    setView('system')
    setProblem('')
    let key:Uint8Array<ArrayBuffer>|undefined
    try {
      key=await device.read(create?heading:mode==='remove'?t('Sperre in Dementia entfernen'):undefined)
      if(!ref.current) return
      setBusy(true)
      if(create) device.remember(false)
      await submit(key)
    } catch(e) {
      if(!ref.current) return
      if(key && !String(e).includes('wrong-password')) failed(e)
      password()
    } finally {key?.fill(0);setBusy(false)}
  }
  useLayoutEffect(()=>{
    ref.current!.showModal()
    async function start() {
      if(create && !isTauri()) {password();return}
      const state=await device.status().catch(()=>'')
      if(!ref.current) return
      if(mode==='code') {
        try {
          const value=await device.reveal()
          if(ref.current) {setCode(value);setView('code')}
        } catch {if(ref.current) close()}
        return
      }
      setStatus(state)
      setEnabled(state==='saved' || state==='available' && isTauri())
      if(state==='saved' && (!create || device.shared)) return system()
      if(create && state==='available' && !device.shared) {
        try {
          const value=await device.setup()
          pendingSlot.current=true
          if(!ref.current) {discardSlot();return}
          setCode(value)
          setView('code')
          return
        } catch { /* No lock was set. The password path remains available. */ }
      }
      password()
    }
    void start()
    return discardSlot
  },[])
  // Keep the entire password prompt out of the Android WebView. A password
  // field can trigger the browser's own credentials sheet before any typing.
  const currentAttempt=useRef(attempt)
  currentAttempt.current=attempt
  useLayoutEffect(()=>{
    if(view!=='password') return
    if(!nativeEntry) {input.current?.focus({preventScroll:true});return}
    const token=crypto.randomUUID()
    entryToken.current=token
    let pending=false
    nativeEntry.onmessage=event=>{
      const result:NativeResult=JSON.parse(event.data)
      if(result.token!==token || !ref.current || pending) return
      if(result.op==='cancel') {close();return}
      if(result.op==='submit' && typeof result.value==='string') {
        pending=true
        void currentAttempt.current(result).finally(()=>{pending=false})
      }
    }
    nativeEntry.postMessage(JSON.stringify({op:'open',token,create,action,hint,note,
      cancel:t('Abbrechen'),repeat:t('Passwort wiederholen'),
      method:mode==='open' && status?methodLabel:'',enabled}))
    return ()=>{
      nativeEntry.onmessage=null
      entryToken.current=''
      nativeEntry.postMessage(JSON.stringify({op:'close',token}))
    }
  },[view])

  async function attempt(native?:NativeResult) {
    if(busy || view==='system') return
    // Read the two fields directly, including pasted and IME-composed input.
    // These are local encryption secrets, never website login credentials.
    const value=code||(native?.value??input.current?.value??'')
    if(!value || create && (value.length<12 || !value.trim())) {
      report(create?t('Mindestens 12 Zeichen'):t('Passwort oder Code eingeben'));return
    }
    if(create && !code && value!==(native?.repeat??repeat.current?.value)) {
      report(t('Die Passwörter stimmen nicht überein.'));return
    }
    setBusy(true)
    setProblem('')
    let bytes:Uint8Array<ArrayBuffer>|undefined
    try {
      bytes=await derivePassword(value,salt)
      if(!ref.current) return
      if(code) {
        device.remember(true)
        pendingSlot.current=false
      }
      const useDevice=native?.enabled??enabled
      const preference=mode!=='open'?undefined:
        useDevice && status==='available'?'save':!useDevice && status==='saved'?'delete':undefined
      try {await submit(bytes,preference)}
      catch(e) {
        // Preserve the exact bytes of all existing user passwords. Only
        // retry a code-shaped value after the original password failed.
        const compact=value.replace(/[\s-]/g,'').toUpperCase()
        const formatted=compact.match(/.{4}/g)?.join('-')
        if(create || !String(e).includes('wrong-password') || !/^[0-9A-F]{32}$/.test(compact)
          || !formatted || formatted===value) throw e
        bytes.fill(0)
        bytes=await derivePassword(formatted,salt)
        if(ref.current) await submit(bytes,preference)
      }
    } catch(e) {
      failed(e)
      input.current?.select()
    } finally {bytes?.fill(0);setBusy(false)}
  }
  const showNative=view==='password' && nativeEntry
  const attrs={type:visible?'text':'password',autoComplete:'off',spellCheck:false,autoCorrect:'off',
    autoCapitalize:'none',disabled:busy,'data-1p-ignore':'true','data-lpignore':'true'}
  return <dialog className="lockDialog" data-view={showNative?'system':view} ref={ref} aria-label={heading}
    onCancel={e=>{e.preventDefault();if(!busy) close()}}
    onKeyDown={e=>{
      if(e.key!=='Enter' || e.nativeEvent.isComposing || !(e.target instanceof HTMLInputElement)) return
      e.preventDefault()
      if(e.target===input.current && repeat.current) repeat.current.focus()
      else void attempt()
    }}>
    {view!=='system' && !showNative && <>
      {mode!=='open' && <header>
        <button type="button" disabled={busy} aria-label={t('Abbrechen')} onClick={close}><X/></button>
        <h2>{code?t('Code sichern'):heading}</h2>
        {mode==='code'?<span/>:<button type="button" className="primary" disabled={busy} aria-label={action} onClick={()=>void attempt()}><Check/></button>}
      </header>}
      {code ? <>
        <p>{t('Sichern Sie diesen Code für andere Geräte und für den Fall, dass die Biometrie ausfällt.')}</p>
        <button className="lockCode" disabled={busy} onClick={async()=>{
          try {await navigator.clipboard.writeText(code);setCopied(true)}
          catch {setProblem(t('Bitte schreiben Sie den Code ab.'))}
        }} aria-label={copied?t('Kopiert'):t('Code kopieren')}>
          <code>{code}</code>{copied?<Check/>:<Copy/>}
        </button>
        <small>{t('Der Code gilt für alle Sperren, die Sie auf diesem Gerät mit Biometrie anlegen.')}</small>
        {create && <button className="lockLink" disabled={busy} onClick={password}>{t('Eigenes Passwort verwenden')}</button>}
      </> : <>
        {mode==='remove' && <p>{t('Die Sperre wird auf allen Geräten entfernt.')}</p>}
        <section className="lockEntry">
          {mode==='open' && <button className="lockCancel" aria-label={t('Abbrechen')} disabled={busy} onClick={close}><X/></button>}
          <section className="lockFields">
          <label>
            <input ref={input} {...attrs} aria-label={t('Passwort')} placeholder={hint} enterKeyHint={create?'next':'done'}/>
            <button type="button" aria-label={visible?t('Passwort ausblenden'):t('Passwort anzeigen')}
              onMouseDown={e=>e.preventDefault()} onClick={()=>setVisible(v=>!v)}>{visible?<EyeOff/>:<Eye/>}</button>
          </label>
          {create && <label><input ref={repeat} {...attrs} aria-label={t('Passwort wiederholen')} placeholder={t('Passwort wiederholen')} enterKeyHint="done"/></label>}
          </section>
          {mode==='open' && <button className="primary" disabled={busy} aria-label={action} onClick={()=>void attempt()}><ArrowRight/></button>}
        </section>
        {create && <small>{t('Mindestens 12 Zeichen. Kein Zurücksetzen möglich.')}</small>}
        {mode==='open' && status && <section className="enroll">
          {status==='saved' && <button className="retrySystem" type="button" aria-label={method}
            disabled={busy} onClick={e=>{e.preventDefault();void system()}}><Fingerprint/></button>}
          <label><span>{methodLabel}</span>
          <input type="checkbox" checked={enabled} disabled={busy} onChange={e=>setEnabled(e.target.checked)}/>
          </label>
        </section>}
      </>}
      {problem && <p role="alert">{problem}</p>}
    </>}
  </dialog>
}
