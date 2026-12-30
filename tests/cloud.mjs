// Dedicated, empty lab buckets only. Real direct RGW traffic, with a private
// instance of the production issuer. The browser never reaches public signup.
import {readFileSync} from 'node:fs'
import {chromium,webkit,expect} from '@playwright/test'
import {storage,http} from '../server/issuer.mjs'
import {preview} from 'vite'
import assert from 'node:assert/strict'
import {once} from 'node:events'
const path=process.env.DEMENTIA_CLOUD_TEST
assert(path?.endsWith('/issuer-lab/issuer.json'))
const config=JSON.parse(readFileSync(path,'utf8'))
assert.equal(config.buckets.length,2)
const service=storage({...config,activityPath:undefined})
await service.load()
const api=http(service).listen(0,'127.0.0.1')
await once(api,'listening')
const target='http://127.0.0.1:'+api.address().port+'/v1/storage'
const app=await preview({configFile:false,build:{outDir:process.env.DEMENTIA_TEST_DIST||'dist'},
  preview:{host:'localhost',port:4173,strictPort:true}})
const browser=await (process.env.WEBKIT ? webkit:chromium).launch({executablePath:process.env.WEBKIT_EXECUTABLE})
const button=(p,name)=>p.getByRole('button',{name,exact:true})
const status=p=>button(p,'Abgleich')
const connected=p=>expect(status(p)).toHaveText('Abgeglichen',{timeout:14000})
const issued=new Set()
let lost=true, calls=0
async function page() {
  const p=await browser.newPage({serviceWorkers:'block'})
  p.on('requestfailed',r=>console.log('Fehlgeschlagene Anfrage',r.method(),r.failure()?.errorText?.slice(0,95)))
  p.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.request().method(),r.status(),new URL(r.url()).pathname.split('/').at(-1)==='storage'?'Vergabe':'S3')})
  await p.route('https://dementia.mraus.de/.dementia/v1/storage',async route=>{
    const data=route.request().postDataJSON()
    assert(!JSON.stringify(data).includes('D1.'))
    assert(!JSON.stringify(data).includes('Kichererbsen'))
    const res=await fetch(target,{method:'POST',headers:{'Content-Type':'application/json','Origin':'http://localhost:4173'},body:JSON.stringify(data)})
    const body=await res.text()
    if(data.op==='claim' && res.ok) {calls++;issued.add(JSON.parse(body).bucket)}
    if(data.op==='publish' && res.ok && lost) {
      lost=false
      return route.abort()
    }
    await route.fulfill({status:res.status,headers:{'content-type':'application/json','access-control-allow-origin':'http://localhost:4173'},body})
  })
  await p.goto('http://localhost:4173')
  return p
}
try {
  const a=await page()
  await expect(status(a)).toHaveText('Abgleich prüfen',{timeout:15000})
  assert(!lost)
  await a.reload()
  await connected(a)
  assert.equal(issued.size,1)
  assert.equal(calls,2)
  console.log('Verlorene Antwort, Neustart und erneute Vergabe desselben Bestands geprüft.')
  await button(a,'Neue Notiz').click()
  await a.keyboard.insertText('Kichererbsen')
  await connected(a)
  await status(a).click()
  await expect(a.getByText('Kein festes Speicherlimit',{exact:false})).toBeVisible()
  await expect(a.getByText(/4 Objekte/)).toBeVisible()
  await a.getByLabel('Gerätename').fill('Telefon')
  await button(a,'Gerät freigeben').click()
  const invitation=await a.getByLabel('Gerätecode',{exact:true}).inputValue()
  await service.load()
  const b=await page()
  await connected(b)
  assert.equal(issued.size,2)
  await expect(b.locator('.row')).toHaveCount(0)
  const c=await page()
  await expect(status(c)).toHaveText('Abgleich prüfen')
  await status(c).click()
  await expect(c.getByRole('dialog').getByRole('alert')).toContainText('Alle Plätze')
  await button(c,'Schließen').click()
  await button(c,'Neue Notiz').click()
  await c.keyboard.insertText('Offline trotz Vergabegrenze')
  await expect(c.locator('.ProseMirror')).toContainText('Offline trotz Vergabegrenze')
  console.log('Private Bestände getrennt, dritter Platz abgelehnt, lokales Schreiben weiterhin möglich.')
  await status(b).click()
  await button(b,'Mit Code verbinden').click()
  await b.getByLabel('Geräte- oder Wiederherstellungscode').fill(invitation)
  await button(b,'Verbinden').click()
  await expect(b.getByLabel('Gerätename')).toHaveCount(0)
  await connected(b)
  await button(b,'Fertig').click()
  await expect(b.locator('.ProseMirror')).toContainText('Kichererbsen')
  await button(a,'Freigabe entziehen für Telefon').click()
  await button(a,'Freigabe entziehen').click()
  await expect(status(b)).toHaveText('Abgleich unterbrochen')
  console.log('Kopplung mit einem Code, Notiz auf zweitem Gerät und Widerruf geprüft.')
} finally {
  await browser.close()
  api.close()
  api.closeAllConnections()
  await app.close()
}
