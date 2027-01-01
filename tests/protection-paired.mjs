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
const platform=process.env.DEMENTIA_IOS_TEST?'iPad':'Android'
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
    // On Apple devices, saving creates the slot. The subsequent read is the prompt.
    if(action==='save' && platform!=='Android') {slots.set(salt,data);return 'ok'}
    calls.push(reason)
    if(state.cancel) return ''
    if(action==='save') {slots.set(salt,data);return 'ok'}
    return slots.get(salt)??''
  }})
  await page.goto('http://localhost:4198')
  return {page,calls,state,slots}
}
try {
  const mac=await client('MacIntel'),peer=await client(platform)
  const a=mac.page,b=peer.page
  await configure(a,bucket.endpoint)
  await a.getByLabel('Gerätename',{exact:true}).fill(platform)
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
  await expect(row(a).locator('.lockIcon')).toHaveAttribute('data-state','closed')
  await expect(row(a)).toContainText('Vertrag 4553')
  await expect(row(b).locator('.lockIcon')).toHaveAttribute('data-state','closed',{timeout:8500})
  await expect(row(b)).toContainText('Vertrag 4553')
  await connected(b)
  peer.state.cancel=true
  await row(b).click()
  await expect.poll(()=>peer.calls.length).toBe(1)
  await expect(b.locator('dialog.lockDialog')).toHaveCount(0)
  await expect(b.getByLabel('Passwort',{exact:true})).toHaveCount(0)
  await expect(paper(b)).toHaveCount(0)
  assert.equal(peer.slots.size,0)
  peer.state.cancel=false
  peer.calls.length=0
  await row(b).click()
  await expect(paper(b)).toContainText('Vertrag 4553')
  assert.deepEqual(peer.calls,['Entsperren'])
  const local=await b.evaluate(()=>JSON.stringify(localStorage))
  for(const key of [...mac.slots.values(),...peer.slots.values()]) assert(!local.includes(key))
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
  await expect(row(b).locator('.lockIcon')).toHaveAttribute('data-state','closed',{timeout:8500})
  await expect(row(b)).toContainText('Vertrag 4553')
  await row(b).click()
  await expect(paper(b)).toContainText('Vertrag 4553')
  await menu(b,'Sperre entfernen …')
  await expect(b.locator('dialog')).toHaveCount(0)
  await connected(b)
  await expect.poll(()=>a.evaluate(async()=>(await window.nativeInvoke('load_records'))
    .some(r=>r.kind==='document' && !r.protection)),{timeout:10000}).toBe(true)
  await a.reload()
  await connected(a)
  await expect(row(a).locator('.lockIcon')).toHaveCount(0,{timeout:8500})
  await expect(row(a)).toContainText('Vertrag 4553')
  console.log('Mac → '+platform+', first unlock with one prompt, cancel, offline restart, protected trash, restore and remove lock OK')
  // The Mac has no usable sensor this time. The second device does not
  // need to know the Mac password to open the newly protected note.
  await button(a,'Listenoptionen').click()
  await a.getByRole('checkbox',{name:'Touch ID auf diesem Gerät'}).click()
  mac.state.hardware=false
  const password='Vertrag Test 82134'
  await menu(a,'Sperren')
  await a.getByLabel('Passwort',{exact:true}).fill(password)
  await a.getByLabel('Passwort wiederholen').fill(password)
  await button(a,'Sperren').click()
  await expect(row(b).locator('.lockIcon')).toHaveAttribute('data-state','closed',{timeout:8500})
  await expect(row(b)).toContainText('Vertrag 4553')
  await connected(b)
  peer.calls.length=0
  await row(b).click()
  await expect(paper(b)).toContainText('Vertrag 4553')
  assert.deepEqual(peer.calls,['Entsperren'])
  console.log('Password on Mac → biometric unlock on '+platform+' OK')

  // Both devices have opened both folder layers. A new note lock must
  // close the editor on the receiving device without closing either folder.
  mac.state.hardware=true
  await button(a,'Listenoptionen').click()
  await a.getByRole('checkbox',{name:'Touch ID auf diesem Gerät'}).click()
  const folder=(p,name)=>p.locator('.folders .folder').filter({hasText:name})
  const active=p=>p.locator('.folders .folder[aria-current="true"]')
  const closed=p=>p.locator('.folders .folder:has(.lockIcon[data-state=closed])')
  for(const [parent,name] of [['Notizen','Archiv'],['Archiv','Belege']]) {
    await folder(a,parent).click({button:'right'})
    await a.getByRole('menuitem',{name:'Neuer Unterordner …',exact:true}).click()
    await a.getByLabel('Ordnername').fill(name)
    await a.keyboard.press('Enter')
    await expect(active(a)).toContainText(name)
  }
  await button(a,'Neue Notiz').click()
  await a.keyboard.insertText('Quittung 839')
  await connected(a)
  await expect(folder(b,'Belege')).toBeVisible({timeout:8500})
  for(const name of ['Archiv','Belege']) {
    if(name==='Belege') {
      for(const p of [a,b]) await folder(p,name).click()
      await expect(paper(b)).toContainText('Quittung 839')
    }
    await folder(a,name).click({button:'right'})
    await a.getByRole('menuitem',{name:'Sperren',exact:true}).click()
    await expect(closed(a)).toContainText(name)
    await expect(closed(b)).toContainText(name,{timeout:8500})
    await connected(a)
    await connected(b)
    for(const p of [a,b]) {
      if(name==='Belege') {
        await expect(active(p)).toContainText('Belege')
        await expect(folder(p,'Archiv').locator('.lockIcon')).toHaveAttribute('data-state','open')
        await expect(paper(p)).toHaveCount(0)
      }
      await closed(p).click()
      await expect(active(p)).toContainText(name)
    }
  }
  for(const p of [a,b]) {
    await row(p).click()
    await expect(paper(p)).toContainText('Quittung 839')
  }
  await button(a,'Notizoptionen').click()
  await a.getByRole('menuitem',{name:'Notiz sperren',exact:true}).click()
  for(const p of [a,b]) {
    await expect(row(p).locator('.lockIcon')).toHaveAttribute('data-state','closed',{timeout:8500})
    await expect(row(p)).toContainText('Quittung 839')
    await expect(paper(p)).toHaveCount(0)
    await expect(active(p)).toContainText('Belege')
    await expect(closed(p)).toHaveCount(0)
  }
  await connected(b)
  peer.calls.length=0
  await row(b).click()
  await expect(paper(b)).toContainText('Quittung 839')
  assert.deepEqual(peer.calls,['Entsperren'])
  await b.setViewportSize({width:390,height:844})
  await button(b,'Notizoptionen').click()
  await b.getByRole('menuitem',{name:'Jetzt sperren',exact:true}).click()
  await expect(b.locator('.notes h1')).toContainText('Belege')
  await expect(row(b)).toBeInViewport()
  await expect(row(b).locator('.lockIcon')).toHaveAttribute('data-state','closed')
  await expect(row(b)).toContainText('Quittung 839')
  await expect(paper(b)).toHaveCount(0)
  console.log('Nested folders kept open on both devices, one approval to reopen the note OK')
  await button(b,'Ordner').click()
  for(const p of [a,b]) {
    const id=await active(p).getAttribute('data-item')
    await folder(p,'Belege').click({button:'right'})
    await p.getByRole('menuitem',{name:'Jetzt sperren',exact:true}).click()
    await expect(active(p)).toHaveAttribute('data-item',id)
    await expect(active(p)).toContainText('Belege')
    await expect(active(p)).toBeInViewport()
    await expect(folder(p,'Archiv').locator('.lockIcon')).toHaveAttribute('data-state','open')
    await expect(row(p)).toHaveCount(0)
  }
  console.log('Locked subfolder stays selected on Mac and '+platform+' OK')
  await folder(a,'Belege').click()
  await expect(row(a)).toContainText('Quittung 839')
  await folder(b,'Notizen').click()
  mac.calls.length=0
  await menu(a,'Verschieben …')
  await a.getByLabel('Zielordner').selectOption(await folder(a,'Notizen').getAttribute('data-item'))
  await button(a,'Verschieben').click()
  await expect(row(a)).toHaveCount(0)
  assert.deepEqual(mac.calls,[])
  const moved=row(b).filter({hasText:'Quittung 839'})
  await expect(moved.locator('.lockIcon')).toHaveAttribute('data-state','closed',{timeout:10000})
  await b.setViewportSize({width:1180,height:760})
  await connected(b)
  peer.calls.length=0
  await moved.click()
  await expect(paper(b)).toContainText('Quittung 839')
  assert.deepEqual(peer.calls,['Entsperren'])
  console.log('Moved out of two locked folders without opening the note, unlocked on '+platform+' OK')
} finally {
  await browser.close()
  await app.close()
  bucket.server.close()
  bucket.server.closeAllConnections()
}
