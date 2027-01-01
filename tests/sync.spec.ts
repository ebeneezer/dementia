import { test as base, expect, type Page } from '@playwright/test'
import {readFileSync} from 'node:fs'
import type {GatewayAccess} from '../src/rgw'
import {startBucket,connected,configure} from './s3'

const test = base.extend<{s3:Awaited<ReturnType<typeof startBucket>>}>({
  s3:async ({}, use) => {
    const s3 = await startBucket()
    try { await use(s3) }
    finally { s3.server.close(); s3.server.closeAllConnections() }
  },
})
const button = (p:Page,name:string) => p.getByRole('button',{name,exact:true})
const field = (p:Page,name:string) => p.getByLabel(name,{exact:true})
const editor = (p:Page) => p.locator('.ProseMirror')
const status = (p:Page) => button(p,'Abgleich')
const close = async (p:Page) => button(p,'Fertig').click()
async function authorize(p:Page,name:string) {
  await field(p,'Gerätename').fill(name)
  const previous = await p.locator('.transfer:visible').first().count()
    ? await field(p,'Gerätecode').inputValue() : ''
  await button(p,'Gerät freigeben').click()
  await expect(field(p,'Gerätecode')).not.toHaveValue(previous)
  return field(p,'Gerätecode').inputValue()
}
async function shopping(p:Page) {
  await button(p,'Neue Notiz').click()
  await p.keyboard.insertText('Einkauf Samstag')
  await p.keyboard.press('Enter')
  await p.keyboard.insertText('Kaffee')
  await p.keyboard.press('Enter')
  await button(p,'Checkliste').click()
  await p.keyboard.insertText('Brot')
}
async function replaceLine(p:Page, i:number, text:string) {
  await editor(p).locator('p').nth(i).click()
  await p.keyboard.press('Home')
  await p.keyboard.press('Shift+End')
  await p.keyboard.insertText(text)
}

test('D-06/07/09 · drei Profile, Auswahl, Freigabe, Schlüsselwechsel, Abmeldung und Wiederherstellung',async ({page:a,browser,s3}) => {
  test.setTimeout(60000)
  const b = await browser.newPage({locale:'de-DE'}), c = await browser.newPage({locale:'de-DE'})
  const errors:string[] = []
  for (const p of [a,b,c]) p.on('pageerror', e => errors.push(e.message))
  try {
    const backup = await configure(a,s3.endpoint)
    const mac = await authorize(a,'Mac')
    const web = await authorize(a,'Browser')
    await close(a)
    await shopping(a)
    await connected(a)
    await configure(b,s3.endpoint,mac)
    await connected(b)
    await close(b)
    await configure(c,s3.endpoint,web)
    await connected(c)
    await close(c)
    for (const p of [b,c]) {
      await expect(p.locator('.folder')).toHaveCount(1)
      await expect(editor(p)).toContainText('Kaffee')
    }
    await editor(a).locator('p').nth(1).click()
    await a.keyboard.press('Home')
    await a.keyboard.press('Shift+End')
    await editor(b).click()
    await b.keyboard.press('Control+End')
    await b.keyboard.press('Enter')
    const start = Date.now()
    await b.keyboard.insertText('Butter')
    await Promise.all([a,c].map(p => p.waitForFunction(() => document.querySelector('.ProseMirror')?.textContent?.includes('Butter'))))
    const elapsed = Date.now()-start
    console.log('Lokaler S3-Test, Text auf beiden Empfängern nach',elapsed,'ms')
    expect(elapsed).toBeLessThan(1000)
    await c.getByRole('checkbox',{name:'Brot'}).click()
    for (const p of [a,b]) await expect(p.getByRole('checkbox',{name:'Brot'})).toBeChecked()
    expect(await a.evaluate(() => getSelection()?.toString())).toBe('Kaffee')
    await expect(editor(a)).toBeFocused()
    const raw = [...s3.objects.values()].map(v => v.bytes.toString()).join('')
    for (const secret of [web,mac,backup,'Testzugang-7712','Einkauf Samstag','Kaffee','Brot','Butter']) expect(raw).not.toContain(secret)
    expect(s3.state.conditional).toBeGreaterThan(0)
    const local = await c.evaluate(async () => {
      const db = await new Promise<IDBDatabase>(resolve => {
        const req = indexedDB.open('dementia')
        req.onsuccess = () => resolve(req.result)
      })
      const data = await new Promise<Uint8Array[]>(resolve => {
        const req = db.transaction('sync').objectStore('sync').getAll()
        req.onsuccess = () => resolve(req.result)
      })
      db.close()
      return JSON.stringify(localStorage) + data.map(v => new TextDecoder().decode(v)).join('')
    })
    for (const secret of [web,'Kaffee','Testzugang-7712']) expect(local).not.toContain(secret)
    const other = await a.context().newPage()
    await other.goto('/')
    await expect(other.getByRole('alert')).toContainText('anderen Tab')
    await other.close()
    await status(a).click()
    await button(a,'Freigabe entziehen für Mac').click()
    await button(a,'Freigabe entziehen').click()
    await expect(button(a,'Freigabe entziehen für Mac')).toHaveCount(0)
    await close(a)
    await expect(status(b)).toHaveText('Abgleich unterbrochen')
    await replaceLine(a,1,'Tee nach Widerruf')
    await expect(editor(c)).toContainText('Tee nach Widerruf')
    await expect(editor(b)).toContainText('Kaffee')
    await status(c).click()
    await button(c,'Abmelden …').click()
    await button(c,'Abmelden').click()
    await expect(status(c)).toHaveText('Abgleich einrichten')
    await expect(c.locator('.row')).toHaveCount(0)
    await c.reload()
    await expect(c.locator('.empty')).toHaveText('Keine Notizen')
    await configure(c,s3.endpoint,mac)
    await expect(c.getByRole('alert')).toContainText('Freigabe fehlt')
    await configure(c,s3.endpoint,backup)
    await connected(c)
    await close(c)
    await expect(editor(c)).toContainText('Tee nach Widerruf')
    expect(errors).toEqual([])
  } finally {await b.close(); await c.close()}
})

test('D-07 · Widerruf zwischen Freigabe und Bestandsabfrage beim Neustart',async({page,s3})=>{
  await configure(page,s3.endpoint)
  await close(page)
  await shopping(page)
  await connected(page)
  await page.goto('about:blank')
  const key='dementia/v1/access'
  s3.state.firstAccess=s3.objects.get(key)!
  s3.objects.set(key,{etag:'"'+'a'.repeat(32)+'"',bytes:Buffer.from('{"version":1,"envelopes":{}}')})
  const writes=s3.state.conditional
  await page.goto('/')
  await expect(status(page)).toHaveText('Abgleich unterbrochen')
  expect(s3.state.firstAccess).toBeUndefined()
  await expect(editor(page)).toContainText('Kaffee')
  await button(page,'Listenoptionen').click()
  await expect(button(page,'Sicherung erstellen …')).toBeDisabled()
  expect(s3.state.conditional).toBe(writes)
})

test('D-08 · Neustart offline, getrennte Änderungen, Ausfall und verlorene Antwort',async ({page:a,browser,s3}) => {
  test.setTimeout(60000)
  const b = await browser.newPage({locale:'de-DE'})
  try {
    await configure(a,s3.endpoint)
    const code = await authorize(a,'Zweitgerät')
    await close(a)
    await shopping(a)
    await connected(a)
    await configure(b,s3.endpoint,code)
    await connected(b)
    await close(b)
    await b.evaluate(async () => {await navigator.serviceWorker.ready})
    await b.context().setOffline(true)
    await replaceLine(b,1,'Tee')
    await expect(status(b)).toHaveText('Abgleich unterbrochen')
    await b.reload()
    await expect(editor(b)).toContainText('Tee')
    await a.getByRole('checkbox',{name:'Brot'}).click()
    await connected(a)
    await b.context().setOffline(false)
    await expect(editor(a)).toContainText('Tee')
    await expect(b.getByRole('checkbox',{name:'Brot'})).toBeChecked()
    await connected(b)
    s3.state.unavailable = true
    await replaceLine(b,1,'Milch')
    await expect.poll(() => s3.state.failures).toBeGreaterThan(0)
    await status(b).click()
    await button(b,'Abmelden …').click()
    await button(b,'Abmelden').click()
    await expect(b.getByRole('alert')).toContainText('unbestätigte Änderungen')
    await button(b,'Abbrechen').click()
    await close(b)
    s3.state.unavailable = false
    s3.state.lostReply = true
    await expect(editor(a)).toContainText('Milch',{timeout:12000})
    await connected(b)
    s3.state.empty = true
    await expect(status(a)).toHaveText('Abgleich unterbrochen')
    await expect(editor(a)).toContainText('Milch')
    s3.state.empty = false
    await connected(a)
    await a.reload()
    await expect(editor(a)).toContainText('Milch')
    await expect(a.locator('.row')).toHaveCount(1)
  } finally {await b.close()}
})

for(const operation of ['Endgültig löschen','Papierkorb leeren'])
test(`D-08 · ${operation} gegen Offline-Änderung bleibt nach Neustart auflösbar`,async ({page:a,browser,s3}) => {
  const b = await browser.newPage({locale:'de-DE'})
  try {
    await configure(a,s3.endpoint)
    const code = await authorize(a,'Test')
    await close(a)
    await shopping(a)
    await connected(a)
    await configure(b,s3.endpoint,code)
    await connected(b)
    await close(b)
    await b.context().setOffline(true)
    await replaceLine(b,1,'Gerettete Ergänzung')
    await a.locator('.row').click({button:'right'})
    await a.getByRole('menuitem',{name:'In den Papierkorb'}).click()
    await button(a,'Ordner').click()
    await a.locator('.trash').click()
    if(operation==='Papierkorb leeren') await button(a,operation).click()
    else {
      await a.locator('.row').click({button:'right'})
      await a.getByRole('menuitem',{name:'Endgültig löschen'}).click()
    }
    await button(a,'Endgültig löschen').click()
    await connected(a)
    await b.context().setOffline(false)
    await expect(status(b)).toHaveText('Konflikt prüfen')
    await b.reload()
    await expect(status(b)).toHaveText('Konflikt prüfen')
    await expect(editor(b)).toContainText('Gerettete Ergänzung')
    await status(b).click()
    await expect(b.locator('article p').first()).toContainText('Endgültig gelöscht')
    await button(b,'Lokale behalten').click()
    await connected(b)
    await close(b)
    await button(a,'Ordner').click()
    await a.locator('.folder').first().click()
    await expect(a.locator('.row')).toContainText('Gerettete Ergänzung')
    await expect(a.locator('.row')).toHaveCount(1)
  } finally {await b.close()}
})

// Optional end-to-end integration. Supply a fresh isolated RGW bucket for
// each invocation, with CORS enabled for the Playwright server origin.
if (process.env.DEMENTIA_RGW_SYNC_TEST) {
  test('RGW · echter Bucket mit drei getrennten Profilen und Offline-Abgleich',async ({page:a,browser}) => {
    test.setTimeout(60000)
    const access:GatewayAccess = JSON.parse(readFileSync(process.env.DEMENTIA_RGW_SYNC_TEST!,'utf8'))
    expect(access.bucket).toMatch(/^dementia-test-/)
    const b = await browser.newPage({locale:'de-DE'}), c = await browser.newPage({locale:'de-DE'})
    try {
      await configure(a,access.endpoint,undefined,access)
      const mac = await authorize(a,'Mac')
      const web = await authorize(a,'Web')
      await close(a)
      await shopping(a)
      await connected(a)
      for (const [page,code] of [[b,mac],[c,web]] as const) {
        await configure(page,access.endpoint,code,access)
        await connected(page)
        await close(page)
        await expect(editor(page)).toContainText('Kaffee')
      }
      const start = Date.now()
      await replaceLine(b,1,'Röstkaffee')
      await Promise.all([a,c].map(p => p.waitForFunction(() => document.querySelector('.ProseMirror')?.textContent?.includes('Röstkaffee'))))
      const elapsed = Date.now()-start
      console.log('RGW, beide Empfänger nach',elapsed,'ms einschließlich Zeilenauswahl')
      expect(elapsed).toBeLessThan(1000)
      await c.context().setOffline(true)
      await replaceLine(c,1,'Tee')
      await b.getByRole('checkbox',{name:'Brot'}).click()
      await expect(a.getByRole('checkbox',{name:'Brot'})).toBeChecked()
      await c.context().setOffline(false)
      for (const p of [a,b,c]) {
        await expect(editor(p)).toContainText('Tee')
        await expect(p.getByRole('checkbox',{name:'Brot'})).toBeChecked()
        await connected(p)
      }
    } finally {await b.close(); await c.close()}
  })
}

test('D-08 · widersprüchliche Änderungen als zwei vollständige Notizen sichern',async ({page:a,browser,s3}) => {
  const b = await browser.newPage({locale:'de-DE'})
  try {
    await configure(a,s3.endpoint)
    const code = await authorize(a,'Test')
    await close(a)
    await shopping(a)
    await connected(a)
    await configure(b,s3.endpoint,code)
    await connected(b)
    await close(b)
    await b.context().setOffline(true)
    await replaceLine(b,1,'Tee')
    await replaceLine(a,1,'Milch')
    await connected(a)
    await b.context().setOffline(false)
    await expect(status(b)).toHaveText('Konflikt prüfen')
    await status(b).click()
    await button(b,'Beide als eigene Notizen behalten').click()
    await connected(b)
    await close(b)
    for (const p of [a,b]) {
      await expect(p.locator('.row')).toHaveCount(2)
      await expect(p.locator('.row').filter({hasText:'Tee'})).toHaveCount(1)
      await expect(p.locator('.row').filter({hasText:'Milch'})).toHaveCount(1)
    }
  } finally {await b.close()}
})

test('D-06 · nach Verlust des Hauptgeräts alle alten Codes sperren',async ({page:a,browser,s3}) => {
  const b = await browser.newPage({locale:'de-DE'})
  try {
    const old = await configure(a,s3.endpoint)
    await close(a)
    await shopping(a)
    await connected(a)
    await configure(b,s3.endpoint,old)
    await connected(b)
    await b.locator('summary').filter({hasText:'Wiederherstellung'}).click()
    await button(b,'Alle Freigaben zurücksetzen …').click()
    const fresh = await field(b,'Neuer Wiederherstellungscode').inputValue()
    expect(fresh).not.toEqual(old)
    await field(b,'Neuen Code sicher verwahrt').check()
    await button(b,'Zurücksetzen').click()
    await connected(b)
    await close(b)
    await expect(status(a)).toHaveText('Abgleich unterbrochen')
    await replaceLine(b,1,'Nur neuer Schlüssel')
    await connected(b)
    await a.reload()
    await expect(status(a)).toHaveText('Abgleich unterbrochen')
    await expect(editor(a)).toContainText('Kaffee')
    await b.reload()
    await connected(b)
    await expect(editor(b)).toContainText('Nur neuer Schlüssel')
  } finally {await b.close()}
})

test.describe('QR-Kopplung',()=>{
  test.use({serviceWorkers:'block'})
  test('QR-Beitritt bleibt zentriert und zeigt nach Ablauf kein Codefeld',async ({page}) => {
    let expired=false
    await page.route('https://dementia.mraus.de/.dementia/v1/storage',async route=>{
      const data=route.request().postDataJSON()
      const headers={'access-control-allow-origin':'http://localhost:4173'}
      if(data.op==='reserve') return route.fulfill({headers,json:{provisional:true}})
      if(data.action==='pending' && !expired) return route.fulfill({headers,json:{pending:true}})
      if(data.action==='pending' && expired) {
        return route.fulfill({status:410,headers,json:{}})
      }
      return route.fulfill({headers,json:{}})
    })
    await page.emulateMedia({colorScheme:'dark'})
    await page.goto('/')
    await status(page).click()
    const pair=page.getByRole('group',{name:'Geräte verbinden'})
    await expect(pair.getByRole('button')).toHaveText(['Gerät hinzufügen','Code scannen'])
    await button(page,'Gerät hinzufügen').click()
    const qr=page.locator('canvas.pairing')
    await expect(qr).toBeVisible()
    for(const [width,height] of [[1180,780],[375,460],[320,590]]) {
      await page.setViewportSize({width,height})
      const layout=await qr.evaluate(el=>{
        const d=el.closest('dialog')!
        const box=el.getBoundingClientRect()
        const parent=el.parentElement!.getBoundingClientRect()
        return {overflow:d.scrollWidth-d.clientWidth,offset:box.left-parent.left-(parent.right-box.right),
          width:box.width,height:box.height}
      })
      expect(layout.overflow).toBe(0)
      expect(Math.abs(layout.offset)).toBeLessThan(1)
      expect(layout.width).toBe(layout.height)
      expect(layout.width).toBeGreaterThan(180)
      expect(layout.width).toBeLessThanOrEqual(290)
    }
    expired=true
    await expect(page.getByText(/QR-Code ist abgelaufen/)).toBeVisible()
    await expect(field(page,'Geräte- oder Wiederherstellungscode')).toHaveCount(0)
    await button(page,'Abbrechen').click()
    await page.evaluate(()=>Object.defineProperty(navigator,'mediaDevices',{value:undefined}))
    await button(page,'Code scannen').click()
    await button(page,'Code eingeben').click()
    await expect(field(page,'Geräte- oder Wiederherstellungscode')).toBeVisible()
  })
})

test('D-07 · im schmalen Fenster einrichten, Meldung bei falschem Code, kein Upload',async ({page,s3}) => {
  await page.setViewportSize({width:320,height:590})
  await page.goto('/')
  await expect(page.locator('.folders h1')).toBeVisible()
  await status(page).click()
  await page.getByText('Eigener S3-Speicher').click()
  await button(page,'Gerät verbinden oder wiederherstellen').click()
  const dialog = page.getByRole('dialog')
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await field(page,'S3-Adresse').fill(s3.endpoint)
  await field(page,'Bucket').fill('dementia-test-local')
  await field(page,'Zugangskennung').fill('test-device')
  await field(page,'Geheimer Zugangsschlüssel').fill('Testzugang-7712')
  await field(page,'Geräte- oder Wiederherstellungscode').fill('falsch')
  await button(page,'Verbinden').click()
  await expect(page.getByRole('alert')).toContainText('Code ungültig')
  expect(s3.objects.size).toBe(0)
  await button(page,'Abbrechen').click()
  await button(page,'Schließen').click()
  await expect(status(page)).toHaveText('Abgleich einrichten')
})

test('D-07 · Empfang verändert weder Leseposition noch lokale Rückgängig-Schritte',async ({page:a,browser,s3}) => {
  const b = await browser.newPage({locale:'de-DE'})
  try {
    await configure(a,s3.endpoint)
    const code = await authorize(a,'Test')
    await close(a)
    await shopping(a)
    await a.keyboard.press('Enter')
    await a.keyboard.press('Enter')
    await a.keyboard.insertText('Langer Absatz '.repeat(400))
    await a.keyboard.press('Enter')
    await a.keyboard.insertText('Ende')
    await connected(a)
    await configure(b,s3.endpoint,code)
    await connected(b)
    await close(b)
    await editor(b).click()
    await b.keyboard.press('Control+End')
    await b.keyboard.insertText(' lokal')
    await expect(editor(a)).toContainText('Ende lokal')
    const scroll = () => b.locator('.page').evaluate(el => el.scrollTop)
    await expect.poll(scroll).toBeGreaterThan(100)
    const before = await scroll()
    await replaceLine(a,1,'Entfernte Änderung')
    await expect(editor(b)).toContainText('Entfernte Änderung')
    expect(Math.abs(await scroll() - before)).toBeLessThan(2)
    await b.keyboard.press('Control+z')
    await expect(editor(b)).not.toContainText('Ende lokal')
    await expect(editor(b)).toContainText('Entfernte Änderung')
    await expect(editor(a)).not.toContainText('Ende lokal')
  } finally {await b.close()}
})

test('D-07 · laufende Texteingabe bei einer Änderung in einer anderen Zeile',async ({page:a,browser,s3})=>{
  const b=await browser.newPage({locale:'de-DE'})
  try {
    await configure(a,s3.endpoint)
    const code=await authorize(a,'Test')
    await close(a)
    await shopping(a)
    await connected(a)
    await configure(b,s3.endpoint,code)
    await connected(b)
    await close(b)
    await editor(b).locator('p').nth(1).click()
    await b.keyboard.press('End')
    // Keep an active composition while the other profile commits a check.
    await editor(b).dispatchEvent('compositionstart',{data:''})
    await a.getByRole('checkbox',{name:'Brot'}).click()
    await connected(a)
    await expect(status(b)).toHaveText('Änderungen ausstehend')
    await expect(b.getByRole('checkbox',{name:'Brot'})).not.toBeChecked()
    await editor(b).dispatchEvent('compositionend',{data:''})
    await b.keyboard.type(' ohne Koffein',{delay:80})
    await expect(editor(b)).toBeFocused()
    for(const p of [a,b]) {
      await expect(p.getByRole('checkbox',{name:'Brot'})).toBeChecked()
      await expect(editor(p).locator('p').nth(1)).toHaveText('Kaffee ohne Koffein')
      await connected(p)
    }
    await b.keyboard.insertText('!')
    await expect(editor(a).locator('p').nth(1)).toHaveText('Kaffee ohne Koffein!')
  } finally {await b.close()}
})

test('D-07 · im Leerlauf seltener abfragen und eine Tippfolge nur einmal übertragen',async({page,s3})=>{
  await configure(page,s3.endpoint)
  await close(page)
  const writes:number[]=[]
  s3.server.on('request',req=>{
    if(req.method==='PUT' && req.url?.includes('/records/')) writes.push(Date.now())
  })
  s3.state.lists=0
  await page.waitForTimeout(5000)
  expect(s3.state.lists).toBeGreaterThan(0)
  expect(s3.state.lists).toBeLessThanOrEqual(2)
  await button(page,'Neue Notiz').click()
  await page.locator('.row').click({button:'right'})
  await page.getByRole('menuitem',{name:'In den Papierkorb'}).click()
  await expect(page.locator('.row')).toHaveCount(0)
  await button(page,'Neue Notiz').click()
  await page.keyboard.type('Testnotiz 12345',{delay:125})
  const finished=Date.now()
  expect(writes).toHaveLength(0)
  await connected(page)
  expect(writes).toHaveLength(1)
  // Playwright also waits 125 ms after the final key.
  expect(writes[0]-finished).toBeGreaterThan(280)
  await page.reload()
  await expect(editor(page)).toHaveText('Testnotiz 12345')
})

test('D-07 · bei fortlaufender Eingabe einen Zwischenstand und den letzten Stand senden',async({page,s3})=>{
  await configure(page,s3.endpoint)
  await close(page)
  let writes=0
  s3.server.on('request',req=>{
    if(req.method==='PUT' && req.url?.includes('/records/')) writes++
  })
  await button(page,'Neue Notiz').click()
  const text='abcdefghijklmnopqrstuvwx'.repeat(2)
  await page.keyboard.type(text,{delay:125})
  // No 500 ms pause yet. The five-second checkpoint must already have fired.
  expect(writes).toBe(1)
  await connected(page)
  expect(writes).toBe(2)
  await page.reload()
  await expect(editor(page)).toHaveText(text)
})

test('D-12 · parallele Blöcke einer Datei, nur den fehlerhaften Block erneut senden',async({page,s3})=>{
  await configure(page,s3.endpoint)
  await close(page)
  await shopping(page)
  await connected(page)
  const attempts:number[]=[]
  s3.server.on('request',req=>{
    if(req.method==='PUT' && req.url?.includes('/media/')) attempts.push(Number(req.url.split('/').pop()))
  })
  s3.state.mediaDelay=200
  s3.state.stallMedia=true
  await button(page,'Anhängen').click()
  const pick=page.waitForEvent('filechooser')
  await page.getByText('Datei anhängen',{exact:true}).click()
  await (await pick).setFiles({name:'Blöcke.bin',mimeType:'application/octet-stream',buffer:Buffer.alloc(4*1_048_576,7)})
  await expect.poll(()=>s3.state.stalled).toBe(1)
  await expect.poll(()=>[...s3.objects.keys()].filter(k=>k.includes('/media/')).length).toBe(3)
  expect(s3.state.peakMedia).toBeGreaterThan(1)
  expect(s3.state.peakMedia).toBeLessThanOrEqual(4)
  await expect(status(page)).toHaveText('Anhang ausstehend')
  s3.state.stallMedia=false
  await connected(page)
  expect(attempts.sort()).toEqual([0,1,1,2,3])
})

test('D-12 · mehrere Anhänge parallel, Neustart ohne Bestandsabfrage pro Datei',async({page,s3})=>{
  await configure(page,s3.endpoint)
  await close(page)
  await shopping(page)
  await connected(page)
  s3.state.mediaDelay=100
  await button(page,'Anhängen').click()
  const pick=page.waitForEvent('filechooser')
  await page.getByText('Datei anhängen',{exact:true}).click()
  await (await pick).setFiles(Array.from({length:8},(_,i)=>({
    name:'Probe-'+i+'.bin',mimeType:'application/octet-stream',buffer:Buffer.alloc(4096,i)
  })))
  await expect(page.locator('.attachment')).toHaveCount(8)
  await connected(page)
  expect(s3.state.peakMedia).toBeGreaterThan(1)
  expect(s3.state.peakMedia).toBeLessThanOrEqual(4)
  expect([...s3.objects.keys()].filter(k=>k.includes('/media/'))).toHaveLength(8)
  s3.state.lists=0
  await page.reload()
  await connected(page)
  await expect(page.locator('.attachment')).toHaveCount(8)
  expect(s3.state.lists).toBeGreaterThan(0)
  expect(s3.state.lists).toBeLessThanOrEqual(2)
})

test('D-12 · Text hat Vorrang, Übertragung nach Neustart fortsetzen',async({browser,s3})=>{
  const a=await browser.newPage({locale:'de-DE'}), b=await browser.newPage({locale:'de-DE'})
  const code=await configure(a,s3.endpoint)
  await close(a)
  await shopping(a)
  await connected(a)
  await configure(b,s3.endpoint,code)
  await connected(b)
  await close(b)
  const path='/dementia/v1/media/'
  const part=(n:number)=>Array.from(s3.objects.keys()).filter(k=>k.includes('media/') && k.endsWith('/'+n))
  s3.state.stallMedia=true
  const data=Buffer.alloc(1_048_594,37)
  await button(a,'Anhängen').click()
  const pick=a.waitForEvent('filechooser')
  await a.getByText('Datei anhängen',{exact:true}).click()
  await (await pick).setFiles({name:'Binärdatei.bin',mimeType:'application/octet-stream',buffer:data})
  await expect(a.locator('.attachment')).toBeVisible()
  await expect.poll(()=>part(0).length).toBe(1)
  await a.keyboard.insertText('weitergeschrieben')
  await expect(editor(b)).toContainText('weitergeschrieben')
  await expect(b.locator('.attachment')).toHaveCount(0)
  await button(a,'Listenoptionen').click()
  await expect(button(a,'Sicherung erstellen …')).toBeDisabled()
  const before=s3.objects.get(part(0)[0])!.etag
  await expect.poll(()=>s3.state.stalled).toBeGreaterThan(0)
  expect(part(1)).toHaveLength(0)
  await a.reload()
  await expect(a.locator('.attachment')).toBeVisible()
  s3.state.stallMedia=false
  await connected(a)
  await expect(b.locator('.attachment')).toContainText('Binärdatei.bin')
  await connected(b)
  expect(s3.objects.get(part(0)[0])!.etag).toBe(before)
  expect(part(1)).toHaveLength(1)
  for(const [key,value] of s3.objects) {
    expect(value.bytes.includes('Binärdatei.bin')).toBe(false)
    if(('/'+key).includes(path)) expect(value.bytes.includes(data.subarray(0,64))).toBe(false)
  }
  await b.locator('.attachment').click()
  const saved=b.waitForEvent('download')
  await button(b,'Original sichern').click()
  expect(readFileSync(await (await saved).path()).equals(data)).toBe(true)
  await a.close()
  await b.close()
})

test('D-13 · Sicherung nur bei „Abgeglichen“, auch im geöffneten Dialog',async({page,context,s3})=>{
  const menu=button(page,'Listenoptionen')
  const create=button(page,'Sicherung erstellen …')
  const save=button(page,'Sichern')
  await page.goto('/')
  await menu.click()
  await expect(create).toBeDisabled()
  await expect(button(page,'Sicherung wiederherstellen …')).toBeEnabled()
  await configure(page,s3.endpoint)
  await close(page)
  await shopping(page)
  await connected(page)
  await menu.click()
  await expect(create).toBeEnabled()
  s3.state.unavailable=true
  await expect(status(page)).toHaveText('Abgleich unterbrochen')
  await expect(create).toBeDisabled()
  s3.state.unavailable=false
  await connected(page)
  await create.click()
  await field(page,'Passwort').fill('Dementia Testarchiv')
  await field(page,'Passwort wiederholen').fill('Dementia Testarchiv')
  await expect(save).toBeEnabled()
  await context.setOffline(true)
  await expect(save).toBeDisabled()
  await expect(page.locator('.backup')).toContainText('Abgeglichen')
  await context.setOffline(false)
  await connected(page)
  await expect(save).toBeEnabled()
  // The final button also requests a fresh round, even if a recent
  // successful LIST still drives the status in the UI.
  s3.state.unavailable=true
  await page.locator('.backup form').evaluate(form=>(form as HTMLFormElement).requestSubmit())
  await expect(save).toBeDisabled()
  await expect(page.locator('.backup')).toBeVisible()
  s3.state.unavailable=false
  await connected(page)
  const download=page.waitForEvent('download')
  await save.click()
  expect((await download).suggestedFilename()).toMatch(/\.dementia$/)
})

test.describe('Automatische Vergabe',()=>{
  test.use({serviceWorkers:'block',storageState:{cookies:[],origins:[]}})
  test('D-06 · erste Notiz trotz direkt folgender Eingaben aktivieren',async ({page})=>{
    const ops:string[]=[]
    await page.route('https://dementia.mraus.de/.dementia/v1/storage',async route=>{
      const {op}=route.request().postDataJSON()
      ops.push(op)
      const headers={'access-control-allow-origin':'http://localhost:4173'}
      if(op==='reserve') return route.fulfill({headers,json:{provisional:true}})
      // Stop at the allocation boundary. No traffic goes to the live issuer.
      return route.fulfill({headers,status:403,json:{}})
    })
    await page.goto('/')
    await expect(status(page)).toHaveText('Bereit')
    expect(ops).toEqual(['reserve'])
    await button(page,'Neue Notiz').click()
    // Type the next word while the first write checks for other tabs.
    // The resulting IDB transaction must count as our own pending write.
    await page.evaluate(()=>{
      const query=navigator.locks.query.bind(navigator.locks)
      navigator.locks.query=async()=>{
        const locks=await query()
        navigator.locks.query=query
        document.execCommand('insertText',false,'Kaffee')
        return locks
      }
    })
    await page.keyboard.insertText('Einkauf ')
    await expect(editor(page)).toContainText('Kaffee')
    await expect.poll(()=>ops).toEqual(['reserve','claim'])
  })
})
