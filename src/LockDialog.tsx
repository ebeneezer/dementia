import {useLayoutEffect,useRef,useState} from 'react'
import {Fingerprint,LockKeyhole} from 'lucide-react'
import {german,t} from './language'
import {biometric,method} from './biometry'
import {derivePassword,type LockRequest} from './protection'
import {unbase64} from './binary'

export function LockDialog({request,close,submit}:{
  request:LockRequest;close:()=>void;submit:(key:Uint8Array<ArrayBuffer>,device?:'save'|'delete')=>Promise<void>
}) {
  const ref=useRef<HTMLDialogElement>(null)
  const [problem,setProblem]=useState('')
  const [status,setStatus]=useState('')
  const [busy,setBusy]=useState(false)
  const {item,mode,salt}=request
  const heading=mode==='compare'?t('Entfernte Fassung entsperren'):mode==='remove'?t('Sperre entfernen'):mode==='open'?t('Entsperren'):
    item.kind==='document'?t('Notiz sperren'):t('Ordner sperren')
  useLayoutEffect(()=>{
    ref.current!.showModal()
    if(mode==='open') void biometric('status',salt).then(setStatus).catch(()=>{})
  },[mode,salt])
  async function attempt(form?:HTMLFormElement) {
    if(busy) return
    const fields=form && new FormData(form)
    const password=String(fields?.get('password'))
    if(mode==='set' && (password.length<12 || !password.trim())) {
      setProblem(t('Mindestens 12 Zeichen'));return
    }
    if(mode==='set' && password!==fields?.get('repeat')) {
      setProblem(t('Die Passwörter stimmen nicht überein.'));return
    }
    setBusy(true)
    setProblem('')
    let bytes:Uint8Array<ArrayBuffer>|undefined
    try {
      bytes=form?await derivePassword(password,salt):unbase64(await biometric('read',salt))
      if(!ref.current) return
      if(bytes.length!==32) throw Error('cancel')
      await submit(bytes,fields?.has('enroll')?'save':fields?.has('forget')?'delete':undefined)
    } catch(e) {
      const reason=String(e)
      setProblem(!form || reason.includes('enroll') ? t('Systemfreigabe abgebrochen oder nicht verfügbar. Verwenden Sie Ihr Passwort.') :
        reason.includes('wrong-password') ? t('Falsches Passwort oder beschädigter Inhalt.') :
        reason.includes('shared') ? t('Beenden Sie zuerst alle Freigaben für diesen Inhalt.') :
        reason.includes('profile-in-use') ? t('Schließen Sie die anderen Dementia-Tabs und laden Sie die Seite neu.') :
        t('Sperre konnte nicht geändert werden. Prüfen Sie den Abgleich und die lokalen Originale.'))
    } finally {bytes?.fill(0);setBusy(false)}
  }
  return <dialog className="lockDialog" ref={ref} aria-label={heading} onCancel={e=>busy?e.preventDefault():close()}>
    <h2><LockKeyhole/>{heading}</h2>
    <form onSubmit={e=>{e.preventDefault();void attempt(e.currentTarget)}}>
      {mode==='set' && <p>{t('Bewahren Sie das Passwort sicher auf. Es lässt sich nicht zurücksetzen. Bereits weitergegebene Kopien bleiben lesbar.')}</p>}
      {mode==='remove' && <p>{t('Geben Sie das Passwort ein, um die Sperre auf allen Geräten zu entfernen.')}</p>}
      {status==='saved' && <button className="wide" type="button" disabled={busy} onClick={()=>void attempt()}><Fingerprint/>{method}</button>}
      <label>{t('Passwort')}<input type="password" autoComplete={mode==='set'?'new-password':'current-password'}
        name="password" required minLength={mode==='set'?12:1} autoFocus/></label>
      {mode==='set' && <>
        <label>{t('Passwort wiederholen')}<input required type="password" autoComplete="new-password" name="repeat" minLength={12}/></label>
        <small>{t('Mindestens 12 Zeichen')}</small>
      </>}
      {status==='available' && <label className="enroll"><input type="checkbox" name="enroll"/>{german?method+' auf diesem Gerät aktivieren':'Enable '+method+' on this device'}</label>}
      {status==='saved' && <label className="enroll"><input type="checkbox" name="forget"/>{german?method+' auf diesem Gerät deaktivieren':'Disable '+method+' on this device'}</label>}
      {problem && <p role="alert">{problem}</p>}
      <div><button type="button" disabled={busy} onClick={close}>{t('Abbrechen')}</button>
        <button className="primary" disabled={busy}>{busy?t('Bitte warten …'):mode==='set'?t('Sperren'):mode==='compare'?t('Entsperren'):heading}</button>
      </div>
    </form>
  </dialog>
}
