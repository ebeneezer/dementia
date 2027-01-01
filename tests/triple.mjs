import {native} from './native.mjs'
import {chromium,webkit,expect} from '@playwright/test'
import {lab} from './lab.mjs'
import {preview} from 'vite'
import {http} from '../server/issuer.mjs'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const {service,cleanup}=await lab(process.env.DEMENTIA_CLOUD_TEST)
const api=http(service).listen(0,'127.0.0.1')
await once(api,'listening')
const app=await preview({configFile:false,build:{outDir:process.env.DEMENTIA_TEST_DIST||'dist'},
  preview:{host:'localhost',port:4173,strictPort:true}})
const chrome=await chromium.launch()
const safari=await webkit.launch({executablePath:process.env.WEBKIT_EXECUTABLE})
const button=(p,name)=>p.getByRole('button',{name,exact:true})
const status=p=>button(p,'Abgleich')
const connected=p=>expect(status(p)).toHaveText('Abgeglichen',{timeout:14000})
const edit=p=>p.locator('.ProseMirror')
const open=async p=>{await status(p).click()}
const close=async p=>{await button(p,'Fertig').click()}
const checkbox=p=>p.getByRole('checkbox',{name:'Brot'})
const devices=[]
let pauseUpload=false,refused=0,firstParts=0
async function profile(browser,name,options) {
  const page=await browser.newPage({locale:'de-DE',serviceWorkers:'block',userAgent:name==='Android'?'Mozilla/5.0 (Linux; Android 15)':
    name==='Windows'?'Mozilla/5.0 (Windows NT 10.0; Win64; x64)':undefined})
  page.setDefaultTimeout(11000)
  await page.addInitScript(()=>Object.defineProperty(navigator,'mediaDevices',{value:{
    getUserMedia:()=>Promise.reject(new Error('no camera in test'))}}))
  if(name!=='Web') devices.push(await native(page,options))
  // Route the signer to a private per-test process. All encrypted objects
  // are sent directly to the real RGW over verified HTTPS.
  await page.route('https://dementia.mraus.de/.dementia/v1/storage',async route=>{
    const data=route.request().postData()
    assert(!/D1\.|D2\.|Kaffee|Butter|Brot|Äpfel|Reisebeleg/.test(data))
    const request=JSON.parse(data)
    if(request.method==='PUT' && request.path?.includes('/media/')) {
      if(request.path.endsWith('/0')) firstParts++
      if(pauseUpload && request.path.endsWith('/1')) {
        refused++
        return route.fulfill({status:503,headers:{'access-control-allow-origin':'http://localhost:4173'},body:'{}'})
      }
    }
    const r=await fetch('http://127.0.0.1:'+api.address().port+'/v1/storage',
      {method:'POST',headers:{'content-type':'application/json'},body:data})
    if(!r.ok) console.log('Labor',name,JSON.parse(data).op,r.status)
    await route.fulfill({status:r.status,headers:{'content-type':'application/json','access-control-allow-origin':'http://localhost:4173'},body:await r.text()})
  })
  await page.goto('http://localhost:4173')
  await expect(status(page)).toHaveText(options?.localOnly?'Abgleich einrichten':'Bereit')
  return page
}
async function invite(p,name) {
  await open(p)
  await button(p,'Gerät hinzufügen').click()
  await button(p,'Ohne Kamera').click()
  await p.getByLabel('Gerätename').fill(name)
  await button(p,'Code erstellen').click()
  const code=await p.getByLabel('Gerätecode',{exact:true}).inputValue()
  await close(p)
  return code
}
async function join(p,code) {
  await open(p)
  await button(p,'Code scannen').click()
  await button(p,'Code eingeben').click()
  await p.getByLabel('Geräte- oder Wiederherstellungscode').fill(code)
  await button(p,'Verbinden').click()
  await connected(p)
  await close(p)
}
async function revoke(a,p,name) {
  await open(a)
  await button(a,'Freigabe entziehen für '+name).click()
  await button(a,'Freigabe entziehen').click()
  await close(a)
  await expect(status(p)).toHaveText('Abgleich unterbrochen')
}
async function replace(p,text) {
  await edit(p).locator('p').nth(1).click()
  await p.keyboard.press('Home')
  await p.keyboard.press('Shift+End')
  await p.keyboard.insertText(text)
}

try {
  const a=await profile(chrome,'Android')
  await button(a,'Neue Notiz').click()
  await a.keyboard.insertText('Einkauf Samstag')
  await a.keyboard.press('Enter')
  await a.keyboard.insertText('Kaffee')
  await a.keyboard.press('Enter')
  await button(a,'Checkliste').click()
  await a.keyboard.insertText('Brot')
  await connected(a)
  const b=await profile(safari,'Mac')
  await join(b,await invite(a,'Mac'))
  const c=await profile(chrome,'Web')
  await join(c,await invite(a,'Web'))
  for(const p of [b,c]) await expect(edit(p)).toContainText('Kaffee')
  if(process.argv.includes('--windows')) {
    const {four}=await import('./four.mjs')
    let output
    const windows=await profile(chrome,'Windows',{localOnly:true,save:(_,data)=>{output=data}})
    await four(a,b,c,windows,{invite,join,revoke,replace,output:()=>output,
      pause:value=>{pauseUpload=value},refused:()=>refused,firstParts:()=>firstParts})
  } else await triple(a,b,c)
} finally {
  await Promise.all([chrome.close(),safari.close()])
  await Promise.all(devices.map(d=>d.exit))
  api.close()
  api.closeAllConnections()
  await app.close()
  await cleanup()
}

async function triple(a,b,c) {
  const times=[]
  for(const text of ['Röstkaffee','Kaffeebohnen','Kaffee']) {
    const start=Date.now()
    await replace(b,text)
    await Promise.all([a,c].map(p=>p.waitForFunction(t=>document.querySelectorAll('.ProseMirror p')[1]?.textContent===t,text)))
    times.push(Date.now()-start)
  }
  console.log('WebKit mit Rust → Chromium mit Rust und WASM, Oldfire HTTPS, beide Empfänger in ms',times)
  await checkbox(c).click()
  for(const p of [a,b]) await expect(checkbox(p)).toBeChecked()
  await Promise.all([a,b,c].map(connected))
  await a.context().setOffline(true)
  await c.context().setOffline(true)
  await replace(a,'Tee')
  await checkbox(c).click()
  await expect(checkbox(c)).not.toBeChecked()
  await a.context().setOffline(false)
  await expect(edit(b)).toContainText('Tee')
  await c.context().setOffline(false)
  for(const p of [a,b,c]) {
    await expect(edit(p)).toContainText('Tee')
    await expect(checkbox(p)).not.toBeChecked()
    await connected(p)
  }
  console.log('Drei Profile, Häkchen, getrennte Offline-Änderungen und Wiederanlauf OK')
  devices[1].arm()
  await replace(a,'Butter')
  await expect.poll(devices[1].interrupted).toBe(true)
  await b.reload()
  await connected(b)
  await expect(edit(b)).toContainText('Butter')
  await expect(b.locator('.row')).toHaveCount(1)
  await replace(b,'Milch')
  await expect(edit(a)).toContainText('Milch')
  await expect(edit(c)).toContainText('Milch')
  await Promise.all([a,b,c].map(connected))
  console.log('Unterbrechung zwischen nativer Speicherung und Empfangsbestätigung, Neustart und Weiterschreiben OK')
  await b.context().setOffline(true)
  await replace(b,'Gerettete Milch')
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
  await open(b)
  await expect(b.locator('article p').first()).toContainText('Endgültig gelöscht')
  await button(b,'Lokale behalten').click()
  await connected(b)
  await close(b)
  await a.locator('.folder').first().click()
  for(const p of [a,c]) {
    await expect(p.locator('.row')).toContainText('Gerettete Milch')
    await p.locator('.row').click()
  }
  await Promise.all([a,b,c].map(connected))
  console.log('Native Offline-Änderung gegen endgültige Löschung, Konflikt nach Neustart und Wiederherstellung auf allen Profilen OK')
  // Interrupt only the second media part. A text edit on the same note
  // must still reach both other clients before the file is published.
  pauseUpload=true
  const data=Buffer.alloc(1048594,37)
  await edit(a).locator('p').first().click()
  await a.keyboard.press('End')
  await button(a,'Anhängen').click()
  const pick=a.waitForEvent('filechooser')
  await a.getByText('Datei anhängen',{exact:true}).click()
  await (await pick).setFiles({name:'Reisebeleg.bin',mimeType:'application/octet-stream',buffer:data})
  await expect.poll(()=>refused,{timeout:18000}).toBeGreaterThan(0)
  await replace(a,'Gerettete Milch mit Beleg')
  for(const p of [b,c]) {
    await expect(edit(p)).toContainText('Milch mit Beleg')
    await expect(p.locator('.attachment')).toHaveCount(0)
  }
  await a.reload()
  await expect(a.locator('.attachment')).toBeVisible()
  pauseUpload=false
  for(const p of [a,b,c]) {
    await expect(p.locator('.attachment')).toContainText('Reisebeleg',{timeout:25000})
    await connected(p)
  }
  assert.equal(firstParts,1)
  await c.locator('.attachment').click()
  const saved=c.waitForEvent('download')
  await button(c,'Original sichern').click()
  assert(readFileSync(await (await saved).path()).equals(data))
  await c.keyboard.press('Escape')
  console.log('Oldfire, zwei verschlüsselte Teile, Textvorrang, Fortsetzen nach Neustart und bytegleiches Original OK')
  // A phone can insert a scan directly into the note already open on Mac and Web.
  await edit(a).focus()
  await a.keyboard.press('Control+Home')
  await a.keyboard.press('End')
  await button(a,'Anhängen').click()
  await a.getByRole('menuitem',{name:'Dokument scannen'}).click()
  await a.locator('.capture input[type=file]').setInputFiles('public/192x192.png')
  const scanStart=Date.now()
  await button(a,'Sichern').click()
  await Promise.all([a,b,c].map(async p=>{
    await expect(p.locator('.attachment.pdf canvas')).toBeVisible({timeout:20000})
    await connected(p)
  }))
  console.log('Scan von Android auf allen drei geöffneten Profilen als PDF sichtbar nach',Date.now()-scanStart,'ms')
  await revoke(a,c,'Web')
  await open(c)
  await button(c,'Abmelden …').click()
  await button(c,'Abmelden').click()
  await expect(status(c)).toHaveText('Abgleich einrichten')
  await expect(c.locator('.row')).toHaveCount(0)
  await c.reload()
  await expect(status(c)).toHaveText('Abgleich einrichten')
  await open(a)
  await a.getByText('Wiederherstellung',{exact:true}).click()
  const backup=await a.getByLabel('Wiederherstellungscode',{exact:true}).inputValue()
  await close(a)
  await join(c,backup)
  await expect(edit(c)).toContainText('Milch')
  console.log('Widerruf, Browserabmeldung und Wiederherstellung mit gesichertem Code OK')
  await revoke(a,b,'Mac')
  await replace(a,'Nur am Hauptgerät')
  await expect(edit(c)).toContainText('Nur am Hauptgerät')
  await expect(edit(b)).toContainText('Milch')
  await open(b)
  await button(b,'Lokale Kopie als neuen Bestand sichern …').click()
  await button(b,'Neu anlegen').click()
  // Four requests from one address. Leave the issuer's three-per-minute
  // limit in force and wait for the real automatic backoff/retry.
  await expect(status(b)).toHaveText('Abgeglichen',{timeout:110000})
  await expect(edit(b)).toContainText('Milch')
  await replace(b,'Abgetrennte Kopie')
  await connected(b)
  await b.reload()
  await connected(b)
  await expect(edit(b)).toContainText('Abgetrennte Kopie')
  await expect(edit(a)).toContainText('Nur am Hauptgerät')
  console.log('Getrennter Neuaufbau aus lokaler Kopie mit neuer Berechtigung und unverändertem Altbestand OK')
  assert(Math.max(...times)<1000)
}
