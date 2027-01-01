// Archive round trip across IndexedDB and a native Rust store. Only the OS
// save dialog is replaced with an in-memory sink. No cloud account is used.
import {native} from './native.mjs'
import {chromium,expect} from '@playwright/test'
import {preview,runnerImport} from 'vite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const {module:{startBucket,configure,connected}}=await runnerImport('./tests/s3.ts',{configFile:false})
const app=await preview({configFile:false,build:{outDir:process.env.DEMENTIA_TEST_DIST||'dist'},
  preview:{host:'localhost',port:4193,strictPort:true}})
const browser=await chromium.launch()
const button=(p,name)=>p.getByRole('button',{name,exact:true})
const secret='Archiv-Prüfung 3000'
const original=readFileSync('public/192x192.png')
let device,output
const buckets=[]
async function profile(installed=false) {
  const page=await browser.newPage({locale:'de-DE'})
  page.setDefaultTimeout(9000)
  if(installed) device=await native(page,{localOnly:true,save:(name,buffer)=>{output={name,buffer}}})
  else await page.addInitScript(()=>localStorage.setItem('dementia.localOnly','1'))
  await page.goto('http://localhost:4193')
  await button(page,'Neue Notiz').waitFor()
  return page
}
async function backup(p,installed) {
  const s3=await startBucket()
  buckets.push(s3)
  await configure(p,s3.endpoint)
  await button(p,'Fertig').click()
  await connected(p)
  await button(p,'Listenoptionen').click()
  await button(p,'Sicherung erstellen …').click()
  await p.getByLabel('Passwort',{exact:true}).fill(secret)
  await p.getByLabel('Passwort wiederholen').fill(secret)
  const wait=installed?undefined:p.waitForEvent('download')
  output=undefined
  await button(p,'Sichern').click()
  await expect(p.locator('.backup')).toHaveCount(0)
  if(installed) return output
  const file=await wait
  return {name:file.suggestedFilename(),buffer:readFileSync(await file.path())}
}
async function restore(p,archive) {
  await button(p,'Listenoptionen').click()
  await button(p,'Sicherung wiederherstellen …').click()
  await p.locator('.backup input[type=file]').setInputFiles({...archive,mimeType:'application/octet-stream'})
  await p.getByLabel('Passwort',{exact:true}).fill(secret)
  await button(p,'Prüfen').click()
  await expect(p.locator('.backup')).toContainText('2 Notizen · 1 Original')
  await button(p,'Wiederherstellen').click()
  await expect(p.locator('.row')).toHaveCount(1)
  await expect(p.locator('.tiptap td strong')).toHaveText('Prüfwert 42')
  await expect(p.locator('.attachment canvas')).toBeVisible()
  await p.locator('.attachment').click()
  const wait=p===installed?undefined:p.waitForEvent('download')
  output=undefined
  await button(p,'Original sichern').click()
  if(wait) assert(original.equals(readFileSync(await (await wait).path())))
  else await expect.poll(()=>output?.buffer.equals(original)).toBe(true)
  await p.keyboard.press('Escape')
  if(p!==installed) await button(p,'Ordner').click()
  await p.locator('.trash').click()
  await expect(p.locator('.row')).toContainText('Archiviert')
  if(p!==installed) await button(p,'Ordner').click()
  await p.locator('.folder').first().click()
}
let installed
try {
  const page=await profile()
  await button(page,'Neue Notiz').click()
  await page.keyboard.insertText('Archiviert')
  await page.locator('.row').click({button:'right'})
  await page.getByRole('menuitem',{name:'In den Papierkorb'}).click()
  await expect(page.locator('.row')).toHaveCount(0)
  await button(page,'Neue Notiz').click()
  await page.keyboard.insertText('Auswertung')
  await page.keyboard.press('Enter')
  await button(page,'Anhängen').click()
  const pick=page.waitForEvent('filechooser')
  await page.getByText('Datei anhängen',{exact:true}).click()
  await (await pick).setFiles({name:'Prüfung.png',mimeType:'image/png',buffer:original})
  await expect(page.locator('.attachment canvas')).toBeVisible()
  await button(page,'Tabelle einfügen').click()
  await page.keyboard.press('Control+b')
  await page.keyboard.insertText('Prüfwert 42')
  await expect(page.locator('.tiptap td strong')).toHaveText('Prüfwert 42')
  installed=await profile(true)
  await restore(installed,await backup(page,false))
  await restore(await profile(),await backup(installed,true))
  console.log('Web → Rust → Web, Formatierung, Tabelle, Papierkorb und bytegleiche Datei OK')
} finally {
  await browser.close()
  await device?.exit
  for(const s3 of buckets) {s3.server.close();s3.server.closeAllConnections()}
  await app.close()
}
