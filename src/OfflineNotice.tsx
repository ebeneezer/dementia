import { useEffect, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { X } from 'lucide-react'

async function prepareOffline() {
  if (isTauri()) return
  if (!('serviceWorker' in navigator)) {
    return 'Öffnen Sie die Seite in einem Browser mit aktivierten Service Workern.'
  }
  let container: ServiceWorkerContainer | undefined
  try {
    container = navigator.serviceWorker
    const registration = await container.register('/sw.js')
    if (registration.active) return
    // Registration can succeed before the worker finishes caching the app.
    const worker = registration.installing
    if (worker?.state === 'installing') {
      await new Promise<void>(resolve => worker.addEventListener('statechange', () => resolve(), { once: true }))
    }
    if ((!worker || worker.state === 'redundant') && !registration.active && !registration.waiting) {
      return 'Die App-Dateien konnten nicht gespeichert werden. Prüfen Sie Verbindung und freien Speicher.'
    }
  } catch (error) {
    if (container?.controller) return
    if (/certificate|zertifikat|\bSSL\b|\bTLS\b/i.test(String(error))) {
      return 'Der Browser hat das HTTPS-Zertifikat abgelehnt. Öffnen Sie die Seite mit einem vertrauenswürdigen Zertifikat.'
    }
    if (error instanceof DOMException && error.name === 'SecurityError') {
      return 'Der Browser blockiert den Offline-Start. Prüfen Sie das HTTPS-Zertifikat und die Website-Einstellungen.'
    }
    return navigator.onLine
      ? 'Prüfen Sie die Website-Einstellungen oder öffnen Sie die Seite in einem anderen Browser.'
      : 'Laden Sie die Seite erneut, sobald die Verbindung wiederhergestellt ist.'
  }
}

export function OfflineNotice() {
  const [message, setMessage] = useState<string>()
  useEffect(() => { void prepareOffline().then(setMessage) }, [])

  if (!message) return null
  return <aside id="offline-error" role="alert">
    <div><strong>Offline-Start nicht verfügbar.</strong> {message}</div>
    <button aria-label="Hinweis schließen" onClick={() => setMessage(undefined)}><X /></button>
  </aside>
}
