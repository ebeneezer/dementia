import {Dialog} from './Dialog'
import {useLayoutEffect,useRef,useState} from 'react'
import {isTauri} from '@tauri-apps/api/core'
import {ArrowRight,Check,Copy,Eye,EyeOff} from 'lucide-react'
import {t} from './language'
import {authenticate,createDeviceLock,deviceFor,importDeviceLock} from './deviceLock'
import {derivePassword,type LockRequest} from './protection'

type NativeResult={token:string;op:'cancel'|'submit';value:string;repeat?:string}
type NativeEntry={postMessage:(s:string)=>void;onmessage:((event:MessageEvent<string>)=>void)|null}
const nativeEntry=isTauri()?(window as Window & {DementiaLockEntry?:NativeEntry}).DementiaLockEntry:undefined

export function LockDialog({request,systemUnlock,receive,manage,close,error,submit}:{
  request:LockRequest;systemUnlock:boolean;close:()=>void;error:(message:string)=>void
  receive?:()=>Promise<Uint8Array<ArrayBuffer>>;manage:()=>Promise<void>
  submit:(key:Uint8Array<ArrayBuffer>,method:'system'|'password')=>Promise<void>
}) {
  const {item,mode,salt}=request
  const create=mode==='set'
  const [device]=useState(()=>deviceFor(item.protection?.root??item.id,salt))
  const ref=useRef<HTMLDialogElement>(null)
  const input=useRef<HTMLInputElement>(null)
  const repeat=useRef<HTMLInputElement>(null)
  const [view,setView]=useState<'system'|'password'|'code'>('system')
  const [code,setCode]=useState('')
  const [copied,setCopied]=useState(false)
  const [problem,setProblem]=useState('')
  const [visible,setVisible]=useState(false)
  const [busy,setBusy]=useState(false)
  const heading=mode==='delete'?t('In den Papierkorb'):mode==='restore'?t('Wiederherstellen'):mode==='purge'?t('Endgültig löschen'):
    mode==='code'?t('Sperrcode anzeigen'):mode==='compare'?t('Entfernte Fassung entsperren'):mode==='remove'?t('Sperre entfernen'):mode==='open'?t('Entsperren'):
    item.kind==='document'?t('Notiz sperren'):t('Ordner sperren')

  const action=create?t('Sperren'):mode==='compare'?t('Entsperren'):heading
  const hint=create?t('Passwort'):t('Passwort oder Code')
  const note=create?t('Mindestens 12 Zeichen. Kein Zurücksetzen möglich.'):
    mode==='remove'?t('Die Sperre wird auf allen Geräten entfernt.'):''
  const entryToken=useRef('')
  function report(message:string) {
    if(entryToken.current && nativeEntry) {
      nativeEntry.postMessage(JSON.stringify({op:'error',token:entryToken.current,problem:message}))
    } else setProblem(message)
  }

  function failure(e:unknown) {
    const reason=String(e)
    return reason.includes('wrong-password') ? t('Falsches Passwort oder beschädigter Inhalt.') :
      reason.includes('shared') ? t('Beenden Sie zuerst alle Freigaben für diesen Inhalt.') :
      reason.includes('profile-in-use') ? t('Schließen Sie die anderen Dementia-Tabs und laden Sie die Seite neu.') :
      t('Sperre konnte nicht geändert werden. Prüfen Sie den Abgleich und die lokalen Originale.')
  }
  useLayoutEffect(()=>{
    ref.current!.showModal()
    async function start() {
      // Only an explicit switch to manual unlock may mount a password field
      // or open Android's native password sheet.
      if(!systemUnlock) return mode==='code'?close():setView('password')
      let key:Uint8Array<ArrayBuffer>|undefined
      let managing=false
      try {
        if(mode==='code') {
          const value=await device.reveal()
          if(ref.current) {setCode(value);setView('code')}
          return
        }
        if(mode==='delete' || mode==='restore' || mode==='purge') {
          const {secret}=await authenticate(mode)
          secret.fill(0)
          if(!ref.current) return
          managing=true
          setBusy(true)
          await manage()
          return
        }
        if(create) key=await createDeviceLock(salt)
        else {
          const state=await device.status().catch(()=>null)
          if(!ref.current) return
          const purpose=mode==='remove'?'remove':'unlock'
          if(state==='saved') key=await device.read(purpose)
          else if(state==='available' && receive) key=await importDeviceLock(item.id,salt,purpose,receive)
          else throw Error(state==='available'?'no-grant':'system-unavailable')
        }
        if(!ref.current) return
        setBusy(true)
        await submit(key,'system')
      } catch(e) {
        if(!ref.current) return
        close()
        if(managing || key) error(failure(e))
        else if(e instanceof Error && e.message==='no-grant') error(t('Kein Schlüssel auf diesem Gerät.'))
        else if(e instanceof Error && (e.message==='prf' || e.name==='NotSupportedError')) {
          error(t('Passkey mit PRF nicht verfügbar.'))
        }
        else if(e instanceof Error && e.message==='system-unavailable') error(t('Systemfreigabe nicht verfügbar.'))
      } finally {key?.fill(0);setBusy(false)}
    }
    void start()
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
      cancel:t('Abbrechen'),repeat:t('Passwort wiederholen')}))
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
    const value=native?.value??input.current?.value??''
    if(!value || create && (value.length<12 || !value.trim())) {
      report(create?t('Mindestens 12 Zeichen'):t('Passwort oder Code eingeben'));return
    }
    if(create && value!==(native?.repeat??repeat.current?.value)) {
      report(t('Die Passwörter stimmen nicht überein.'));return
    }
    setBusy(true)
    setProblem('')
    let bytes:Uint8Array<ArrayBuffer>|undefined
    try {
      bytes=await derivePassword(value,salt)
      if(!ref.current) return
      try {await submit(bytes,'password')}
      catch(e) {
        // Preserve the exact bytes of all existing user passwords. Only
        // retry a code-shaped value after the original password failed.
        const compact=value.replace(/[\s-]/g,'').toUpperCase()
        const formatted=compact.match(/.{4}/g)?.join('-')
        if(create || !String(e).includes('wrong-password') || !/^[0-9A-F]{32}$/.test(compact)
          || !formatted || formatted===value) throw e
        bytes.fill(0)
        bytes=await derivePassword(formatted,salt)
        if(ref.current) await submit(bytes,'password')
      }
    } catch(e) {
      report(failure(e))
      input.current?.select()
    } finally {bytes?.fill(0);setBusy(false)}
  }
  const showNative=view==='password' && nativeEntry
  const attrs={type:visible?'text':'password',autoComplete:'off',spellCheck:false,autoCorrect:'off',
    autoCapitalize:'none',disabled:busy,'data-1p-ignore':'true','data-lpignore':'true'}
  return <Dialog className="lockDialog" data-view={showNative?'system':view} ref={ref} aria-label={heading}
    onCancel={e=>{e.preventDefault();if(!busy) close()}}
    onKeyDown={e=>{
      if(e.key!=='Enter' || e.nativeEvent.isComposing || !(e.target instanceof HTMLInputElement)) return
      e.preventDefault()
      if(e.target===input.current && repeat.current) repeat.current.focus()
      else void attempt()
    }}>
    {view!=='system' && !showNative && <>
      {mode!=='open' && <header>
        <h2>{code?t('Code sichern'):heading}</h2>
        {mode==='code'?<span/>:<button type="button" className="primary" disabled={busy} aria-label={action} onClick={()=>void attempt()}><Check/></button>}
      </header>}
      {code ? <>
        <button className="lockCode" disabled={busy} onClick={async()=>{
          try {await navigator.clipboard.writeText(code);setCopied(true)}
          catch {setProblem(t('Bitte schreiben Sie den Code ab.'))}
        }} aria-label={copied?t('Kopiert'):t('Code kopieren')}>
          <code>{code}</code>{copied?<Check/>:<Copy/>}
        </button>
      </> : <>
        {mode==='remove' && <p>{t('Die Sperre wird auf allen Geräten entfernt.')}</p>}
        <section className="lockEntry">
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
      </>}
      {problem && <p role="alert">{problem}</p>}
    </>}
  </Dialog>
}
