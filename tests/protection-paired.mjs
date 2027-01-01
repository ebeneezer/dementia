// Two real, isolated native disk stores and an S3 test bucket. Only user
// verification and platform detection are simulated at the IPC boundary.
import {native} from './native.mjs'
import {chromium,expect} from '@playwright/test'
import {preview,runnerImport} from 'vite'
import assert from 'node:assert/strict'
const {module:{startBucket,configure,connected}}=await runnerImport('./tests/s3.ts',{configFile:false})
const app=await preview({configFile:false,build:{outDir:process.env.DEMENTIA_TEST_DIST||'dist'},
  preview:{host:'localhost',port:4198,strictPort:true}})
const browser=await chromium.launch()
const bucket=await startBucket()
const button=(p,name)=>p.getByRole('button',{name,exact:true})
const row=p=>p.locator('.row')
const paper=p=>p.locator('.ProseMirror')
async function menu(p,name) {
  await row(p).click({button:'right'})
  await p.getByRole('menuitem',{name,exact:true}).click()
}
async function client(platform) {
  const page=await browser.newPage({locale:'de-DE'})
  page.setDefaultTimeout(7500)
  await page.addInitScript(platform=>{
    Object.defineProperty(navigator,'platform',{value:platform})
    if(platform==='Android') {
      window.DementiaFiles={postMessage:s=>{
        if(JSON.parse(s).op==='locale') queueMicrotask(()=>window.DementiaFiles.onmessage({data:'{"languages":["de-DE"]}'}))
      }}
      window.DementiaBiometry={postMessage:async s=>{
        const request=JSON.parse(s)
        const result=await window.nativeInvoke('biometric',request)
        window.DementiaBiometry.onmessage({data:JSON.stringify({result,token:request.token})})
      }}
    }
  },platform)
  const slots=new Map()
  const calls=[]
  const state={cancel:false,hardware:true}
  await native(page,{localOnly:true,biometric({action,salt,data,reason}) {
    if(action==='status') return !state.hardware?'':slots.has(salt)?'saved':'available'
    if(action==='delete') {slots.delete(salt);return 'ok'}
    calls.push(reason)
    if(state.cancel) return ''
    if(action==='save') {slots.set(salt,data);return 'ok'}
    return slots.get(salt)??''
  }})
  await page.goto('http://localhost:4198')
  return {page,calls,state,slots}
}
try {
  const mac=await client('MacIntel'),android=await client('Android')
  const a=mac.page,b=android.page
  await configure(a,bucket.endpoint)
  await a.getByLabel('Gerätename',{exact:true}).fill('Android')
  await button(a,'Gerät freigeben').click()
  const code=await a.getByLabel('Gerätecode',{exact:true}).inputValue()
  await button(a,'Fertig').click()
  await button(a,'Neue Notiz').click()
  await a.keyboard.insertText('Vertrag 4553')
  await connected(a)
  await configure(b,bucket.endpoint,code)
  await connected(b)
  await button(b,'Fertig').click()
  await expect(paper(b)).toContainText('Vertrag 4553')
  await menu(a,'Sperren')
  await expect(row(a)).toContainText('Gesperrte Notiz')
  await expect(row(b)).toContainText('Gesperrte Notiz',{timeout:8500})
  await connected(b)
  android.state.cancel=true
  await row(b).click()
  await expect.poll(()=>android.calls.length).toBe(1)
  await expect(b.locator('dialog.lockDialog')).toHaveCount(0)
  await expect(b.getByLabel('Passwort',{exact:true})).toHaveCount(0)
  await expect(paper(b)).toHaveCount(0)
  assert.equal(android.slots.size,0)
  android.state.cancel=false
  android.calls.length=0
  await row(b).click()
  await expect(paper(b)).toContainText('Vertrag 4553')
  assert.deepEqual(android.calls,['Entsperren'])
  const local=await b.evaluate(()=>JSON.stringify(localStorage))
  for(const key of [...mac.slots.values(),...android.slots.values()]) assert(!local.includes(key))
  const writes=bucket.state.conditional
  // Tauri loads the installed bundle from loopback even without a network.
  await b.route(bucket.endpoint+'/**',route=>route.abort('internetdisconnected'))
  await b.reload()
  await row(b).click()
  await expect(paper(b)).toContainText('Vertrag 4553')
  assert.equal(writes,bucket.state.conditional)
  await menu(b,'Jetzt sperren')
  await menu(b,'In den Papierkorb')
  await expect(row(b)).toHaveCount(0)
  await b.unroute(bucket.endpoint+'/**')
  await b.evaluate(()=>window.dispatchEvent(new Event('online')))
  await connected(b)
  await expect(row(a)).toHaveCount(0,{timeout:8500})
  await a.getByText('Papierkorb',{exact:true}).click()
  await row(a).click()
  await expect(paper(a)).toContainText('Vertrag 4553')
  await menu(a,'Jetzt sperren')
  await menu(a,'Wiederherstellen')
  await expect(row(b)).toContainText('Gesperrte Notiz',{timeout:8500})
  await row(b).click()
  await expect(paper(b)).toContainText('Vertrag 4553')
  await menu(b,'Sperre entfernen …')
  await expect(b.locator('dialog')).toHaveCount(0)
  await connected(b)
  await expect.poll(()=>a.evaluate(async()=>(await window.nativeInvoke('load_records'))
    .some(r=>r.kind==='document' && !r.protection)),{timeout:10000}).toBe(true)
  await a.reload()
  await connected(a)
  await expect(row(a)).toContainText('Vertrag 4553',{timeout:8500})
  console.log('Mac → Android, first unlock with one prompt, cancel, offline restart, protected trash, restore and remove lock OK')
  // The Mac has no usable sensor this time. The Android owner does not
  // need to know the Mac password to open the newly protected note.
  await button(a,'Listenoptionen').click()
  await a.getByRole('checkbox',{name:'Touch ID auf diesem Gerät'}).click()
  mac.state.hardware=false
  const password='Vertrag Test 82134'
  await menu(a,'Sperren')
  await a.getByLabel('Passwort',{exact:true}).fill(password)
  await a.getByLabel('Passwort wiederholen').fill(password)
  await button(a,'Sperren').click()
  await expect(row(b)).toContainText('Gesperrte Notiz',{timeout:8500})
  await connected(b)
  android.calls.length=0
  await row(b).click()
  await expect(paper(b)).toContainText('Vertrag 4553')
  assert.deepEqual(android.calls,['Entsperren'])
  console.log('Password on Mac → biometric unlock on Android OK')
} finally {
  await browser.close()
  await app.close()
  bucket.server.close()
  bucket.server.closeAllConnections()
}
