import {test,expect,type Page} from '@playwright/test'
import {startBucket,connected,configure} from './s3'
import {readFileSync} from 'node:fs'

const button=(p:Page,name:string)=>p.getByRole('button',{name,exact:true})
const png=readFileSync('public/192x192.png')
const name='Original-Kontrolle.png'
async function open(page:Page) {
  await page.goto('/')
  await button(page,'Neue Notiz').waitFor()
  await page.evaluate(async()=>{await navigator.serviceWorker.ready})
}
async function start(page:Page) {
  await open(page)
  await button(page,'Neue Notiz').click()
  await page.keyboard.insertText('Reisebericht')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Links')
  await button(page,'Anhängen').click()
  const chooser=page.waitForEvent('filechooser')
  await page.getByText('Datei anhängen',{exact:true}).click()
  await (await chooser).setFiles({name,buffer:png,mimeType:'image/png'})
  await expect(page.locator('.attachment canvas')).toBeVisible()
  await page.keyboard.insertText('Rechts')
  await expect(page.locator('.tiptap p').last()).toContainText('Rechts')
}
async function download(page:Page,action:()=>Promise<unknown>) {
  const wait=page.waitForEvent('download',{timeout:10000})
  await action()
  const file=await wait
  return {name:file.suggestedFilename(),buffer:readFileSync(await file.path())}
}
async function original(page:Page) {
  await page.locator('.attachment').first().click()
  const result=await download(page,()=>button(page,'Original sichern').click())
  expect(result.name).toBe(name)
  expect(result.buffer.equals(png)).toBe(true)
  await button(page,'Fertig').last().click()
}
async function options(page:Page,item:string) {
  await button(page,'Listenoptionen').click()
  await button(page,item+' …').click()
}
test('D-12 · Bild an der Einfügemarke, Miniatur, Original, verschlüsselt und offline',async({page,context})=>{
  await start(page)
  await expect(page.locator('.thumbnail canvas')).toBeVisible()
  expect(await page.locator('.tiptap p').last().evaluate(p=>[p.firstChild?.textContent,p.lastChild?.textContent])).toEqual(['Links','Rechts'])
  const stored=await page.evaluate(async()=>{
    const db=await new Promise<IDBDatabase>(resolve=>{const r=indexedDB.open('dementia');r.onsuccess=()=>resolve(r.result)})
    const read=(key:string)=>new Promise<Uint8Array[]>(resolve=>{
      const req=db.transaction(key).objectStore(key).getAll()
      req.onsuccess=()=>resolve(req.result.map(r=>r.bytes ?? r))
    })
    const data=[...await read('sync'),...await read('records')]
    db.close()
    return data.map(d=>new TextDecoder().decode(d)).join('')
  })
  expect(stored).not.toContain(name)
  expect(stored).not.toContain('IHDR')
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('.attachment canvas')).toBeVisible()
  await original(page)
  await page.locator('.attachment').click({button:'right'})
  await button(page,'Klein anzeigen').click()
  await expect(page.locator('.attachment.small')).toBeVisible()
  await page.reload()
  await expect(page.locator('.attachment.small')).toBeVisible()
})
test('D-13 · verschlüsselte Sicherung, falsches Passwort, beschädigter Teil, leeres Ziel und Original',async({page,browser})=>{
  await start(page)
  const s3=await startBucket()
  try {
    await configure(page,s3.endpoint)
    await button(page,'Fertig').click()
    await connected(page)
    const secret='Gesicherte Kopie 42'
    await options(page,'Sicherung erstellen')
    await page.getByLabel('Passwort',{exact:true}).fill(secret)
    await page.getByLabel('Passwort wiederholen').fill(secret)
    const file=await download(page,()=>button(page,'Sichern').click())
    expect(file.buffer.includes(name)).toBe(false)
    expect(file.buffer.includes('Reisebericht')).toBe(false)
    await options(page,'Sicherung wiederherstellen')
    await expect(page.getByRole('dialog')).toContainText('leeren')
    const target=await browser.newPage({locale:'de-DE'})
    await target.addInitScript(()=>localStorage.setItem('dementia.localOnly','1'))
    await open(target)
    await options(target,'Sicherung wiederherstellen')
    const input=target.locator('.backup input[type=file]')
    const source={...file,mimeType:'application/octet-stream'}
    await input.setInputFiles(source)
    await target.getByLabel('Passwort',{exact:true}).fill('ungültig')
    await button(target,'Prüfen').click()
    await expect(target.getByRole('alert')).toContainText('fehlgeschlagen')
    const bad=Buffer.from(file.buffer)
    bad[bad.length-1]^=1
    await input.setInputFiles({...source,buffer:bad})
    await target.getByLabel('Passwort',{exact:true}).fill(secret)
    await button(target,'Prüfen').click()
    await expect(target.getByRole('alert')).toContainText('fehlgeschlagen')
    await expect(target.locator('.row')).toHaveCount(0)
    await input.setInputFiles(source)
    await button(target,'Prüfen').click()
    await button(target,'Wiederherstellen').click()
    await expect(target.locator('.row')).toContainText('Reisebericht')
    await expect(target.locator('.tiptap')).toContainText('Rechts')
    await original(target)
    await target.close()
  } finally {s3.server.close();s3.server.closeAllConnections()}
})
test('D-13 · Markdown, PDF-Export und PDF-Vorschau ohne Netz',async({page,context})=>{
  await start(page)
  await context.setOffline(true)
  async function exportAs(format:string) {
    await button(page,'Notizoptionen').click()
    return download(page,()=>page.getByRole('menuitem',{name:'Als '+format+' exportieren'}).click())
  }
  const md=await exportAs('Markdown')
  expect(md.buffer.toString()).toContain('# Reisebericht')
  expect(md.buffer.toString()).toContain(png.toString('base64'))
  const pdf=await exportAs('PDF')
  expect(pdf.buffer.subarray(0,5).toString()).toBe('%PDF-')
  await page.locator('.attachTool input').setInputFiles({...pdf,mimeType:'application/pdf'})
  await expect(page.locator('.attachment.pdf canvas')).toBeVisible()
})

test('D-37 · erste unterstützte Sprache, Offline-Wechsel und unveränderter Notiztext',async({page,context})=>{
  await page.addInitScript(()=>{
    const lang=localStorage.getItem('test-language')
    Object.defineProperty(navigator,'languages',{value:lang?[lang]:['fr-FR','de-AT','en-GB']})
  })
  await open(page)
  await expect(page.locator('html')).toHaveAttribute('lang','de-AT')
  await button(page,'Neue Notiz').click()
  await page.keyboard.insertText('Notizen')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Heute')
  await page.evaluate(()=>localStorage.setItem('test-language','en-GB'))
  await context.setOffline(true)
  await page.reload()
  await expect(button(page,'New Note')).toBeVisible()
  await expect(page.getByRole('heading',{name:'Today'})).toBeVisible()
  await expect(page.locator('.row strong')).toHaveText('Notizen')
  await expect(page.locator('.tiptap')).toContainText('Heute')
  await button(page,'Note Options').click()
  await expect(page.getByRole('menuitem',{name:'Export as Markdown'})).toBeVisible()
  await page.evaluate(()=>localStorage.setItem('test-language','es-ES'))
  await page.reload()
  await expect(button(page,'Attach')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang','en')
})

test('D-12 · Datei ziehen, umbenennen, entfernen und rückgängig machen',async({page})=>{
  await open(page)
  await button(page,'Neue Notiz').click()
  await page.keyboard.insertText('Anlage')
  await page.keyboard.press('Enter')
  await page.locator('.tiptap p').last().evaluate(p=>{
    const data=new DataTransfer()
    data.items.add(new File(['Grüße'],'Beispiel.txt',{type:'text/plain'}))
    const {x,y}=p.getBoundingClientRect()
    const drop=new Event('drop',{bubbles:true,cancelable:true})
    Object.assign(drop,{dataTransfer:data,clientX:x+1,clientY:y+2})
    p.dispatchEvent(drop)
  })
  const card=page.locator('.attachment')
  await expect(card).toContainText('Beispiel.txt')
  await card.click()
  await page.getByLabel('Anhang umbenennen').fill('Ergebnis.txt')
  await button(page,'Fertig').click()
  await expect(card).toContainText('Ergebnis.txt')
  await page.reload()
  await card.click()
  await button(page,'Entfernen').click()
  await expect(card).toHaveCount(0)
  await button(page,'Rückgängig').click()
  await card.click()
  const file=await download(page,()=>button(page,'Original sichern').click())
  expect(file.name).toBe('Ergebnis.txt')
  expect(file.buffer.toString()).toBe('Grüße')
})

test('D-12 · Audioaufnahme abbrechen oder als abspielbare Datei sichern',async({page,browserName})=>{
  test.skip(browserName!=='chromium','Ein synthetischer stummer Audiostream für den Chromium-Recorder')
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{
      const context=new AudioContext()
      await context.resume()
      return context.createMediaStreamDestination().stream
    }}})
  })
  await open(page)
  await button(page,'Neue Notiz').click()
  const record=async()=>{
    await button(page,'Anhängen').click()
    await page.getByRole('menuitem',{name:'Audio aufnehmen'}).click()
    await button(page,'Aufnahme beenden').waitFor()
  }
  await record()
  await button(page,'Abbrechen').click()
  await expect(page.locator('.attachment')).toHaveCount(0)
  await record()
  await page.waitForTimeout(500)
  await button(page,'Aufnahme beenden').click()
  await page.locator('.attachment').click({timeout:5000})
  await expect(page.locator('.fileDisplay audio')).toBeVisible()
  expect((await download(page,()=>button(page,'Original sichern').click())).buffer.length).toBeGreaterThan(0)
})
