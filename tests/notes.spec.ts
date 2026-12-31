import { chromium, test, expect, type Locator, type Page } from '@playwright/test'

const action = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const editor = (page: Page) => page.getByRole('textbox', { name: 'Notiz', exact: true })
const search = (page: Page) => page.getByRole('searchbox',{name:'Notizen durchsuchen'})
const rows = (page: Page) => page.locator('.row')
const open = async (page: Page) => {
  await page.goto('/')
  if (page.viewportSize()!.width<=720) await page.locator('.folders .folder').click()
  await action(page, 'Neue Notiz').waitFor()
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
}

async function startNote(page: Page, title: string) {
  await action(page, 'Neue Notiz').click()
  await expect(editor(page)).toBeFocused()
  await page.keyboard.insertText(title)
  await page.keyboard.press('Enter')
}

test('Buildnummer bleibt in der Notizenübersicht klein und lässt die Bedienelemente frei', async ({page,context}) => {
  await open(page)
  const build = page.locator('.notes footer small')
  await expect(build).toHaveText(/^Build \d+$/)
  await expect(build).toHaveCSS('font-size','10px')
  const label = await build.innerText()
  await page.setViewportSize({width:320,height:640})
  await context.setOffline(true)
  await page.reload()
  await page.locator('.folders .folder').click()
  await expect(build).toHaveText(label)
  await expect(build).toBeInViewport()
  await expect.poll(()=>page.locator('.notes').evaluate(el=>el.getBoundingClientRect().x)).toBe(0)
  const count = (await page.locator('.notes footer span').boundingBox())!
  const number = (await build.boundingBox())!
  const compose = action(page,'Neue Notiz')
  expect(number.x + number.width).toBeLessThan(count.x)
  expect(count.x + count.width / 2).toBeCloseTo(160,0)
  expect(count.x + count.width).toBeLessThan((await compose.boundingBox())!.x)
  await compose.click()
  await expect(build).toBeHidden()
})

test('D-04 · Zertifikatsfehler beim Offline-Start lässt lokale Notizen nutzbar', async ({page}) => {
  await page.addInitScript(() => {
    navigator.serviceWorker.register = async () => {
      throw new DOMException('An SSL certificate error occurred when fetching the script.', 'SecurityError')
    }
  })
  await page.goto('/')
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('HTTPS-Zertifikat')
  await action(page, 'Hinweis schließen').click()
  await expect(alert).toHaveCount(0)
  await startNote(page, 'Lokal gespeichert')
  await page.reload()
  await expect(rows(page)).toContainText('Lokal gespeichert')
})

test('D-04 · fehlgeschlagene Installation des Offline-Caches melden', async ({page}) => {
  await page.addInitScript(() => {
    const worker = Object.assign(new EventTarget(), {state: 'installing'})
    navigator.serviceWorker.register = async () => {
      setTimeout(() => {
        worker.state = 'redundant'
        worker.dispatchEvent(new Event('statechange'))
      }, 0)
      return Object.assign(new EventTarget(),{installing: worker}) as unknown as ServiceWorkerRegistration
    }
  })
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('App-Dateien')
})

test('D-04 · fertiges Web-Update ankündigen und offene Eingabe behalten',async ({page})=>{
  await page.addInitScript(()=>{
    const registration=Object.assign(new EventTarget(),{active:{state:'activated'},waiting:null})
    navigator.serviceWorker.register=async()=>registration as unknown as ServiceWorkerRegistration
    window.addEventListener('simulate-update',()=>{
      Object.assign(registration,{waiting:{state:'installed'}})
      registration.dispatchEvent(new Event('updatefound'))
    })
  })
  await page.goto('/')
  await startNote(page,'Entwurf vor dem Update')
  await page.evaluate(()=>window.dispatchEvent(new Event('simulate-update')))
  await expect(page.getByText('Update bereit.')).toBeVisible()
  await expect(page.locator('.ProseMirror')).toContainText('Entwurf vor dem Update')
  await page.getByRole('button',{name:'Hinweis schließen'}).click()
  await expect(page.getByText('Update bereit.')).toHaveCount(0)
})

test('D-01 und D-05 · Ordner, Titel, Vorschau und Fokus', async ({page}) => {
  await open(page)
  await expect(action(page, 'Checkliste')).toBeDisabled()
  await action(page, 'Ordner').click()
  await action(page, 'Neuer Ordner').click()
  await page.getByLabel('Ordnername').fill('Dementia UX')
  await action(page, 'OK').click()
  await startNote(page, 'Einkauf Samstag')
  await page.keyboard.type('Test-Wort')
  await expect(rows(page)).toHaveCount(1)
  await expect(rows(page)).toContainText('Test-Wort')
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('End')
  await page.keyboard.press('Control+Shift+ArrowLeft')
  await page.keyboard.type('Sonntag')
  await expect(rows(page).locator('strong')).toHaveText('Einkauf Sonntag')
  await expect(rows(page)).toHaveCount(1)
  await rows(page).click()
  await expect(rows(page)).toBeFocused()
  await editor(page).click()
  await expect(rows(page)).toHaveAttribute('aria-current', 'true')
  await action(page, 'Ordner').click()
  await page.locator('.folder').first().click()
  await expect(rows(page)).toHaveCount(0)
  await search(page).fill('test-wort')
  await expect(rows(page)).toContainText('Dementia UX')
})

async function shopping(page: Page, touch: boolean) {
  const context = page.context()
  const select = (item: Locator) => touch ? item.tap() : item.click()
  await open(page)
  await context.setOffline(true)
  await page.reload()
  if (touch) await page.locator('.folders .folder').tap()
  await select(action(page, 'Neue Notiz'))
  await expect(editor(page)).toBeFocused()
  const k = page.keyboard
  await k.insertText('Einkauf Samstag')
  await k.press('Enter')
  const lines = editor(page).locator('p')
  await k.type('- Kaffee')
  await k.press('Enter')
  await k.type('Milch')
  await expect(lines.nth(1)).toHaveAttribute('data-kind', 'dash')
  await expect(lines.nth(2)).toHaveAttribute('data-kind', 'dash')
  await k.press('ArrowUp')
  await k.press('Home')
  await k.press('Shift+End')
  await k.type('Tee')
  await expect(lines.nth(1)).toHaveText('Tee')
  await k.press('Control+z')
  await expect(lines.nth(1)).toHaveText('Kaffee')
  await k.press('Control+End')
  await k.press('Shift+Home')
  await k.press('Control+c')
  await k.press('End')
  await k.press('Enter')
  await k.press('Control+v')
  await expect(lines.nth(3)).toHaveText('Milch')
  await k.press('Enter')
  await k.press('Enter')
  await expect(lines.nth(4)).toHaveAttribute('data-kind', 'text')
  await select(action(page, 'Checkliste'))
  await k.type('Brot')
  await k.press('Enter')
  await k.type('Butter')
  await select(page.getByRole('checkbox', {name:'Brot'}))
  await expect(editor(page)).toBeFocused()
  await expect(lines).toHaveText(['Einkauf Samstag','Kaffee','Milch','Milch','Butter','Brot'])
  if (touch) await action(page, 'Notizen').tap()
  await expect(rows(page)).toHaveCount(1)
  await select(rows(page))
  await expect(lines).toHaveText(['Einkauf Samstag','Kaffee','Milch','Milch','Butter','Brot'])
  await page.close()
  const second = await context.newPage()
  await second.goto('/')
  if (touch) await second.locator('.folders .folder').tap()
  await search(second).fill('milch')
  await expect(rows(second)).toHaveCount(1)
  if (touch) await rows(second).tap()
  await expect(editor(second).locator('.match')).toHaveCount(2)
  await expect(second.getByRole('checkbox', {name:'Brot'})).toBeChecked()
  await expect(second.getByRole('checkbox', {name:'Butter'})).not.toBeChecked()
  await select(editor(second))
  await second.keyboard.press('Control+End')
  await second.keyboard.press('Enter')
  await second.keyboard.press('Enter')
  await second.keyboard.insertText('Äpfel 🍏')
  await expect(editor(second)).toContainText('Äpfel')
  await second.close()
  const third = await context.newPage()
  await third.goto('/')
  if (touch) await third.locator('.folders .folder').tap()
  await search(third).fill('Äpfel')
  await expect(rows(third)).toHaveCount(1)
  if (touch) await rows(third).tap()
  await expect(editor(third).locator('p')).toHaveText(['Einkauf Samstag','Kaffee','Milch','Milch','Butter','Brot','Äpfel 🍏'])
  await expect(editor(third).locator('[data-kind=dash]')).toHaveCount(3)
  await expect(third.getByRole('checkbox', {name:'Brot'})).toBeChecked()
  await expect(third.getByRole('checkbox', {name:'Butter'})).not.toBeChecked()
}

test('D-01 bis D-05 · Einkauf, Rückgängig, Zwischenablage und zwei Offline-Starts', async ({page}) => {
  await shopping(page, false)
})

test('D-04 · volles Chromium-Kontingent bewahrt den letzten Stand bis zum Wiederholen', async ({baseURL,browserName}, info) => {
  test.skip(browserName !== 'chromium', 'Das Kontingent wird über CDP gesetzt.')
  const origin = new URL(baseURL!).origin
  const launch = () => chromium.launchPersistentContext(info.outputPath('quota-profile'), {baseURL,locale:'de-DE'})
  const initial = await launch()
  await initial.addInitScript(()=>localStorage.setItem('dementia.localOnly','1'))
  try {
    const page = initial.pages()[0]
    await open(page)
    await startNote(page, 'Einkauf')
    // Playwright automatically accepts the unsaved-changes warning on reload.
    await page.waitForFunction(()=>window.dispatchEvent(new Event('beforeunload',{cancelable:true})),undefined,{timeout:5000})
    await page.reload()
    await expect(editor(page).locator('p')).toHaveText(['Einkauf',''])
  } finally {
    await initial.close()
  }
  // Set the limit before the first transaction. Chromium caches a quota
  // allowance for active IndexedDB connections.
  const context = await launch()
  try {
    const page = context.pages()[0]
    const session = await context.newCDPSession(page)
    await session.send('Storage.overrideQuotaForOrigin', {origin,quotaSize:1})
    await page.goto('/')
    await editor(page).locator('p').last().click()
    await page.keyboard.insertText('Zitronen')
    await expect(page.getByRole('alert')).toContainText('nicht gesichert')
    await expect(editor(page)).toContainText('Zitronen')
    const reader = await context.newPage()
    await reader.goto('/')
    await expect(editor(reader).locator('p')).toHaveText(['Einkauf',''])
    await reader.close()
    await session.send('Storage.overrideQuotaForOrigin', {origin})
    await action(page,'Erneut versuchen').click()
    await expect(page.getByRole('alert')).toBeHidden()
    await page.reload()
    await expect(rows(page)).toHaveCount(1)
    await expect(editor(page).locator('p')).toHaveText(['Einkauf','Zitronen'])
  } finally {
    await context.close()
  }
})

test('D-04 · Kontingent erschöpft, erneut speichern, verschlüsselte Ablage', async ({ page }) => {
  await open(page)
  await startNote(page, 'Testwort6192')
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add
    Object.assign(window, { restore: () => { IDBObjectStore.prototype.add = add } })
    IDBObjectStore.prototype.add = () => { throw new DOMException('Full', 'QuotaExceededError') }
  })
  await page.keyboard.insertText('Probe7053')
  await expect(page.getByRole('alert')).toContainText('nicht gesichert')
  await expect(editor(page)).toContainText('Probe7053')
  await page.evaluate(() => (window as unknown as {restore: () => void}).restore())
  await action(page, 'Erneut versuchen').click()
  await expect(page.getByRole('alert')).toBeHidden()
  const info = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>(resolve => {
      const request = indexedDB.open('dementia')
      request.onsuccess = () => resolve(request.result)
    })
    const contents = await Promise.all(['records','keys'].map(store => new Promise<unknown[]>(resolve => {
      const request = db.transaction(store).objectStore(store).getAll()
      request.onsuccess = () => resolve(request.result)
    })))
    return { data: JSON.stringify(contents, (_, v) => v instanceof Uint8Array ? new TextDecoder().decode(v) : v),
      local: JSON.stringify(localStorage), count: contents[0].length }
  })
  expect(info.count).toBe(2)
  expect(info.data + info.local).not.toMatch(/Testwort6192|Probe7053/)
  await page.reload()
  await expect(editor(page).locator('p')).toHaveText(['Testwort6192','Probe7053'])
})

test('D-04 · zweiter Tab überschreibt keinen neueren Stand', async ({page, context}) => {
  await open(page)
  await startNote(page,'Ursprung')
  await page.keyboard.type('Text')
  await expect(rows(page)).toContainText('Text')
  const other = await context.newPage()
  await other.goto('/')
  await expect(editor(other)).toContainText('Text')
  await page.keyboard.insertText(' Eins')
  await expect(editor(page)).toContainText('Text Eins')
  await editor(other).click()
  await other.keyboard.press('Control+End')
  await other.keyboard.insertText(' Zwei')
  await expect(other.getByRole('alert')).toContainText('anderen Fenster')
  await page.reload()
  await expect(editor(page)).toContainText('Text Eins')
})

test.describe('Schmales Touchfenster', () => {
  test.use({ viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true })
  test('D-01 bis D-05 · Einkauf mit Touch und zwei Offline-Starts', async ({page}) => {
    await shopping(page, true)
  })

  test('D-03 · Werkzeugleiste und Schreibposition bei wechselnder Tastaturhöhe', async ({page}) => {
    await open(page)
    await action(page, 'Neue Notiz').tap()
    await expect(editor(page)).toBeFocused()
    for (let i = 1; i <= 20; i++) {
      await page.keyboard.insertText('Zeile ' + i)
      await page.keyboard.press('Enter')
    }
    await page.keyboard.insertText('Eingabe')
    const toolbar = page.locator('.editor footer')
    const bottom = () => toolbar.evaluate(el => el.getBoundingClientRect().bottom)
    const caretVisible = () => page.evaluate(() => {
      const rect = getSelection()!.getRangeAt(0).getBoundingClientRect()
      const area = document.querySelector('.page')!.getBoundingClientRect()
      return rect.height > 0 && rect.top >= area.top && rect.bottom <= area.bottom
    })
    await expect.poll(bottom).toBe(844)
    // The native app reduces the WebView's height, including the suggestion row.
    for (const height of [504, 454]) {
      await page.setViewportSize({width: 390, height})
      await expect.poll(bottom).toBe(height)
      await expect.poll(caretVisible).toBe(true)
    }
    await action(page, 'Checkliste').tap()
    await expect(editor(page)).toBeFocused()
    await page.keyboard.insertText(' bleibt')
    await expect(page.getByRole('checkbox', {name:'Eingabe bleibt'})).toBeVisible()
    await page.setViewportSize({width: 390, height: 844})
    await expect.poll(bottom).toBe(844)
    await expect.poll(caretVisible).toBe(true)
  })

  test('D-03 · Werkzeugleiste folgt der sichtbaren Browserfläche ohne doppelten Abstand', async ({page}) => {
    await open(page)
    await action(page, 'Neue Notiz').tap()
    await expect(editor(page)).toBeFocused()
    const fit = (height: number, offsetTop: number) => page.evaluate(({height, offsetTop}) => {
      const viewport = window.visualViewport!
      Object.defineProperties(viewport, {
        height: {value: height, configurable: true}, offsetTop: {value: offsetTop, configurable: true},
      })
      viewport.dispatchEvent(new Event('resize'))
    }, {height, offsetTop})
    const bounds = () => page.locator('.editor footer').evaluate(el => [
      document.querySelector('.editor header')!.getBoundingClientRect().top,
      el.getBoundingClientRect().bottom,
    ])
    await fit(430, 30)
    await expect.poll(bounds).toEqual([30, 460])
    await fit(395, 0)
    await expect.poll(bounds).toEqual([0, 395])
    await fit(844, 0)
    await expect.poll(bounds).toEqual([0, 844])
  })

  test('D-02 und D-05 · Tastaturfokus, Checkliste und Rückweg', async ({ page }) => {
    await open(page)
    await action(page, 'Neue Notiz').tap()
    await expect(editor(page)).toBeFocused()
    await page.keyboard.type('Einkauf Samstag')
    await page.keyboard.press('Enter')
    await action(page,'Checkliste').tap()
    await page.keyboard.type('Brot')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Butter')
    await page.getByRole('checkbox', {name:'Brot'}).tap()
    await expect(page.getByRole('checkbox', {name:'Brot'})).toBeChecked()
    await expect(editor(page)).toBeFocused()
    await action(page, 'Notizen').tap()
    await expect(rows(page)).toHaveCount(1)
    await rows(page).tap()
    await expect(editor(page)).toBeVisible()
    await page.goBack()
    await expect(rows(page)).toBeVisible()
    await action(page, 'Ordner').tap()
    await expect(page.locator('.folder')).toBeVisible()
    await page.locator('.folder').tap()
    await expect(rows(page)).toContainText('Einkauf Samstag')
    await page.goBack()
    await expect(page.getByRole('heading', { name: 'Ordner', exact: true })).toBeVisible()
  })

  test('D-05 · Listenposition bleibt erhalten', async ({ page }) => {
    await open(page)
    for (let i = 0; i < 15; i++) {
      await action(page,'Neue Notiz').tap()
      await expect(editor(page)).toBeFocused()
      await page.keyboard.insertText('Eintrag ' + i)
      await action(page,'Notizen').tap()
      await expect(rows(page).first()).toContainText('Eintrag ' + i)
    }
    const list = page.locator('.rows')
    // Let the slide finish before positioning the list. Otherwise Playwright
    // scrolls the moving tap target into view before dispatching touchstart.
    await expect.poll(() => page.locator('.notes').evaluate(el => el.getBoundingClientRect().x)).toBe(0)
    await list.evaluate(el => {el.scrollTop = 191})
    const pos = await list.evaluate(el => el.scrollTop)
    expect(pos).toBeGreaterThan(0)
    await rows(page).nth(6).tap()
    await action(page, 'Notizen').tap()
    await expect(list).toBeVisible()
    expect(await list.evaluate(el => el.scrollTop)).toBe(pos)
    await expect(rows(page).nth(6)).toHaveAttribute('aria-current','true')
    await expect.poll(() => page.locator('.notes').evaluate(el => el.getBoundingClientRect().x)).toBe(0)
    await rows(page).nth(6).tap()
    await editor(page).tap()
    await page.keyboard.press('Control+End')
    await page.keyboard.insertText(' neu')
    await action(page, 'Notizen').tap()
    await expect(rows(page).first()).toHaveAttribute('aria-current', 'true')
    await expect(rows(page).first()).toContainText('Eintrag 8 neu')
    expect(await list.evaluate(el => el.scrollTop)).toBe(pos)
  })
})

test('D-03 · Absatz einfügen und nach einer IME-Eingabe weiterschreiben', async ({page, context}) => {
  await context.grantPermissions(['clipboard-write', 'clipboard-read'])
  await open(page)
  await startNote(page, 'Absätze')
  await page.evaluate(() => navigator.clipboard.writeText('Erste Zeile\nZweite Zeile'))
  await page.keyboard.press('Control+v')
  const paragraphs = editor(page).locator('p')
  await expect(paragraphs).toHaveText(['Absätze', 'Erste Zeile', 'Zweite Zeile'])
  await page.keyboard.press('Enter')
  const input = await context.newCDPSession(page)
  await input.send('Input.imeSetComposition', {text: 'Apfel', selectionStart: 5, selectionEnd: 5})
  await input.send('Input.insertText', {text: 'Äpfel'})
  await page.keyboard.type(' und Birnen')
  await expect(paragraphs.last()).toHaveText('Äpfel und Birnen')
  await expect(editor(page)).toBeFocused()
})

test('D-04 · zwei gleichzeitige erste Starts erzeugen genau einen Ordner', async ({page, context}) => {
  const other = await context.newPage()
  await Promise.all([open(page), open(other)])
  await page.reload()
  await expect(page.locator('.folder')).toHaveCount(1)
})

test('D-02 · manuelle Sortierung und Häkchen rückgängig machen', async ({page}) => {
  await open(page)
  await action(page, 'Listenoptionen').click()
  await action(page, 'Erledigtes nach unten').click()
  await startNote(page, 'To-do')
  await action(page, 'Checkliste').click()
  await page.keyboard.type('Brot')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Butter')
  await page.getByRole('checkbox', {name:'Brot'}).click()
  await expect(editor(page).locator('p')).toHaveText(['To-do','Brot','Butter'])
  await expect(page.getByRole('checkbox', {name:'Brot'})).toBeChecked()
  await action(page, 'Rückgängig').click()
  await expect(page.getByRole('checkbox', {name:'Brot'})).not.toBeChecked()
  await expect(page.getByRole('checkbox', {name:'Butter'})).not.toBeChecked()
})

test('D-01 · unbeschriebene Notiz beim Zurückgehen verwerfen', async ({page}) => {
  await page.setViewportSize({width:390,height:844})
  await open(page)
  await action(page,'Neue Notiz').click()
  await expect(editor(page)).toBeFocused()
  await action(page,'Notizen').click()
  await expect(rows(page)).toHaveCount(0)
  await expect(page.getByText('Keine Notizen')).toBeVisible()
})

test('D-04 · direkt nach dem Abhaken schließen', async ({page, context}) => {
  await open(page)
  await startNote(page, 'Einkauf Samstag')
  await action(page, 'Checkliste').click()
  await page.keyboard.type('Brot')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Butter')
  await page.getByRole('checkbox', {name:'Brot'}).click()
  await page.close()
  await context.setOffline(true)
  const reopened = await context.newPage()
  await reopened.goto('/')
  await expect(reopened.getByRole('checkbox',{name:'Brot'})).toBeChecked()
  await expect(reopened.getByRole('checkbox',{name:'Butter'})).not.toBeChecked()
})

test('D-04 · direkt nach der letzten Taste schließen', async ({page, context}) => {
  await open(page)
  await startNote(page, 'Einkauf')
  await page.keyboard.type('Buttersuppe')
  await page.close()
  await context.setOffline(true)
  const reopened = await context.newPage()
  await reopened.goto('/')
  await expect(editor(reopened).locator('p')).toHaveText(['Einkauf', 'Buttersuppe'])
})

for(const forced of [true,false]) test('R-03 · letzte Zeile offline nach '+(forced?'abgebrochener Transaktion':'regulärem Schließen'), async ({page,context})=>{
  await open(page)
  await startNote(page,'Offline')
  const idle=()=>page.waitForFunction(()=>window.dispatchEvent(new Event('beforeunload',{cancelable:true})))
  await idle()
  if(forced) await page.evaluate(()=>{
    // Simulate renderer loss after submit. The browser rolls back the
    // transaction and the disappearing page gets no completion callback.
    const commit=IDBTransaction.prototype.commit
    IDBTransaction.prototype.commit=function(){
      if(this.objectStoreNames.contains('records')) {this.onabort=null;this.abort()}
      else commit.call(this)
    }
  })
  await page.keyboard.insertText('Letzte Zeile 8451')
  if(!forced) await idle()
  const pending=await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('dementia.pending.')).map(k=>localStorage[k]))
  expect(pending).toHaveLength(forced?1:0)
  expect(JSON.stringify(pending)).not.toContain('Zeile')
  await Promise.all([page.waitForEvent('close'),page.close({runBeforeUnload:!forced})])
  await context.setOffline(true)
  const reopened=await context.newPage()
  await reopened.goto('/')
  await expect(editor(reopened).locator('p')).toHaveText(['Offline','Letzte Zeile 8451'])
  expect(await reopened.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('dementia.pending.')))).toBe(false)
})
