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
  await page.keyboard.press('Escape')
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
  await button(page,'Listenoptionen').click()
  await button(page,'Klein').click()
  const width=()=>page.locator('.attachment').first().evaluate(el=>el.getBoundingClientRect().width)
  expect(await width()).toBeLessThanOrEqual(145)
  await page.reload()
  await expect(page.locator('.attachment canvas')).toBeVisible()
  expect(await width()).toBeLessThanOrEqual(145)
  await button(page,'Neue Notiz').click()
  await page.keyboard.insertText('Zweite Notiz')
  await page.keyboard.press('Enter')
  await button(page,'Anhängen').click()
  const chooser=page.waitForEvent('filechooser')
  await page.getByText('Datei anhängen',{exact:true}).click()
  await (await chooser).setFiles({name,buffer:png,mimeType:'image/png'})
  await expect(page.locator('.attachment canvas')).toBeVisible()
  expect(await width()).toBeLessThanOrEqual(145)
  await button(page,'Listenoptionen').click()
  await button(page,'Groß').click()
  expect(await width()).toBeGreaterThan(145)
  await page.locator('.row').filter({hasText:'Reisebericht'}).click()
  await expect(page.locator('.attachment canvas')).toBeVisible()
  expect(await width()).toBeGreaterThan(145)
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

test('D-12 · Dateiablage am Datum fügt mehrere Originale am Tabellencursor ein',async({page})=>{
  await open(page)
  await button(page,'Neue Notiz').click()
  await page.keyboard.insertText('Anlagen')
  await button(page,'Tabelle einfügen').click()
  await page.keyboard.insertText('LinksRechts')
  for(let i=0;i<6;i++) await page.keyboard.press('ArrowLeft')
  const cell=page.locator('.tiptap td').first()
  const cards=cell.locator('.attachment')
  const files=[
    {name:'Messung.xyz',mimeType:'application/octet-stream',buffer:Buffer.from([0,255,42])},
    {name:'Zweite.txt',mimeType:'text/plain',buffer:Buffer.from('Zweite')},
  ]
  await page.locator('.page time').drop({files})
  await expect(cards).toHaveCount(2)
  await expect(cards).toContainText(['Messung.xyz','Zweite.txt'])
  await expect(page.locator('.fileDrop,.fileWait')).toHaveCount(0)
  await page.keyboard.insertText('!')
  expect(await cards.evaluateAll(els=>[els[0].previousSibling?.textContent,els[1].nextSibling?.textContent]))
    .toEqual(['Links','!Rechts'])
  await page.waitForFunction(()=>window.dispatchEvent(new Event('beforeunload',{cancelable:true})))
  await page.reload()
  await cards.first().click()
  const saved=await download(page,()=>button(page,'Original sichern').click())
  expect(saved).toEqual({name:files[0].name,buffer:files[0].buffer})
})

test('D-12 · Dateiablage über anderem Text und Abbruch lassen die Schreibposition bestehen',async({page})=>{
  await open(page)
  await button(page,'Neue Notiz').click()
  await page.keyboard.insertText('Titel')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Hier')
  const paper=page.locator('.page')
  await paper.evaluate(el=>{
    const data=new DataTransfer()
    data.items.add(new File(['A'],'A.txt'))
    el.dispatchEvent(Object.assign(new Event('dragover',{cancelable:true}),{dataTransfer:data}))
  })
  await expect(paper).toHaveClass(/fileDrop/)
  await paper.dispatchEvent('dragleave')
  await expect(paper).not.toHaveClass(/fileDrop/)
  await expect(page.locator('.attachment,.fileWait')).toHaveCount(0)
  await page.locator('.tiptap p').first().drop({files:['public/192x192.png','public/192x192.png']})
  await expect(page.locator('.tiptap p').last().locator('.attachment canvas')).toHaveCount(2)
  await button(page,'Rückgängig').click()
  await expect(page.locator('.attachment')).toHaveCount(0)
  await expect(page.locator('.tiptap p').last()).toHaveText('Hier')
})

test('D-12 · Nach dem Ablegen zwei große Bilder nacheinander öffnen',async({page})=>{
  await open(page)
  await button(page,'Neue Notiz').click()
  await page.keyboard.insertText('Bilder')
  await page.keyboard.press('Enter')
  await page.locator('.page time').drop({files:['Oben.png','Unten.png'].map(name=>
    ({name,mimeType:'image/png',buffer:png}))})
  const images=page.locator('.attachment.photo')
  await expect(images).toHaveCount(2)
  for(const image of await images.all()) {
    await image.evaluate(el=>el.scrollIntoView({block:'center'}))
    await image.click()
    await button(page,'Vorschau').click()
    await expect(page.locator('.viewerName')).toHaveText((await image.getAttribute('title'))!)
    await page.keyboard.press('Escape')
    await expect(page.locator('.attachmentViewer')).toHaveCount(0)
  }
})

test('D-12 · Dateiablage lässt Textbewegungen und Papierkorb in Ruhe',async({page})=>{
  await open(page)
  await button(page,'Neue Notiz').click()
  await page.keyboard.insertText('Archiv')
  const date=page.locator('.page time')
  const drag=()=>date.evaluate(el=>{
    const data=new DataTransfer()
    data.items.add('Auswahl','text/plain')
    const over=()=>el.dispatchEvent(Object.assign(new Event('dragover',{bubbles:true,cancelable:true}),{dataTransfer:data}))
    const text=over()
    data.items.add(new File(['A'],'A.txt'))
    const file=over()
    return [text,file,el.closest('.page')?.classList.contains('fileDrop')]
  })
  expect(await drag()).toEqual([true,false,true])
  await page.locator('.row').click({button:'right'})
  await page.getByRole('menuitem',{name:'In den Papierkorb'}).click()
  await button(page,'Ordner').click()
  await page.locator('.trash').click()
  await expect(page.locator('.restoreBar')).toBeVisible()
  expect(await drag()).toEqual([true,false,false])
  await date.drop({files:'public/192x192.png'})
  await expect(page.locator('.attachment,.fileWait')).toHaveCount(0)
  await expect(page.locator('.tiptap')).toHaveText('Archiv')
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
  await button(page,'Anhang umbenennen').click()
  await page.getByLabel('Anhang umbenennen').fill('Ergebnis.txt')
  await button(page,'Fertig').click()
  await expect(card).toContainText('Ergebnis.txt')
  await page.reload()
  await card.click()
  await button(page,'Entfernen').click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await page.getByRole('toolbar',{name:'Anhang entfernen?'}).getByRole('button',{name:'Entfernen'}).click()
  await expect(card).toHaveCount(0)
  await button(page,'Rückgängig').click()
  await card.click()
  const file=await download(page,()=>button(page,'Original sichern').click())
  expect(file.name).toBe('Ergebnis.txt')
  expect(file.buffer.toString()).toBe('Grüße')
})

test('D-12 · Audioaufnahme abbrechen oder als abspielbare Datei sichern',async({page,browserName})=>{
  test.skip(browserName!=='chromium','Synthetisches Testsignal für den Chromium-Recorder')
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{
      const context=new AudioContext()
      await context.resume()
      const sink=context.createMediaStreamDestination()
      const source=context.createOscillator()
      source.connect(sink)
      source.start()
      Object.assign(window,{captureTime:()=>context.currentTime})
      return sink.stream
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
  // Under load a silent, disconnected stream can produce a WebM header
  // without a single audio frame. Wait for recorded signal time.
  const started=await page.evaluate(()=>(window as any).captureTime())
  await expect.poll(()=>page.evaluate(()=>(window as any).captureTime())).toBeGreaterThan(started+0.65)
  await button(page,'Aufnahme beenden').click()
  await expect(page.locator('.row .thumbnail .audioPlay')).toBeVisible()
  await page.locator('.attachment .audioPlay').click({timeout:5000})
  await button(page,'Vorschau').click()
  await expect(page.locator('.fileDisplay audio')).toBeVisible()
  await expect.poll(()=>page.locator('.fileDisplay audio').evaluate(node=>(node as HTMLAudioElement).readyState)).toBeGreaterThan(1)
  expect((await download(page,()=>button(page,'Original sichern').click())).buffer.length).toBeGreaterThan(0)
})

test.describe('Mobile Anhangsvorschau',()=>{
  test.use({viewport:{width:375,height:720},hasTouch:true,isMobile:true})
  test('D-12 · großes Querformat in der Notiz und beim Öffnen, drehen und zurück',async({page})=>{
    await page.goto('/')
    await page.locator('.folder').tap()
    await button(page,'Neue Notiz').tap()
    await page.keyboard.insertText('Anlage')
    await page.keyboard.press('Enter')
    const bytes=await page.evaluate(()=>{
      const sample=document.createElement('canvas')
      sample.width=1600
      sample.height=900
      return sample.toDataURL('image/png').split(',')[1]
    })
    await button(page,'Anhängen').tap()
    const pick=page.waitForEvent('filechooser')
    await page.getByText('Datei anhängen',{exact:true}).tap()
    await (await pick).setFiles({name:'Bildschirmfoto mit einem sehr langen Dateinamen 2026-12-30 um 02.54.45.png',
      mimeType:'image/png',buffer:Buffer.from(bytes,'base64')})
    const inline=page.locator('.attachment canvas')
    const full=page.locator('.fileDisplay canvas')
    const bounds=async(locator:typeof inline)=>{
      const box=(await locator.boundingBox())!
      expect(box.width/box.height).toBeCloseTo(16/9,2)
      return box
    }
    await expect(inline).toBeVisible()
    const width=(await bounds(inline)).width
    expect(width).toBeGreaterThan(300)
    await inline.tap()
    await button(page,'Vorschau').tap()
    await expect(full).toBeVisible()
    await expect(page.locator('.attachmentViewer input')).toHaveCount(0)
    await expect.poll(async()=>(await bounds(full)).width).toBeCloseTo(375,0)
    await page.setViewportSize({width:915,height:412})
    await expect.poll(async()=>(await bounds(full)).height).toBeCloseTo(300,0)
    await expect(full).toBeInViewport({ratio:0.99})
    await page.goBack()
    await expect(page.locator('.attachmentViewer')).toHaveCount(0)
    await expect(inline).toBeVisible()
    const turned=await bounds(inline)
    expect(turned.width).toBeGreaterThan(width)
    expect(turned.height).toBeLessThan(270)
    await page.setViewportSize({width:375,height:720})
    await expect.poll(async()=>(await bounds(inline)).width).toBeCloseTo(width,0)
    await expect(page.locator('.ProseMirror')).not.toBeFocused()
  })
})

test('D-12 · Galerie behält die Auswahl bis zum Lesen und fügt nach einem kurzen Ausfall nur ein Bild ein',async({page})=>{
  await open(page)
  await button(page,'Neue Notiz').click()
  await page.keyboard.insertText('Reisebericht')
  await page.keyboard.press('Enter')
  await page.evaluate(size=>{
    const read=Blob.prototype.arrayBuffer
    const attempts:number[]=[]
    Object.assign(window,{attempts})
    Blob.prototype.arrayBuffer=async function() {
      if(this.size===size) {
        const input=document.querySelector<HTMLInputElement>('.attachTool input')!
        attempts.push(input.files!.length)
        if(attempts.length===1) throw new DOMException('test','NotReadableError')
        Blob.prototype.arrayBuffer=read
      }
      return read.call(this)
    }
  },png.length)
  await button(page,'Anhängen').click()
  const chooser=page.waitForEvent('filechooser')
  await page.getByRole('menuitem',{name:'Foto oder Video auswählen'}).click()
  await (await chooser).setFiles({name,buffer:png,mimeType:'image/png'})
  await expect(page.locator('.attachment canvas')).toBeVisible()
  expect(await page.evaluate(()=>(window as any).attempts)).toEqual([1,1])
  await expect(page.locator('.attachTool input')).toHaveValue('')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.attachment')).toHaveCount(1)
  await original(page)
})

test('D-12 · Dauerhafter Lesefehler lässt die Notiz unverändert und meldet keinen Speichermangel',async({page})=>{
  await open(page)
  await button(page,'Neue Notiz').click()
  await page.keyboard.insertText('Reisebericht')
  await page.evaluate(size=>{
    const read=Blob.prototype.arrayBuffer
    let tries=0
    Blob.prototype.arrayBuffer=async function() {
      if(this.size!==size) return read.call(this)
      document.body.dataset.tries=String(++tries)
      return new ArrayBuffer(size-1)
    }
  },png.length)
  await button(page,'Anhängen').click()
  const chooser=page.waitForEvent('filechooser')
  await page.getByRole('menuitem',{name:'Foto oder Video auswählen'}).click()
  await (await chooser).setFiles({name,buffer:png,mimeType:'image/png'})
  await expect(page.getByRole('alert')).toContainText('nicht gelesen')
  await expect(page.getByRole('alert')).not.toContainText('Speicher')
  await expect(page.locator('body')).toHaveAttribute('data-tries','2')
  await expect(page.locator('.attachment,.fileWait')).toHaveCount(0)
  await expect(page.locator('.attachTool input')).toHaveValue('')
  await expect(page.locator('.ProseMirror')).toHaveText('Reisebericht')
})

test('D-12 · Speicherfehler unterscheiden und dasselbe Foto in eine Tabellenzelle einfügen',async({page})=>{
  await page.addInitScript(()=>{
    const add=IDBObjectStore.prototype.add
    const failures=['UnknownError','QuotaExceededError']
    IDBObjectStore.prototype.add=function(value:unknown,key?:IDBValidKey) {
      if(this.name==='sync' && String(key).startsWith('media/') && failures.length) {
        throw new DOMException('test',failures.shift())
      }
      return add.call(this,value,key)
    }
  })
  await open(page)
  await button(page,'Neue Notiz').click()
  await page.keyboard.insertText('Reisebericht')
  await button(page,'Tabelle einfügen').click()
  const cell=page.locator('.ProseMirror td').first()
  await page.keyboard.insertText('Abfahrt')
  const insert=async()=>{
    await button(page,'Anhängen').click()
    const chooser=page.waitForEvent('filechooser')
    await page.getByRole('menuitem',{name:'Foto oder Video auswählen'}).click()
    await (await chooser).setFiles({name,buffer:png,mimeType:'image/png'})
  }
  for(const reason of ['lokalen Speicher','Nicht genügend Speicherplatz']) {
    await insert()
    await expect(page.getByRole('alert')).toContainText(reason)
    await expect(cell).toHaveText('Abfahrt')
    await expect(page.locator('.attachment,.fileWait')).toHaveCount(0)
    await button(page,'OK').click()
  }
  await insert()
  await expect(cell.locator('.attachment canvas')).toBeVisible()
  await page.reload()
  await expect(page.locator('.attachment')).toHaveCount(1)
  await expect(cell.locator('.attachment canvas')).toBeVisible()
  await expect(page.locator('.thumbnail canvas')).toBeVisible()
  await original(page)
})
