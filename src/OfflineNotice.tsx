import {t} from './language'
import { useEffect, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { X } from 'lucide-react'

async function prepareOffline(watch: (registration: ServiceWorkerRegistration) => void) {
  if (isTauri()) return
  if (!('serviceWorker' in navigator)) {
    return t('Öffnen Sie die Seite in einem Browser mit aktivierten Service Workern.')
  }
  let container: ServiceWorkerContainer | undefined
  try {
    container = navigator.serviceWorker
    const registration = await container.register('/sw.js',{updateViaCache:'none'})
    if (registration.active) { watch(registration); return }
    // Registration can succeed before the worker finishes caching the app.
    const worker = registration.installing
    if (worker?.state === 'installing') {
      await new Promise<void>(resolve => worker.addEventListener('statechange', () => resolve(), { once: true }))
    }
    if ((!worker || worker.state === 'redundant') && !registration.active && !registration.waiting) {
      return t('Die App-Dateien konnten nicht gespeichert werden. Prüfen Sie Verbindung und freien Speicher.')
    }
    watch(registration)
  } catch (error) {
    if (container?.controller) return
    if (/certificate|zertifikat|\bSSL\b|\bTLS\b/i.test(String(error))) {
      return t('Der Browser hat das HTTPS-Zertifikat abgelehnt. Öffnen Sie die Seite mit einem vertrauenswürdigen Zertifikat.')
    }
    if (error instanceof DOMException && error.name === 'SecurityError') {
      return t('Der Browser blockiert den Offline-Start. Prüfen Sie das HTTPS-Zertifikat und die Website-Einstellungen.')
    }
    return navigator.onLine
      ? t('Prüfen Sie die Website-Einstellungen oder öffnen Sie die Seite in einem anderen Browser.')
      : t('Laden Sie die Seite erneut, sobald die Verbindung wiederhergestellt ist.')
  }
}

export function OfflineNotice() {
  const [message, setMessage] = useState<string>()
  const [update,setUpdate] = useState(false)
  useEffect(() => {
    let active=true
    let cleanup=()=>{}
    void prepareOffline(registration=>{
      if(!active) return
      let worker:ServiceWorker | null=null
      function check() {
        if(registration.active && (registration.waiting || worker?.state==='installed')) setUpdate(true)
      }
      function watch() {
        worker?.removeEventListener('statechange',check)
        worker=registration.installing
        worker?.addEventListener('statechange',check)
        check()
      }
      // Announce a waiting version without interrupting an edit or forcing
      // a reload while another tab still owns the encrypted profile.
      const refresh=()=>{
        if(!document.hidden && navigator.onLine) void registration.update().catch(()=>{})
      }
      watch()
      registration.addEventListener('updatefound',watch)
      document.addEventListener('visibilitychange',refresh)
      cleanup=()=>{
        registration.removeEventListener('updatefound',watch)
        worker?.removeEventListener('statechange',check)
        document.removeEventListener('visibilitychange',refresh)
      }
    }).then(text=>{if(active) setMessage(text)})
    return ()=>{active=false;cleanup()}
  }, [])

  if (update) return <aside role="status">
    <div><strong>{t('Update bereit.')}</strong> {t('Schließen Sie alle Dementia-Tabs und öffnen Sie die Web-App erneut.')}</div>
    <button aria-label={t('Hinweis schließen')} onClick={()=>setUpdate(false)}><X/></button>
  </aside>
  if (!message) return null
  return <aside id="offline-error" role="alert">
    <div><strong>{t('Offline-Start nicht verfügbar.')}</strong> {message}</div>
    <button aria-label={t('Hinweis schließen')} onClick={() => setMessage(undefined)}><X /></button>
  </aside>
}
