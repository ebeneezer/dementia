// Two independent native Rust vaults, simulated desktop WebViews, S3 and
// Microsoft Graph. No account, external requests or installed Office required.
import {batch,checkBatch} from './onenote-batch.mjs'
import {native} from './native.mjs'
import {chromium,webkit,expect} from '@playwright/test'
import {preview,runnerImport} from 'vite'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'

const {module:{startBucket,configure,connected}}=await runnerImport('./tests/s3.ts',{configFile:false})
const app=await preview({configFile:false,build:{outDir:process.env.DEMENTIA_TEST_DIST||'dist'},
  preview:{host:'localhost',port:4195,strictPort:true}})
const browser=await chromium.launch()
const bucket=await startBucket()
const activity=[]
bucket.server.prependListener('request',req=>{
  if(req.method==='GET') activity.push(req.url.includes('list-type=')?'list':'get')
  if(req.method==='PUT') activity.push('put')
})
const report=()=>Object.fromEntries(['list','get','put'].map(k=>[k,activity.filter(x=>x===k).length]))
const button=(p,name)=>p.getByRole('button',{name,exact:true})
const records=p=>p.evaluate(()=>window.nativeInvoke('load_records'))
const notes=async p=>(await records(p)).filter(e=>e.kind==='document')
const paper=p=>p.locator('.ProseMirror')
const folder=(p,name)=>p.locator('.folders .folder').filter({hasText:name})
const graph='https://graph.microsoft.com/v1.0/me/onenote/'
const image=readFileSync('public/192x192.png')
const log=[],outside=[],errors=[]
let missing=true,delay=false,broken=false,more=false
let localFile=process.argv[2]
const inspect=(...args)=>execFileSync((process.env.CARGO_TARGET_DIR||'target')+'/debug/examples/inspect',args)
const original=localFile && readFileSync(localFile)

async function client(platform,files=[localFile],engine=browser) {
  const page=await engine.newPage({locale:'de-DE'})
  page.setDefaultTimeout(7500)
  page.on('pageerror',err=>errors.push(err.message))
  await page.addInitScript(platform=>Object.defineProperty(navigator,'platform',{value:platform}),platform)
  await native(page,{localOnly:true})
  await page.exposeFunction('sourceInvoke',(cmd,file,index)=>{
    if(cmd==='onenote_open') return files.map(f=>f.split('/').pop())
    if(cmd==='onenote_read') return JSON.parse(inspect(files[file]))
    if(cmd==='onenote_resource') return inspect(files[file],String(index)).toString('base64')
  })
  await page.addInitScript(()=>{
    // Bind only the source commands. Storage, encryption and sync are real.
    document.addEventListener('DOMContentLoaded',()=>{
      const bridge=window.__TAURI_INTERNALS__,invoke=bridge.invoke
      bridge.invoke=async(cmd,args)=>{
        if(!cmd.startsWith('onenote_')) return invoke(cmd,args)
        if(cmd==='onenote_login') return 'fixture-token'
        const value=await window.sourceInvoke(cmd,args?.file,args?.index)
        return cmd==='onenote_resource'?Uint8Array.from(atob(value),c=>c.charCodeAt(0)).buffer:value
      }
    })
  })
  await page.route(/^https:/,async route=>{
    const request=route.request(),url=request.url()
    if(!url.startsWith(graph)) {outside.push(url);return route.abort()}
    assert.equal(request.method(),'GET')
    assert.equal(request.headers().authorization,'Bearer fixture-token')
    const path=url.slice(graph.length)
    log.push(path)
    const json=(value,next)=>route.fulfill({json:{value,'@odata.nextLink':next}})
    const html=body=>route.fulfill({body,contentType:'text/html'})
    const parentNotebook={id:'book',displayName:'Projekte'}
    const info=id=>({id,title:'Seite '+id,lastModifiedDateTime:'2024-07-12T10:00:00Z'})
    if(path==='sections') return json([{id:'s',displayName:'Reisekosten',parentNotebook,parentSectionGroup:{id:'g'}}],
      broken?'https://unsafe.invalid/s':graph+'sections?$skip=1')
    if(path==='sections?$skip=1') return json([{id:'unselected',displayName:'Privat',parentNotebook}])
    if(path==='sectionGroups') return json([{id:'g',displayName:'Berlin',parentNotebook}])
    if(path==='sections/s/pages') return json([info('A')],graph+'sections/s/pages?$skip=1')
    if(path==='sections/s/pages?$skip=1') return json([info('B'),info('B'),...(more?[info('C')]:[])])
    if(path.startsWith('pages/A/content')) return html('<html><head><title>Seite A</title></head><body>'+
      '<div style="position:absolute"><p><b>Flug 4571</b></p><p data-tag="to-do:completed">Koffer</p>'+
      '<table><tr><td>Berlin</td><td>Hamburg</td></tr><tr><td>35 €</td></tr></table>'+
      '<script>window.pwned=1</script><iframe src="https://unsafe.invalid/frame"></iframe></div></body></html>')
    if(path.startsWith('pages/B/content')) return html('--bound\r\nContent-Type: text/html\r\n\r\n'+
      '<p>Beleg<img src="https://unsafe.invalid/pixel" data-fullres-src="'+graph+'resources/image/$value" data-fullres-src-type="image/jpeg"></p>'+
      '<object data="'+graph+'resources/pdf/$value" data-attachment="Beleg.pdf" type="application/pdf"/><p>Ende</p>'+
      '\r\n--bound\r\nContent-Type: application/inkml+xml\r\n\r\n<ink><trace>0 0,1 1</trace></ink>\r\n--bound--')
    if(path.startsWith('pages/C/content')) return html('<p>Später ergänzt</p>')
    if(path==='resources/image/$value') return route.fulfill({body:image,contentType:'application/octet-stream'})
    if(path==='resources/pdf/$value') {
      if(delay) await new Promise(resolve=>setTimeout(resolve,1500))
      if(missing) return route.fulfill({status:404})
      return route.fulfill({body:'%PDF-1.4 test',contentType:'application/pdf'})
    }
    throw Error('Unexpected request '+path)
  })
  await page.goto('http://localhost:4195/')
  return page
}
async function start(p,online=true) {
  await button(p,'Listenoptionen').click()
  await button(p,'Notizen importieren …').click()
  if(!online) return p.getByRole('button',{name:/Dateien öffnen/}).click()
  await expect(button(p,'Bei Microsoft anmelden')).toBeVisible()
  const id=p.getByLabel('Microsoft-Anwendungs-ID')
  if(await id.count()) await id.fill('11111111-2222-4333-8444-555555555555')
  await button(p,'Bei Microsoft anmelden').click()
}
async function select(p) {
  await start(p)
  await p.getByRole('checkbox',{name:/Reisekosten/}).check()
  await button(p,'Vorschau').click()
  await expect(p.getByLabel('Zielordner')).toBeVisible()
}
const done=p=>button(p,'Fertig').click()
const result=p=>p.getByRole('dialog',{name:'Importergebnis'})
const destination=p=>p.getByLabel('Zielordner')
let a
try {
  a=await client('Win32')
  const encoders=[]
  a.on('worker',worker=>{if(worker.url().includes('ink.worker')) encoders.push(worker.url())})
  const b=await client('MacIntel')
  await configure(a,bucket.endpoint)
  await a.getByLabel('Gerätename',{exact:true}).fill('Mac')
  await button(a,'Gerät freigeben').click()
  const code=await a.getByLabel('Gerätecode',{exact:true}).inputValue()
  await done(a)
  await configure(b,bucket.endpoint,code)
  await connected(b)
  await done(b)
  await connected(a)
  // Exclude the short burst of polling after authorizing a peer.
  await a.waitForTimeout(9000)
  activity.length=0
  await a.waitForTimeout(6100)
  console.log('Idle 6.1 s, two devices',report())
  assert.equal(log.length,0)
  assert(!activity.includes('put'))
  assert.equal(await a.evaluate(()=>performance.getEntriesByType('resource').some(r=>r.name.includes('ImportDialog'))),false)
  broken=true
  await start(a)
  await expect(a.locator('dialog [role=alert]')).toBeVisible()
  await button(a,'Abbrechen').click()
  broken=false
  await select(a)
  await a.getByLabel('Ordnername').fill('Notizen')
  await expect(button(a,'Importieren')).toBeDisabled()
  await expect(a.locator('dialog')).toContainText('Ordnername bereits vergeben.')
  await button(a,'Abbrechen').click()
  assert.equal((await records(a)).length,1)
  activity.length=0
  log.length=0
  const started=Date.now()
  await select(a)
  const modal=a.locator('dialog')
  await expect(modal).toContainText('2 Notizen')
  await expect(modal).toContainText('Handschrift prüfen')
  await expect(modal).toContainText('Freie Anordnung vereinfacht')
  await expect(modal).toContainText('Beleg.pdf')
  await expect(destination(a)).toHaveValue('new')
  await expect(a.getByLabel('Ordnername')).toHaveValue('OneNote')
  assert.equal((await records(a)).length,1)
  assert.equal(log.filter(u=>u.includes('resources')).length,0)
  await a.getByLabel('Ordnername').fill('Umzug')
  await button(a,'Importieren').click()
  await expect(result(a)).toContainText('Anhang fehlt · Beleg.pdf')
  assert.equal((await notes(a)).length,1)
  missing=false
  await button(a,'Erneut versuchen').click()
  await expect(result(a)).toContainText('Übernommen 2')
  await done(a)
  const elapsed=Date.now()-started
  const items=await records(a),docs=await notes(a)
  assert.equal(docs.length,2)
  assert.equal(items.length,7)
  const chain=[]
  let parent=docs[0].folder
  while(parent) {
    const folder=items.find(r=>r.id===parent)
    chain.unshift(folder.name)
    parent=folder.parent
  }
  assert.deepEqual(chain,['Umzug','Projekte','Berlin','Reisekosten'])
  const first=docs.find(d=>d.blocks[0].runs[0].text==='Seite A')
  assert.equal(first.modified,Date.parse('2024-07-12T10:00:00Z'))
  assert.deepEqual(first.blocks[1].runs,[{text:'Flug 4571',marks:['bold']}])
  assert.equal(first.blocks[2].checked,true)
  assert.equal(first.blocks[3].rows[1].length,2)
  const second=docs.find(d=>d!==first)
  assert.equal(second.version,3)
  assert.equal(second.blocks[1].runs[1].file.size,image.byteLength)
  assert.equal(second.blocks[1].runs[1].file.mime,'image/png')
  assert.equal(second.blocks[1].runs[1].file.name,'Image.png')
  assert.equal(second.blocks.at(-2).runs[0].file.mime,'image/png')
  assert.equal(second.blocks.at(-1).runs[0].file.name,'OneNote.inkml')
  assert.equal(encoders.length,1)
  assert.equal(log.filter(x=>x.startsWith('resources/image')).length,1)
  await connected(a)
  await expect.poll(async()=> (await notes(b)).length,{timeout:15000}).toBe(2)
  console.log('First import with retry',elapsed,'ms, including sync',Date.now()-started,'ms',report(),log)
  await folder(b,'Reisekosten').click()
  await b.locator('.row').filter({hasText:'Seite A'}).click()
  await expect(paper(b).locator('table')).toHaveCount(1)
  await paper(b).locator('td').first().click()
  await b.keyboard.press('End')
  await b.keyboard.insertText(' West')
  await connected(b)
  await expect.poll(async()=>JSON.stringify(await notes(a)),{timeout:10000}).toContain('Berlin West')
  await a.reload()
  await connected(a)
  const before=await records(a)
  log.length=0
  activity.length=0
  const repeated=Date.now()
  await select(a)
  await expect(modal).toContainText('Andere Fassung behalten')
  await expect(modal).toContainText('Übersprungen 2')
  await expect(destination(a).locator('option:checked')).toHaveText('Umzug')
  await done(a)
  assert.deepEqual(await records(a),before)
  assert.equal(log.filter(u=>u.includes('content')||u.includes('resources')).length,0)
  console.log('Repeat',Date.now()-repeated,'ms',report(),log)
  assert(!activity.includes('put'))
  assert.equal(encoders.length,1)
  more=true
  await select(a)
  await destination(a).selectOption({label:'Notizen'})
  await button(a,'Importieren').click()
  await expect(result(a)).toContainText('Übernommen 1')
  await done(a)
  const moved=await records(a)
  assert.equal((await notes(a)).length,3)
  const book=moved.find(d=>d.name==='Projekte' && d.parent===moved.find(f=>f.name==='Notizen').id)
  assert(book)
  assert.equal(moved.find(n=>n.id===first.id).folder,first.folder)
  await connected(a)
  for(const {bytes} of bucket.objects.values()) {
    for(const text of ['Umzug','Flug 4571','Berlin West','Beleg.pdf','fixture-token']) assert(!bytes.includes(text))
  }
  assert(!await a.evaluate(()=>JSON.stringify(localStorage).includes('fixture-token')))
  assert.equal(await a.evaluate(()=>window.pwned),undefined)
  const c=await client('Win32')
  delay=true
  more=false
  await select(c)
  await destination(c).selectOption('top')
  const startCount=log.length
  await button(c,'Importieren').click()
  await expect.poll(()=>log.slice(startCount).includes('resources/pdf/$value')).toBe(true)
  await button(c,'Abbrechen').click()
  await expect(result(c)).toContainText('Übernommen 1')
  await done(c)
  await c.reload()
  // WebViews without transferable canvases still need to keep the drawing.
  await c.evaluate(()=>Object.defineProperty(window,'OffscreenCanvas',{value:undefined}))
  delay=false
  await select(c)
  await expect(destination(c)).toHaveValue('top')
  await button(c,'Importieren').click()
  await expect(result(c)).toContainText('Übernommen 1')
  await done(c)
  assert.equal((await notes(c)).length,2)
  assert.equal((await records(c)).length,6)
  assert.equal((await notes(c)).find(n=>n.id===second.id).blocks.at(-2).runs[0].file.mime,'image/png')
  await c.locator('.row').filter({hasText:'Seite B'}).click({button:'right'})
  await c.getByRole('menuitem',{name:'In den Papierkorb'}).click()
  await c.locator('.trash').click()
  await c.locator('.row').click({button:'right'})
  await c.getByRole('menuitem',{name:'Endgültig löschen'}).click()
  await button(c,'Endgültig löschen').click()
  await expect(c.locator('.row')).toHaveCount(0)
  const protectedId=(await records(c)).find(f=>f.name==='Notizen').id
  await button(c,'Listenoptionen').click()
  await c.getByRole('checkbox',{name:/auf diesem Gerät/}).click()
  await folder(c,'Notizen').click({button:'right'})
  await c.getByRole('menuitem',{name:'Sperren',exact:true}).click()
  await c.getByLabel('Passwort',{exact:true}).fill('Privater Ordner 371')
  await c.getByLabel('Passwort wiederholen').fill('Privater Ordner 371')
  await button(c,'Sperren').click()
  await expect(c.locator('dialog')).toHaveCount(0)
  await c.reload()
  log.length=0
  await select(c)
  await expect(c.locator('dialog')).toContainText('Gelöscht · übersprungen')
  await expect(destination(c).locator('option[value="'+protectedId+'"]')).toHaveCount(0)
  await done(c)
  assert.equal((await notes(c)).length,1)
  assert.equal(log.filter(u=>u.includes('content')||u.includes('resources')).length,0)
  console.log('Root selection, duplicate IDs, resume, second-device edit and encryption OK')
  if(localFile) {
    const d=await client('Win32')
    await start(d,false)
    await expect(d.locator('dialog')).toContainText('Test Page')
    await button(d,'Importieren').click()
    await expect(result(d)).toContainText('Übernommen 1')
    await done(d)
    await expect(paper(d).locator('table')).toHaveCount(2)
    await expect(paper(d).locator('[role=checkbox]')).toHaveCount(2)
    await expect(paper(d).locator('.attachment canvas')).toHaveCount(2)
    await d.reload()
    await start(d,false)
    await expect(d.locator('dialog')).toContainText('Bereits vorhanden')
    await done(d)
    assert.deepEqual(readFileSync(localFile),original)
    assert.equal((await notes(d)).length,1)
    // A folder created for an unrelated source must not silently become
    // the destination just because its display name is OneNote.
    await select(d)
    await expect(destination(d)).toHaveValue('new')
    await expect(d.getByLabel('Ordnername')).toHaveValue('OneNote 2')
    await destination(d).selectOption({label:'OneNote › New Section 1'})
    await button(d,'Importieren').click()
    await expect(result(d)).toContainText('Übernommen 2')
    await done(d)
    const entries=await records(d)
    const section=entries.find(item=>item.name==='New Section 1')
    assert.equal(entries.find(item=>item.name==='Projekte').parent,section.id)
    assert(!entries.some(item=>item.name==='OneNote 2'))
    assert.equal((await notes(d)).length,3)
    console.log('Native sample with tables, image and checklist OK')
  }
  if(process.env.ONENOTE_BATCH) {
    const e=await client('Win32',batch(process.env.ONENOTE_BATCH))
    await checkBatch(e,()=>start(e,false),()=>records(e))
    if(process.env.WEBKIT_EXECUTABLE) {
      const mac=await webkit.launch({executablePath:process.env.WEBKIT_EXECUTABLE})
      try {
        const f=await client('MacIntel',batch(process.env.ONENOTE_BATCH),mac)
        await checkBatch(f,()=>start(f,false),()=>records(f))
      } finally {await mac.close()}
    }
  }
  assert.deepEqual(outside,[])
  assert.deepEqual(errors,[])
} catch(e) {
  console.error(await a?.locator('body').innerText({timeout:2000}).catch(()=>''),log,errors)
  throw e
} finally {
  await browser.close()
  app.httpServer.close()
  bucket.server.close()
}
