import {Dialog} from './Dialog'
import {t} from './language'
import {useLayoutEffect,useRef,useState} from 'react'
import {archive,inspectArchive} from './archive'
import {saveFile} from './files'
import type {Sync} from './sync'

export function Backup({restore,sync,close}:{restore:boolean;sync:Sync;close:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const [problem,setProblem]=useState('')
  const [busy,setBusy]=useState(false)
  const [verified,setVerified]=useState<Awaited<ReturnType<typeof inspectArchive>>>()
  const heading=restore?t('Sicherung wiederherstellen'):t('Sicherung erstellen')
  const {writer}=sync
  const blocked=restore && (!!sync.connection || !sync.pristine)
  const waiting=!restore && !sync.canBackup
  useLayoutEffect(()=>{dialog.current!.showModal()},[])
  async function submit(form:HTMLFormElement) {
    if(blocked || busy || (!restore && !sync.canBackup)) return
    setBusy(true)
    setProblem('')
    try {
      if(writer.dirty || sync.enrolling || sync.replica?.conflicts.size) throw Error('busy')
      if(verified) {
        await sync.restore(verified.install)
        location.reload()
        return
      }
      const fields=new FormData(form)
      const password=String(fields.get('password'))
      if(restore) {
        setVerified(await inspectArchive(fields.get('source') as File,password))
        return
      }
      if(password!==fields.get('repeat')) {setProblem(t('Die Passwörter stimmen nicht überein.'));return}
      await sync.flush()
      if(!sync.canBackup) throw Error('sync-required')
      const snapshot=[...writer.saved.values()]
      const data=await archive(writer.store,snapshot,password)
      if(!sync.canBackup || snapshot.length!==writer.saved.size ||
        snapshot.some(entry=>writer.saved.get(entry.id)!==entry)) throw Error('sync-required')
      await saveFile(data,'Dementia-'+new Date().toISOString().slice(0,10)+'.dementia')
      close()
    } catch(e) {
      setProblem(String(e).includes('sync-required')?t('Der Abgleich hat sich geändert. Bitte nach dem Abgleich erneut sichern.') :
        String(e).includes('busy')?t('Bitte zuerst die lokalen Änderungen sichern und Konflikte lösen.') :
        restore ? t('Wiederherstellung fehlgeschlagen. Prüfen Sie Datei, Passwort und freien Speicherplatz.') :
        t('Sicherung fehlgeschlagen. Prüfen Sie, ob alle Originale lokal verfügbar sind und genügend Speicherplatz frei ist.'))
    } finally {setBusy(false)}
  }
  return <Dialog ref={dialog} className="backup" aria-label={heading} onCancel={e=>busy?e.preventDefault():close()}>
    <h2>{heading}</h2>
    <form onSubmit={e=>{e.preventDefault();void submit(e.currentTarget)}}>
      {blocked?<p>{t('Zum Wiederherstellen benötigen Sie einen leeren, unverbundenen Bestand. Vorhandene Notizen bleiben erhalten.')}</p>
        :verified?<p>{verified.folders} {t('Ordner ·')} {verified.notes} {t('Notizen ·')} {verified.files} {t('Originaldateien. Die geprüfte Kopie wird lokal wiederhergestellt.')}</p>
        :<>
          {restore?<label>{t('Sicherungsdatei')}<input required type="file" name="source" accept=".dementia,application/octet-stream"/></label>:
            <p>{t('Enthält alle lokalen Ordner, Notizen, Originaldateien und den Papierkorb. Bewahren Sie das Passwort getrennt auf. Ohne Passwort ist die Sicherung unlesbar.')}</p>}
          <label>{t('Passwort')}<input type="password" autoComplete="new-password" name="password" required minLength={restore?1:12}/></label>
          {!restore && <label>{t('Passwort wiederholen')}<input type="password" autoComplete="new-password" name="repeat" required minLength={12}/></label>}
          {!restore && <small>{t('Mindestens 12 Zeichen')}</small>}
        </>}
      {waiting?<p role="status">{t('Erst verfügbar, wenn der Status „Abgeglichen“ lautet.')}</p>:
        problem && <p role="alert">{problem}</p>}
      <div>
        <button type="button" disabled={busy} onClick={close}>{t('Abbrechen')}</button>
        {!blocked && <button className="primary" disabled={busy || waiting}>{busy?t('Bitte warten …'):verified?t('Wiederherstellen'):restore?t('Prüfen'):t('Sichern')}</button>}
      </div>
    </form>
  </Dialog>
}
