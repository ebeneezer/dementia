import {t} from './language'
import { createRoot } from 'react-dom/client'
import App from './App'
import { openStore } from './storage'
import './styles.css'
import './web.css'

const root = createRoot(document.getElementById('root')!)
async function start() {
  try {
    const store = await openStore()
    root.render(<App store={store} />)
  } catch (error) {
    root.render(<main className="startup" role="alert">
      <strong>{t('Die lokalen Notizen lassen sich nicht öffnen.')}</strong>
      <p>{String(error).includes('profile-in-use')
        ? t('Der Abgleich ist in einem anderen Tab geöffnet. Schließen Sie diesen zuerst.')
        : t('Prüfen Sie den Zugriff auf Speicher und Schlüssel. Löschen Sie keine App-Daten.')}</p>
      <button onClick={() => location.reload()}>{t('Erneut versuchen')}</button>
    </main>)
  }
}

void start()
