// Run against the sharing preview, never against a live issuer or bucket.
import {chromium,webkit,expect} from '@playwright/test'
import {build,preview} from 'vite'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {sharingFixture} from './sharing-service-fixture.mjs'
import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'

const tmp=process.env.DEMENTIA_TEST_DIST ? undefined : await mkdtemp(join(tmpdir(),'dementia-sharing-web-'))
if(tmp) {
  await build({build:{outDir:tmp,emptyOutDir:true}})
}
const fixture=await sharingFixture(undefined,0)
const port=5173
const app=await preview({configFile:false,build:{outDir:process.env.DEMENTIA_TEST_DIST??tmp},
  preview:{host:'localhost',port,strictPort:true}})
const browser=await (process.env.WEBKIT?webkit.launch({executablePath:process.env.WEBKIT_EXECUTABLE}):chromium.launch())
const origin='http://localhost:'+port
const calls=[],errors=[],offline=new Set()
let delayPart=true
const button=(p,name)=>p.getByRole('button',{name,exact:true})
const dialog=p=>p.locator('.shareDialog')
const editor=p=>dialog(p).locator('.ProseMirror')
const main=p=>p.locator('.editor .ProseMirror')
const close=async p=>{
  await expect(dialog(p)).toBeVisible()
  await p.mouse.click(2,2)
  await expect(dialog(p)).toHaveCount(0)
}
const ready=p=>expect(button(p,'Abgleich')).toHaveText('Abgeglichen',{timeout:14000})
const inbox=p=>p.locator('.folders .folder').filter({hasText:'Mit mir geteilt'}).click()
const show=async(p)=>{
  await p.locator('.editor .shareIcon').click()
  await expect(dialog(p)).toBeVisible()
}
const confirm=async(p,label)=>{
  await button(dialog(p),label).click()
  await expect(dialog(p)).toContainText('Bereits gesicherte Kopien')
  await button(dialog(p),label).click()
}
async function profile(index) {
  // Keep the recipient in the phone layout through acceptance, role changes and leaving.
  const page=await browser.newPage({locale:'de-DE',serviceWorkers:'block',
    ...(index===2?{viewport:{width:360,height:720}}:{})})
  page.setDefaultTimeout(10000)
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('https://**/*',async route=>{
    const req=route.request()
    const url=new URL(req.url())
    if(url.hostname!=='dementia.mraus.de' || offline.has(index)) return route.abort()
    const headers={'access-control-allow-origin':origin,'access-control-expose-headers':'ETag'}
    if(req.method()==='OPTIONS') return route.fulfill({status:204,headers:{...headers,
      'access-control-allow-methods':'GET,PUT,POST','access-control-allow-headers':'*'}})
    if(url.pathname==='/.dementia/v1/storage') {
      const data=req.postDataJSON()
      if(data.op==='share') {
        if(/Privater Titel|Abendessen|Marmelade|Geheimtext|D1\.|D3\./.test(req.postData())) errors.push('cleartext')
        calls.push([index,data.action,data.id])
        if(index===2 && data.action==='get' && delayPart) {
          // A note may arrive before the first block of the original.
          delayPart=false
          return route.fulfill({status:404,headers,contentType:'application/json',body:'{}'})
        }
      }
      const result=await fetch(fixture.url,{method:'POST',headers:{'Content-Type':'application/json',
        Origin:origin,'x-forwarded-for':'192.0.2.'+index},body:req.postData()})
      if(!result.ok) console.error(index,data.op,data.action,result.status)
      return route.fulfill({status:result.status,headers,contentType:'application/json',body:await result.text()})
    }
    const root=url.origin+url.pathname
    if(!fixture.config.buckets.includes(url.pathname.split('/')[1])) return route.abort()
    if(url.searchParams.has('list-type')) {
      const prefix=root+'/'+url.searchParams.get('prefix')
      const contents=[]
      for(const [key,response] of fixture.files) if(key.startsWith(prefix)) {
        const length=response.bytes.length
        contents.push('<Contents><Key>'+key.slice(root.length+1)+'</Key><Size>'+length+
          '</Size><ETag>'+response.etag+'</ETag></Contents>')
      }
      return route.fulfill({headers,contentType:'application/xml',body:
        '<ListBucketResult><IsTruncated>false</IsTruncated>'+contents.join('')+'</ListBucketResult>'})
    }
    const current=fixture.files.get(root)
    if(req.method()==='PUT') {
      if(current?req.headers()['if-match']!==current.etag:req.headers()['if-none-match']!=='*')
        return route.fulfill({headers,status:412})
      const etag='"'+randomBytes(16).toString('hex')+'"'
      fixture.files.set(root,{bytes:req.postDataBuffer(),etag})
      return route.fulfill({headers:{...headers,etag},status:200})
    }
    if(!current) return route.fulfill({headers,status:404})
    return route.fulfill({headers:{...headers,etag:current.etag},body:current.bytes})
  })
  await page.goto(origin)
  if(index===2) {
    // A brand new recipient should not have to create a private note first.
    await expect(button(page,'Abgleich')).toHaveText('Bereit')
    return page
  }
  await button(page,'Ordner').click()
  await button(page,'Ordnerleiste fixieren').click()
  await button(page,'Neue Notiz').click()
  await page.keyboard.insertText('Privater Titel '+index)
  await ready(page)
  return page
}
async function contact(p) {
  await inbox(p)
  const field=p.getByLabel('Mein Kontaktcode',{exact:true})
  await expect(field).toHaveValue(/^D3\./)
  const value=await field.inputValue()
  await close(p)
  return value
}
async function invite(p,code,edit=false) {
  await button(p,'Person einladen').click()
  await p.getByLabel('Kontaktcode',{exact:true}).fill(code)
  const permission=dialog(p).locator('form select')
  await expect(permission).toHaveValue('view')
  if(edit) await permission.selectOption('edit')
  await button(p,'Einladen').click()
  await expect(dialog(p).locator('form')).toHaveCount(0,{timeout:8000})
}
async function accept(p) {
  await inbox(p)
  const invitation=dialog(p).getByRole('button',{name:/Annehmen/})
  await expect(invitation).toBeVisible({timeout:9000})
  await expect(dialog(p)).not.toContainText('Abendessen')
  await invitation.click()
}
try {
  const a=await profile(1),b=await profile(2),c=await profile(3)
  const reader=await contact(b),writer=await contact(c)
  await button(a,'Neue Notiz').click()
  await a.keyboard.insertText('Abendessen')
  await a.keyboard.press('Enter')
  await a.keyboard.insertText('Marmelade')
  await a.locator('.editor .page').drop({files:'public/192x192.png'})
  await expect(main(a).locator('.attachment canvas')).toBeVisible()
  await ready(a)
  await show(a)
  await invite(a,reader)
  await invite(a,writer,true)
  await close(a)
  await accept(b)
  await expect(editor(b)).toContainText('Marmelade')
  await expect(editor(b)).toHaveAttribute('contenteditable','false')
  await expect(editor(b).locator('.attachment canvas')).toBeVisible({timeout:10000})
  assert.equal(delayPart,false)
  await editor(b).locator('.attachment').click()
  const tools=b.locator('.shareDialog .attachmentTools')
  await expect(tools.locator('button')).toHaveCount(3)
  await button(tools,'Verkleinern').click()
  await expect(b.locator('.attachmentViewer')).toHaveCount(0)
  await button(tools,'Vergrößern').click()
  await button(tools,'Vorschau').click()
  const viewer=b.locator('.fileDialog')
  await expect(viewer.locator('canvas')).toBeVisible()
  await expect(button(viewer,'Entfernen')).toHaveCount(0)
  await expect(button(viewer,'Anhang umbenennen')).toHaveCount(0)
  await button(viewer,'Fertig').click()
  await expect(viewer).toHaveCount(0)
  await expect(dialog(b)).not.toContainText('Privater Titel')
  await accept(c)
  await expect(editor(c)).toHaveAttribute('contenteditable','true')
  const first=editor(c).locator('p').first()
  await first.click({position:{x:1,y:12}})
  await expect.poll(()=>first.evaluate(p=>p.contains(getSelection().anchorNode) && getSelection().anchorOffset===0)).toBe(true)
  await c.keyboard.insertText('Unser ')
  await expect(main(a)).toContainText('Unser Abendessen',{timeout:14000})
  await expect(editor(b)).toContainText('Unser Abendessen',{timeout:14000})
  await expect(dialog(c).getByText('Änderungen ausstehend')).toHaveCount(0)
  // Change independent paragraphs while the guest is offline.
  offline.add(3)
  await c.context().setOffline(true)
  await first.click({position:{x:1,y:12}})
  await c.keyboard.insertText('Heute ')
  await main(a).locator('p').nth(1).click({position:{x:1,y:12}})
  await a.keyboard.insertText('Brot und ')
  await expect(editor(b)).toContainText('Brot und Marmelade',{timeout:14000})
  offline.delete(3)
  await c.context().setOffline(false)
  await expect(main(a)).toContainText('Heute Unser Abendessen',{timeout:14000})
  await expect(editor(c)).toContainText('Brot und Marmelade',{timeout:14000})
  await expect(editor(b)).toContainText('Heute Unser Abendessen',{timeout:14000})
  await first.click({position:{x:1,y:12}})
  console.log('Original, delayed attachment, read-only and concurrent edits passed')
  await show(a)
  const recipient=dialog(a).locator('section').filter({hasText:writer.split('.')[1].slice(0,8)})
  offline.add(3)
  await c.context().setOffline(true)
  await c.keyboard.insertText('Geheimtext')
  await expect(editor(c)).toContainText('Geheimtext')
  const before=calls.filter(([index,action])=>index===3 && action==='write').length
  await recipient.getByRole('button',{name:'Zugriff entziehen'}).click()
  await button(dialog(a),'Zugriff entziehen').click()
  await expect(recipient).toHaveCount(0)
  await expect(editor(c)).toContainText('Geheimtext')
  offline.delete(3)
  await c.context().setOffline(false)
  await expect(editor(c)).toHaveCount(0,{timeout:10000})
  await expect(dialog(c)).not.toContainText('Abendessen')
  assert.equal(calls.filter(([index,action])=>index===3 && action==='write').length,before)
  await c.reload()
  await ready(c)
  await inbox(c)
  await expect(dialog(c)).not.toContainText('Abendessen')
  await close(c)
  await expect(editor(b)).toContainText('Unser Abendessen')
  await confirm(a,'Nicht mehr teilen')
  await expect(editor(b)).toHaveCount(0,{timeout:10000})
  await close(a)
  await expect(main(a)).toContainText('Unser Abendessen')
  await expect(main(a)).not.toContainText('Geheimtext')
  assert.deepEqual(errors,[])
  console.log('Offline revoke, cleanup on reconnect, independent access and stop sharing passed')
  await close(b)
  await button(a,'Neuer Ordner').click()
  await a.getByRole('dialog').getByRole('textbox').fill('Reisen')
  await button(a,'OK').click()
  const folder=a.locator('.folders .folder').filter({hasText:'Reisen'})
  await folder.click({button:'right'})
  await a.getByRole('menuitem',{name:'Neuer Unterordner …'}).click()
  await a.locator('.folders').getByLabel('Ordnername').fill('Süden')
  await a.keyboard.press('Enter')
  await button(a,'Neue Notiz').click()
  await a.keyboard.insertText('Koffer')
  await ready(a)
  await folder.click({button:'right'})
  await a.getByRole('menuitem',{name:'Ordner teilen'}).click()
  await invite(a,reader)
  await invite(a,writer)
  await dialog(a).locator('section').filter({hasText:writer.split('.')[1].slice(0,8)})
    .getByRole('button',{name:'Einladung widerrufen'}).click()
  await button(dialog(a),'Einladung widerrufen').click()
  await expect(dialog(a)).not.toContainText(writer.split('.')[1].slice(0,8))
  await close(a)
  await accept(b)
  await expect(dialog(b)).toContainText('Süden')
  await expect(dialog(b)).toContainText('Koffer')
  await expect(dialog(b)).not.toContainText('Abendessen')
  await button(a,'Neue Notiz').click()
  await a.keyboard.insertText('Bordkarte')
  await ready(a)
  await expect(dialog(b)).toContainText('Bordkarte',{timeout:10000})
  await a.locator('.row').filter({hasText:'Koffer'}).click({button:'right'})
  await a.getByRole('menuitem',{name:'Verschieben …'}).click()
  await a.getByLabel('Zielordner').selectOption({label:'Notizen'})
  await button(a,'Verschieben').click()
  await expect(dialog(b)).not.toContainText('Koffer',{timeout:10000})
  await a.locator('.folders .folder').filter({hasText:'Notizen'}).click()
  const moveBack=async()=>{
    await a.locator('.row').filter({hasText:'Koffer'}).click({button:'right'})
    await a.getByRole('menuitem',{name:'Verschieben …'}).click()
    await a.getByLabel('Zielordner').selectOption({label:'Reisen'})
    await button(a,'Verschieben').click()
    await expect(a.getByRole('dialog')).toContainText('weitere Personen')
  }
  await moveBack()
  await button(a,'Abbrechen').click()
  await expect(a.locator('.row').filter({hasText:'Koffer'})).toHaveCount(1)
  await moveBack()
  await button(a,'Verschieben').click()
  await expect(dialog(b)).toContainText('Koffer',{timeout:10000})
  await a.locator('.folders .folder').filter({hasText:'Süden'}).click()
  await a.locator('.row').filter({hasText:'Bordkarte'}).click()
  await dialog(b).getByRole('searchbox').fill('Bord')
  await expect(dialog(b)).not.toContainText('Koffer')
  await show(a)
  await button(a,'Geteilt über · Reisen').click()
  await dialog(a).getByRole('combobox').selectOption('edit')
  await expect(dialog(b).locator('header')).toContainText('Bearbeiten',{timeout:9000})
  await button(b,'Bordkarte').click()
  await expect(editor(b)).toHaveAttribute('contenteditable','true')
  await dialog(a).getByRole('combobox').selectOption('view')
  await expect(editor(b)).toHaveAttribute('contenteditable','false',{timeout:9000})
  await confirm(b,'Freigabe verlassen')
  await expect(editor(b)).toHaveCount(0)
  await expect(dialog(a)).not.toContainText(reader.split('.')[1].slice(0,8),{timeout:10000})
  assert.deepEqual(errors,[])
  console.log('Folders, inheritance, moves, additions, search, role changes, cancellation and leaving passed')
} catch(error) {
  for(const p of browser.contexts().flatMap(c=>c.pages())) {
    console.error((await p.locator('body').innerText()).slice(-400).replace(/D3\.[a-z0-9.-]+/ig,'D3.***'))
  }
  console.error(errors,calls.slice(-12).map(row=>row.slice(0,2)))
  throw error
} finally {
  await browser.close()
  await app.close()
  await fixture.close()
  if(tmp) await rm(tmp,{recursive:true,force:true})
}
