import { test as base, expect, type Page } from '@playwright/test'
import {readFileSync} from 'node:fs'
import type {GatewayAccess} from '../src/rgw'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import type { AddressInfo } from 'node:net'

interface ObjectVersion { bytes: Buffer; etag: string }

// Only the S3 operations used by this preview. A unique loopback server and
// bucket per test, without administrative access to an actual deployment.
function bucket() {
  const objects = new Map<string,ObjectVersion>()
  const state = {unavailable:false,empty:false,lostReply:false,failures:0,conditional:0,stallMedia:false,stalled:0}
  const server = createServer(async (req,res) => {
    res.setHeader('Access-Control-Allow-Origin','*')
    res.setHeader('Access-Control-Allow-Headers',req.headers['access-control-request-headers'] ?? '*')
    res.setHeader('Access-Control-Allow-Methods','GET, PUT')
    res.setHeader('Access-Control-Expose-Headers','ETag')
    if (req.method === 'OPTIONS') return res.writeHead(204).end()
    if (!req.headers.authorization?.startsWith('AWS4-HMAC-SHA256 Credential=test-device/')) return res.writeHead(403).end()
    if (state.unavailable) { state.failures++; return res.writeHead(503).end() }
    const url = new URL(req.url!,'http://127.0.0.1')
    const key = url.pathname.substring('/dementia-test-local/'.length)
    if(state.stallMedia && key.includes('/media/') && key.endsWith('/1')) {
      state.stalled++
      return res.writeHead(503).end()
    }
    const previous = objects.get(key)
    if (url.searchParams.get('list-type') === '2') {
      const prefix = url.searchParams.get('prefix')!
      const entries = state.empty ? [] : [...objects.entries()].filter(([k]) => k.startsWith(prefix)).sort()
      return res.end('<ListBucketResult><IsTruncated>false</IsTruncated>' + entries.map(([k,v]) =>
        '<Contents><Key>'+k+'</Key><ETag>'+v.etag+'</ETag></Contents>').join('')+'</ListBucketResult>')
    }
    if (req.method === 'GET') {
      if (!previous) return res.writeHead(404).end()
      return res.writeHead(200,{ETag:previous.etag}).end(previous.bytes)
    }
    if (req.method !== 'PUT') return res.writeHead(405).end()
    const chunks:Buffer[] = []
    for await (const chunk of req) chunks.push(chunk)
    const bytes = Buffer.concat(chunks)
    if (createHash('sha256').update(bytes).digest('hex') !== req.headers['x-amz-content-sha256']) return res.writeHead(400).end()
    if (!req.headers['if-match'] && req.headers['if-none-match'] !== '*') return res.writeHead(428).end()
    if (objects.get(key)?.etag !== req.headers['if-match']) return res.writeHead(412).end()
    if (previous) state.conditional++
    const etag = '"' + createHash('md5').update(bytes).digest('hex') + '"'
    objects.set(key,{bytes,etag})
    if (state.lostReply) { state.lostReply = false; state.failures++; return res.writeHead(503).end() }
    res.writeHead(200,{ETag:etag}).end()
  })
  return {server,objects,state,endpoint:''}
}
const test = base.extend<{s3:ReturnType<typeof bucket>}>({
  s3:async ({}, use) => {
    const s3 = bucket()
    await new Promise<void>(resolve => s3.server.listen(0,'127.0.0.1',resolve))
    s3.endpoint = 'http://127.0.0.1:' + (s3.server.address() as AddressInfo).port
    try { await use(s3) }
    finally { s3.server.close(); s3.server.closeAllConnections() }
  },
})
const button = (p:Page,name:string) => p.getByRole('button',{name,exact:true})
const field = (p:Page,name:string) => p.getByLabel(name,{exact:true})
const editor = (p:Page) => p.locator('.ProseMirror')
const status = (p:Page) => button(p,'Abgleich')
const close = async (p:Page) => button(p,'Fertig').click()
async function connected(p:Page) {
  await expect(status(p)).toHaveText('Abgeglichen',{timeout:8500})
}
async function configure(p:Page, endpoint:string, code?:string, access?:GatewayAccess) {
  await p.addInitScript(()=>localStorage.setItem('dementia.localOnly','1'))
  await p.goto('/')
  await status(p).click()
  await p.getByText('Eigener S3-Speicher').click()
  await button(p,code ? 'Gerät verbinden oder wiederherstellen' : 'Neuen Speicher einrichten').click()
  await field(p,'S3-Adresse').fill(endpoint)
  await field(p,'Bucket').fill(access?.bucket ?? 'dementia-test-local')
  if (access) await field(p,'Region').fill(access.region)
  if (access?.sessionToken) await field(p,'Sitzungstoken (optional)').fill(access.sessionToken)
  await field(p,'Zugangskennung').fill(access?.accessKeyId ?? 'test-device')
  await field(p,'Geheimer Zugangsschlüssel').fill(access?.secretAccessKey ?? 'Testzugang-7712')
  if (code) await field(p,'Geräte- oder Wiederherstellungscode').fill(code)
  else {
    await field(p,'Code sicher verwahrt').check()
    code = await field(p,'Wiederherstellungscode').inputValue()
    await button(p,'Einrichten').click()
    await connected(p)
    return code
  }
  await button(p,'Verbinden').click()
  return code
}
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

test('D-08 · endgültiges Löschen gegen Offline-Änderung bleibt nach Neustart auflösbar',async ({page:a,browser,s3}) => {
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
    await a.locator('.trash').click()
    await a.locator('.row').click({button:'right'})
    await a.getByRole('menuitem',{name:'Endgültig löschen'}).click()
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
  await button(page,'Ordner').click()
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
