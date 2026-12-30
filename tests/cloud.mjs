// Dedicated, empty lab buckets only. Real direct RGW traffic, with a private
// instance of the production issuer. The browser never reaches public signup.
import {lab} from './lab.mjs'
import {chromium,webkit,expect} from '@playwright/test'
import {http} from '../server/issuer.mjs'
import {preview} from 'vite'
import assert from 'node:assert/strict'
import {once} from 'node:events'
const {service,cleanup}=await lab(process.env.DEMENTIA_CLOUD_TEST)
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
let lost=true, calls=0, releases=0, denyRead=false, lostRelease=true
async function page(phone=false) {
  const p=await browser.newPage({locale:'de-DE',serviceWorkers:'block',userAgent:phone?'Mozilla/5.0 (Linux; Android 15)':undefined})
  p.setDefaultTimeout(12000)
  await p.addInitScript(()=>{
    // Neither headless test runner has a camera. Only scan() below
    // supplies a stream, including when switching to the manual fallback.
    Object.defineProperty(navigator,'mediaDevices',{value:{
      getUserMedia:()=>Promise.reject(new Error('denied'))},configurable:true})
    // A code field must never receive focus while the camera flow is running.
    document.addEventListener('focusin',event=>{
      if(event.target.placeholder==='D1.…') window.codePrompt=true
    })
  })
  p.on('requestfailed',r=>console.log('Fehlgeschlagene Anfrage',r.method(),r.failure()?.errorText?.slice(0,95)))
  p.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.request().method(),r.status(),new URL(r.url()).pathname.split('/').at(-1)==='storage'?'Vergabe':'S3')})
  await p.route('https://dementia.mraus.de/.dementia/v1/storage',async route=>{
    const data=route.request().postDataJSON()
    assert(!JSON.stringify(data).includes('D1.'))
    assert(!JSON.stringify(data).includes('D2.'))
    if(denyRead && data.op==='sign' && data.method==='GET' && data.path.includes('records/')) {
      return route.abort()
    }
    assert(!JSON.stringify(data).includes('Kichererbsen'))
    const res=await fetch(target,{method:'POST',headers:{'Content-Type':'application/json','Origin':'http://localhost:4173'},body:JSON.stringify(data)})
    const body=await res.text()
    if(data.op==='claim' && res.ok) calls++
    if(['claim','reserve'].includes(data.op) && res.ok) issued.add(JSON.parse(body).bucket)
    if(data.op==='release' && res.ok) {
      releases++
      if(lostRelease) {lostRelease=false;return route.abort()}
    }
    if(data.op==='publish' && res.ok && lost) {
      lost=false
      return route.abort()
    }
    await route.fulfill({status:res.status,headers:{'content-type':'application/json','access-control-allow-origin':'http://localhost:4173'},body})
  })
  await p.goto('http://localhost:4173')
  return p
}
async function manual(p,fromScanner=false) {
  if(!fromScanner) await button(p,'Code scannen').click()
  await button(p,'Code eingeben').click()
}
// Send the rendered QR pixels through the real decoder. Use a canvas video
// stream in Chromium and a synthetic video frame on camera-less GTK WebKit.
async function scan(p,source) {
  const view=source.locator('canvas.pairing')
  await expect(view).toBeVisible()
  // Capture what fits on screen, not the underlying high-resolution bitmap.
  const pixels='data:image/png;base64,'+(await view.screenshot()).toString('base64')
  await p.evaluate(async ({url,synthetic})=>{
    const img=new Image()
    img.src=url
    await img.decode()
    const c=document.createElement('canvas')
    c.width=c.height=img.width
    const draw=()=>c.getContext('2d').drawImage(img,0,0)
    draw()
    window.ended=false
    const devices=navigator.mediaDevices ?? {}
    if(!navigator.mediaDevices) Object.defineProperty(navigator,'mediaDevices',{value:devices})
    devices.getUserMedia=async()=>{
      if(!synthetic && c.captureStream) {
        const stream=c.captureStream(10)
        const track=stream.getVideoTracks()[0]
        const timer=setInterval(()=>{
          draw()
          if(track.readyState==='ended') {window.ended=true;clearInterval(timer)}
        },80)
        return stream
      }
      window.frame=c
      const proto=HTMLVideoElement.prototype
      if(!window.syntheticFrame) {
        const original=CanvasRenderingContext2D.prototype.drawImage
        CanvasRenderingContext2D.prototype.drawImage=function(image,...rest) {
          return original.call(this,image instanceof HTMLVideoElement?window.frame:image,...rest)
        }
        Object.defineProperties(proto,{
          videoWidth:{get:()=>window.frame.width},videoHeight:{get:()=>window.frame.height},
          readyState:{get:()=>4},srcObject:{set:()=>{}},play:{value:async()=>{}}
        })
        window.syntheticFrame=true
      }
      return {getTracks:()=>[{stop(){window.ended=true}}]}
    }
  },{url:pixels,synthetic:!!process.env.WEBKIT})
  await button(p,'Code scannen').click()
  await p.waitForFunction(()=>window.ended)
}

async function freshPair() {
  lost=false
  lostRelease=false
  const mac=await page(), android=await page(true)
  await expect(status(mac)).toHaveText('Bereit')
  await expect(status(android)).toHaveText('Bereit')
  await button(mac,'Gerät verbinden').click()
  await android.setViewportSize({width:390,height:780})
  await button(android,'Gerät verbinden').click()
  await button(android,'Gerät hinzufügen').click()
  await expect(android.locator('canvas.pairing')).toBeVisible()
  await button(android,'Abbrechen').click()
  await button(android,'Gerät hinzufügen').click()
  await scan(mac,android)
  await expect(button(android,'Zugriff erlauben')).toBeVisible()
  assert.equal(calls,0)
  await button(android,'Zugriff erlauben').click()
  await connected(mac)
  for(const p of [mac,android]) assert(!await p.evaluate(()=>window.codePrompt))
  assert.equal(calls,1)
  assert.equal(releases,1)
  await button(mac,'Fertig').click()
  await button(mac,'Neue Notiz').click()
  await mac.keyboard.insertText('Erste gemeinsame Notiz')
  await expect(android.locator('.row')).toContainText('Erste gemeinsame Notiz')
  console.log('Zwei leere Geräte per QR verbunden, ohne Eingabe, mit einer Freigabe und einer zurückgegebenen Reservierung.')
}

async function timedPair() {
  lost=lostRelease=false
  const a=await page()
  await expect(status(a)).toHaveText('Bereit')
  for(let i=1;i<=16;i++) {
    await button(a,'Neue Notiz').click()
    await a.keyboard.insertText('Einkaufszettel '+i)
    await expect(a.locator('.row')).toHaveCount(i)
  }
  await connected(a)
  const b=await page(true)
  await expect(status(b)).toHaveText('Bereit')
  await status(a).click()
  await status(b).click()
  await button(a,'Gerät hinzufügen').click()
  await scan(b,a)
  await expect(button(a,'Zugriff erlauben')).toBeVisible()
  const start=Date.now()
  await button(a,'Zugriff erlauben').click()
  await connected(b)
  const elapsed=Date.now()-start
  await button(b,'Fertig').click()
  await expect(b.locator('.row')).toHaveCount(16)
  for(let i=1;i<=16;i++) await expect(b.locator('.row').getByText('Einkaufszettel '+i,{exact:true})).toHaveCount(1)
  console.log('16 Notizen, ein Ordner, von Freigabe bis Abgeglichen:',elapsed,'ms')
}

async function existingPair() {
  const a=await page()
  await expect(status(a)).toHaveText('Bereit',{timeout:15000})
  assert.equal(calls,0)
  await button(a,'Neue Notiz').click()
  await a.keyboard.insertText('Kichererbsen')
  await expect(status(a)).toHaveText('Abgleich prüfen',{timeout:15000})
  assert(!lost)
  await a.reload()
  await connected(a)
  assert.equal(issued.size,1)
  assert.equal(calls,2)
  console.log('Verlorene Antwort, Neustart und erneute Vergabe desselben Bestands geprüft.')
  await status(a).click()
  await a.getByText('Speicher und Aufbewahrung').click()
  await expect(a.getByText('Kein festes Speicherlimit',{exact:false})).toBeVisible()
  await expect(a.getByText(/4 Objekte/)).toBeVisible()
  await button(a,'Gerät hinzufügen').click()
  await button(a,'Ohne Kamera').click()
  await a.getByLabel('Gerätename').fill('Testzugang')
  await button(a,'Code erstellen').click()
  const invitation=await a.getByLabel('Gerätecode',{exact:true}).inputValue()
  await button(a,'Fertig').click()
  await status(a).click()
  await service.load()
  const b=await page(true)
  await expect(status(b)).toHaveText('Bereit')
  assert.equal(issued.size,2)
  assert.equal(calls,2)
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
  denyRead=true
  await manual(b)
  await b.getByLabel('Geräte- oder Wiederherstellungscode').fill(invitation)
  await button(b,'Verbinden').click()
  await expect(b.getByRole('dialog').getByRole('alert')).toContainText('unterbrochen')
  assert.equal(releases,0)
  await button(b,'Abbrechen').click()
  denyRead=false
  await button(a,'Gerät hinzufügen').click()
  await scan(b,a)
  await expect(button(a,'Zugriff erlauben')).toBeVisible()
  await button(a,'Zugriff erlauben').click()
  await connected(b)
  await expect.poll(()=>releases).toBe(2)
  await button(b,'Fertig').click()
  await expect(b.locator('.ProseMirror')).toContainText('Kichererbsen')
  await button(a,'Fertig').click()
  const d=await page(true)
  await expect(status(d)).toHaveText('Bereit')
  assert.equal(issued.size,2)
  console.log('Erstabruf fehlgeschlagen, danach QR-Beitritt, Wiederholung nach Antwortverlust und erneute Platzvergabe geprüft.')
  await status(b).click()
  await status(c).click()
  await button(b,'Gerät hinzufügen').click()
  await scan(c,b)
  await expect(button(b,'Zugriff erlauben')).toBeVisible()
  await expect(c.getByText(/Warte auf Freigabe/)).toBeVisible()
  await button(b,'Zugriff erlauben').click()
  await expect(b.getByText(/Freigabe an das andere/)).toBeVisible()
  await expect(button(c,'Übernehmen')).toBeVisible()
  await status(a).click()
  await expect(a.getByRole('button',{name:'Freigabe entziehen für Browser'})).toBeVisible()
  await expect(a.locator('.row')).toHaveCount(1)
  await button(c,'Übernehmen').click()
  await connected(c)
  await expect(a.locator('.folder').filter({hasText:'Übernommen'})).toContainText('1')
  await expect(b.locator('.folder').filter({hasText:'Übernommen'})).toContainText('1')
  await c.reload()
  await expect(a.locator('.folder')).toHaveCount(2)
  await connected(c)
  await expect(c.locator('.folder').filter({hasText:'Übernommen'})).toContainText('1')
  console.log('Web-Beitritt über ein verknüpftes Gerät, ausdrückliche Übernahme lokaler Notizen und Neustart geprüft.')
  await d.setViewportSize({width:390,height:780})
  await button(d,'Gerät verbinden').click()
  await button(d,'Code scannen').click()
  await expect(d.getByText(/Kamera nicht verfügbar/)).toBeVisible()
  await manual(d,true)
  await button(d,'Abbrechen').click()
  await button(d,'Schließen').click()
  await d.setViewportSize({width:1180,height:760})
  await button(d,'Neue Notiz').click()
  await d.keyboard.insertText('Eigener Bestand')
  await connected(d)
  const before=releases
  await status(d).click()
  await manual(d)
  await d.getByLabel('Geräte- oder Wiederherstellungscode').fill(invitation)
  await button(d,'Verbinden').click()
  await expect(button(d,'Übernehmen')).toBeVisible()
  await button(d,'Abbrechen').click()
  await button(d,'Fertig').click()
  await d.reload()
  await connected(d)
  await expect(d.locator('.ProseMirror')).toContainText('Eigener Bestand')
  assert.equal(releases,before)
  await expect(a.locator('.folder').filter({hasText:'Übernommen'})).toContainText('1')
  await status(d).click()
  await manual(d)
  await d.getByLabel('Geräte- oder Wiederherstellungscode').fill(invitation)
  await button(d,'Verbinden').click()
  const old=await d.getByLabel('Bisheriger Code').inputValue()
  await button(d,'Übernehmen').click()
  await connected(d)
  await expect(a.locator('.folder')).toHaveCount(3)
  assert.equal(releases,before)
  const e=await page()
  await expect(status(e)).toHaveText('Abgleich prüfen')
  await status(e).click()
  await manual(e)
  await e.getByLabel('Geräte- oder Wiederherstellungscode').fill(old)
  await button(e,'Verbinden').click()
  await connected(e)
  await button(e,'Fertig').click()
  await expect(e.locator('.ProseMirror')).toContainText('Eigener Bestand')
  await expect(e.locator('.folder')).toHaveCount(1)
  console.log('Mobile Kameraablehnung, manueller Beitritt und Rückkehr zum unveränderten Altbestand geprüft.')
  // The scanner may mount before the action that started it has finished.
  // The later approval must still trigger the join on every attempt.
  for(let i=0;i<3;i++) {
    await button(a,'Freigabe entziehen für Android').click()
    await button(a,'Freigabe entziehen').click()
    await expect(status(b)).toHaveText('Abgleich unterbrochen')
    await button(b,'Fertig').click()
    await status(b).click()
    await button(a,'Gerät hinzufügen').click()
    await scan(b,a)
    await button(a,'Zugriff erlauben').click()
    await connected(b)
    await button(a,'Fertig').click()
    await status(a).click()
    await expect(a.locator('.folder')).toHaveCount(3)
    await connected(c)
    console.log('Telefon nach Widerruf erneut per QR mit demselben Bestand verbunden.')
  }
  await button(a,'Freigabe entziehen für Browser').click()
  await button(a,'Freigabe entziehen').click()
  await expect(status(c)).toHaveText('Abgleich unterbrochen')
  await button(b,'Fertig').click()
  await status(b).click()
  await status(c).click()
  await button(b,'Gerät hinzufügen').click()
  await scan(c,b)
  await button(b,'Zugriff erlauben').click()
  await connected(c)
  await expect(c.locator('.folder')).toHaveCount(3)
  console.log('Computer nach Widerruf erneut per QR mit demselben Bestand verbunden.')
}

try {
  if(process.env.DEMENTIA_PAIR_TIMING) await timedPair()
  else if(process.env.DEMENTIA_PAIR_FRESH) await freshPair()
  else await existingPair()
} finally {
  await browser.close()
  api.close()
  api.closeAllConnections()
  await app.close()
  await cleanup()
}
