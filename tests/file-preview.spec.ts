import {test,expect,type Page} from '@playwright/test'
import type {Editor} from '@tiptap/core'
import {readFileSync} from 'node:fs'
import make from 'pdfmake/build/pdfmake.js'
import fonts from 'pdfmake/build/vfs_fonts.js'
import type {ContentText} from 'pdfmake/interfaces'

const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true})
const file=(name:string,text:string|Buffer,mimeType='application/octet-stream')=>
  ({name,mimeType,buffer:typeof text==='string'?Buffer.from(text):text})
async function attach(page:Page,files:ReturnType<typeof file>[],mobile=false) {
  await page.goto('/')
  if(mobile) await page.locator('.folder').first().click()
  await button(page,'Neue Notiz').click()
  await page.keyboard.insertText('Prüfprotokoll')
  await page.keyboard.press('Enter')
  await page.evaluate(async()=>{await navigator.serviceWorker.ready})
  await button(page,'Anhängen').click()
  const chooser=page.waitForEvent('filechooser')
  await page.getByRole('menuitem',{name:'Datei anhängen'}).click()
  await (await chooser).setFiles(files)
  await expect(page.locator('.attachment')).toHaveCount(files.length)
}
async function saveOriginal(page:Page) {
  const download=page.waitForEvent('download')
  await button(page,'Original sichern').click()
  return readFileSync(await (await download).path())
}
async function documentFile() {
  const content=Array.from({length:6},(_,i):ContentText=>({
    text:'Seite '+(i+1),pageBreak:i>0?'before':undefined,pageOrientation:i===1?'landscape':'portrait',
  }))
  const pdf=make.createPdf({
    pageSize:{width:420,height:600},content,
    background:page=>({canvas:[{type:'rect',x:0,y:0,w:380,h:380,color:page%2?'#ff0000':'#0000ff'}]}),
  },undefined,undefined,fonts)
  return file('Scan.PDF',await new Promise<Buffer>(resolve=>pdf.getBuffer(resolve)))
}

test('D-12 · langer TXT-Bericht bleibt offline vollständig, scrollbar und als Klartext auswählbar',async({page,context})=>{
  const report='<img src=x onerror="document.body.id=1"><script>document.body.id=2</script>\n'+
    'Größe\t1.234\tSicherung vollständig\n'.repeat(2400)+'Letzte Zeile'
  const source=file('Integritätsbericht-20261213.TXT',report)
  await attach(page,[source])
  await page.waitForFunction(()=>window.dispatchEvent(new Event('beforeunload',{cancelable:true})))
  await context.setOffline(true)
  await page.reload()
  await page.locator('.attachment').click()
  await button(page,'Vorschau').click()
  const stage=page.locator('.fileDisplay')
  const text=stage.locator('pre')
  await expect(text).toBeVisible()
  expect(await text.textContent()).toBe(report)
  await expect(stage.locator('img,script,iframe,object')).toHaveCount(0)
  await expect(page.locator('body')).toHaveJSProperty('id','')
  const first=await text.evaluate(e=>{
    const range=document.createRange()
    range.setStart(e.firstChild!,0)
    range.setEnd(e.firstChild!,20)
    const {x,y,width,height}=range.getBoundingClientRect()
    return {x,y:y+height/2,width}
  })
  await page.mouse.move(first.x,first.y)
  await page.mouse.down()
  await page.mouse.move(first.x+first.width,first.y,{steps:5})
  await page.mouse.up()
  expect(await page.evaluate(()=>getSelection()?.toString())).toContain('img src')
  await stage.hover()
  await page.mouse.wheel(0,600)
  await expect.poll(()=>stage.evaluate(e=>e.scrollTop)).toBeGreaterThan(0)
  await stage.press('End')
  await expect.poll(()=>stage.evaluate(e=>e.scrollHeight-e.clientHeight-e.scrollTop)).toBeLessThan(2)
  await stage.press('Control+a')
  expect(await page.evaluate(()=>getSelection()?.toString().trim())).toBe(report)
  expect((await saveOriginal(page)).equals(source.buffer)).toBe(true)
})

test('D-12 · Textformate, falscher MIME-Typ, UTF-16 und alte Berichte',async({page})=>{
  const samples=[
    file('Beispiel.txt','Klartext','application/pdf'),
    file('Protokoll.log',Buffer.from('\ufeffGrüße','utf16le')),
    file('Tabelle.csv',Buffer.from('Größe,7','latin1')),
    file('Hinweis.md','**Klartext**'),file('Daten.json','{"x":42}'),
    file('Dokument.xml','<tag>Inhalt</tag>','application/xml'),
    file('Start.py','print("Test")'),file('README','Sichtbar'),
    file('Webseite.html','<script>throw 1</script>','text/html'),
    file('leer.txt',''),
  ]
  await attach(page,samples)
  for(const [index,entry] of samples.entries()) {
    await page.locator('.attachment').nth(index).click()
    await button(page,'Vorschau').click()
    const text=page.locator('.fileDisplay pre')
    await expect(text).toHaveText(index===1?'Grüße':index===2?'Größe,7':entry.buffer.toString() || 'Leere Datei.')
    await expect(text.locator('*')).toHaveCount(0)
    await page.mouse.click(2,2)
  }
})

test('D-12 · PDF offline durchscrollen, blättern und zoomen, Seiten außerhalb des Ausschnitts freigeben',async({page,context})=>{
  const errors:Error[]=[]
  page.on('pageerror',error=>errors.push(error))
  await attach(page,[await documentFile()])
  await expect(page.locator('.attachment.pdf')).toContainText('6 Seiten')
  await context.setOffline(true)
  await page.locator('.attachment').click()
  await button(page,'Vorschau').click()
  const stage=page.locator('.fileDisplay')
  const canvas=(n:number)=>stage.locator('[data-page="'+n+'"] canvas')
  const color=async(n:number)=>canvas(n).evaluate(c=>
    Array.from((c as HTMLCanvasElement).getContext('2d')!.getImageData(10,10,1,1).data))
  const pages=page.locator('.viewerPages')
  await expect(pages).toContainText('1 / 6')
  expect(await color(1)).toEqual([255,0,0,255])
  const width=(await canvas(1).boundingBox())!.width
  await stage.hover()
  await page.mouse.wheel(0,1100)
  await expect(pages).toContainText('2 / 6')
  expect(await color(2)).toEqual([0,0,255,255])
  await button(page,'Nächste Seite').click()
  await expect(pages).toContainText('3 / 6')
  await expect(canvas(3)).toBeInViewport()
  await expect(canvas(1)).toHaveCount(0)
  await button(page,'Vergrößern').click()
  await expect.poll(async()=>(await canvas(3).boundingBox())!.width).toBeGreaterThan(width*1.4)
  const left=await stage.evaluate(e=>e.scrollLeft)
  expect(left).toBeGreaterThan(0)
  await stage.hover()
  await page.mouse.down()
  await page.mouse.move(660,380,{steps:5})
  await page.mouse.up()
  await expect.poll(()=>stage.evaluate(e=>e.scrollLeft)).toBeLessThan(left)
  await button(page,'Ansicht zurücksetzen').click()
  await expect.poll(async()=>(await canvas(3).boundingBox())!.width).toBeCloseTo(width,0)
  await stage.press('End')
  await expect(pages).toContainText('6 / 6')
  await expect(canvas(6)).toBeInViewport()
  expect(await color(6)).toEqual([0,0,255,255])
  await expect(button(page,'Nächste Seite')).toBeDisabled()
  await button(page,'Vorherige Seite').click()
  await expect(pages).toContainText('5 / 6')
  await page.mouse.click(2,2)
  await page.locator('.attachment').click()
  await button(page,'Vorschau').click()
  await expect(pages).toContainText('1 / 6')
  await page.mouse.click(2,2)
  expect(errors).toEqual([])
})

test('D-12 · Bild ohne Dateiendung und Typ bleibt offline sichtbar, Text bleibt Text',async({page,context})=>{
  const png=readFileSync('public/192x192.png')
  await attach(page,[file('Anlage',png),file('README','Beschreibung ohne Dateiendung')])
  await expect(page.locator('.attachment.photo canvas')).toBeVisible()
  await page.waitForFunction(()=>window.dispatchEvent(new Event('beforeunload',{cancelable:true})))
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('.thumbnail canvas')).toBeVisible()
  await page.locator('.attachment.photo').click()
  await button(page,'Vorschau').click()
  await expect(page.locator('.fileDisplay[data-preview=photo] canvas')).toBeVisible()
  expect((await saveOriginal(page)).equals(png)).toBe(true)
  await page.keyboard.press('Escape')
  await page.locator('.attachment').last().click()
  await button(page,'Vorschau').click()
  await expect(page.locator('.fileDisplay pre')).toHaveText('Beschreibung ohne Dateiendung')
})

test('D-12 · Bildsignatur hat Vorrang vor falscher Endung und falschem Medientyp',async({page})=>{
  const png=readFileSync('public/192x192.png')
  await attach(page,[file('Bild.txt',png,'text/plain'),file('Bild.pdf',png,'application/pdf')])
  await expect(page.locator('.attachment.photo canvas')).toHaveCount(2)
  await page.locator('.attachment[aria-label="Bild.pdf"]').click()
  await button(page,'Vorschau').click()
  await expect(page.locator('.fileDisplay[data-preview=photo] canvas')).toBeVisible()
})

test('D-12 · Suche zeigt ältere OneNote-Bilder ohne Typ und Endung auch nach Neustart',async({page})=>{
  const png=readFileSync('public/192x192.png')
  await attach(page,[file('Anlage',png),file('Beispiel.conf','[Beispiel]'),file('Bild.png',png,'image/png')])
  // Recreate the descriptor written by older imports, keeping the encrypted bytes.
  await page.locator('.tiptap').evaluate(el=>{
    const {state,view}=(el as HTMLElement & {editor:Editor}).editor
    const tr=state.tr
    state.doc.descendants((node,pos)=>{
      if(node.type.name==='attachment' && node.attrs.file.name==='Anlage')
        tr.setNodeMarkup(pos,undefined,{file:{...node.attrs.file,mime:'application/octet-stream'}})
    })
    view.dispatch(tr)
  })
  await page.waitForFunction(()=>window.dispatchEvent(new Event('beforeunload',{cancelable:true})))
  await page.reload()
  await page.getByRole('searchbox',{name:'Notizen durchsuchen'}).fill('prüf')
  await expect(page.locator('.tiptap .match')).toHaveText('Prüf')
  await expect(page.locator('.attachment.photo canvas')).toHaveCount(2)
  await expect(page.locator('.attachment').nth(1)).toContainText('Beispiel.conf')
  await expect(page.locator('.thumbnail canvas')).toBeVisible()
  await page.locator('.attachment[aria-label="Anlage"]').click()
  await button(page,'Vorschau').click()
  await expect(page.locator('.fileDisplay[data-preview=photo] canvas')).toBeVisible()
})

test('D-12 · Gelber Auswahlrahmen wechselt vom Bild zur Dateikarte',async({page})=>{
  await page.emulateMedia({colorScheme:'dark'})
  await attach(page,[file('Bild.png',readFileSync('public/192x192.png'),'image/png'),file('Bericht.txt','Text')])
  const image=page.locator('.attachment.photo')
  const report=page.locator('.attachment[aria-label="Bericht.txt"]')
  for(const item of [image,report]) {
    await item.click()
    await expect(page.locator('.attachmentViewer')).toHaveCount(0)
    await expect(page.locator('.attachmentTools')).toBeVisible()
    await expect(item).toHaveCSS('outline-style','solid')
    await expect(item).toHaveCSS('outline-color','rgb(245, 188, 0)')
  }
  await expect(image).toHaveCSS('outline-style','none')
})

test('D-12 · Web übergibt das unveränderte JPEG beim ersten Klick direkt an den Browser',async({page})=>{
  await page.addInitScript(()=>{
    let click=false,checked:File|undefined
    document.addEventListener('click',()=>{click=true},true)
    window.addEventListener('click',()=>{click=false})
    Object.defineProperties(navigator,{
      canShare:{value:({files:[f]}:{files:File[]})=>{checked=f;return f.size>0}},
      share:{value:async({files:[f]}:{files:File[]})=>{
        if(click && checked===f && f.name==='processed-12345.jpeg' && f.type==='image/jpeg')
          document.body.dataset.jpeg=btoa(String.fromCharCode(...new Uint8Array(await f.arrayBuffer())))
      }},
    })
  })
  const data=await page.evaluate(()=>document.createElement('canvas').toDataURL('image/jpeg').split(',')[1])
  await attach(page,[file('processed-12345',Buffer.from(data,'base64'))])
  await page.locator('.attachment.photo').click()
  await page.locator('.attachmentTools').getByRole('button',{name:'Teilen',exact:true}).click({delay:180})
  await expect(page.locator('body')).toHaveAttribute('data-jpeg',data)
  await expect(page.locator('.attachmentHint')).toHaveCount(0)
})

test('D-12 · Web teilt ein Bild ohne Endung nach erneuter Aktivierung ohne zweiten Lesezugriff',async({page})=>{
  await page.addInitScript(()=>{
    let first:File|undefined,click=false
    document.addEventListener('click',()=>{click=true},true)
    window.addEventListener('click',()=>{click=false})
    Object.defineProperties(navigator,{
      canShare:{value:({files:[f]}:{files:File[]})=>f.size>0 && f.name==='Beleg.png' && f.type==='image/png'},
      share:{value:async({files:[f]}:{files:File[]})=>{
        if(!first) {first=f;throw new DOMException('Gesture required','NotAllowedError')}
        if(click && first===f) document.body.dataset.shared=String(f.size)
      }},
    })
  })
  const bytes=readFileSync('public/192x192.png')
  await attach(page,[file('Beleg',bytes)])
  await expect(page.locator('.thumbnail canvas')).toBeVisible()
  await page.locator('.attachment.photo').click()
  await page.evaluate(()=>{
    const get=IDBObjectStore.prototype.get
    IDBObjectStore.prototype.get=function(key) {
      if(String(key).startsWith('media/')) document.body.dataset.reads=String(Number(document.body.dataset.reads||0)+1)
      return get.call(this,key)
    }
  })
  const tools=page.locator('.attachmentTools')
  const share=tools.getByRole('button',{name:'Teilen',exact:true})
  const start=await tools.boundingBox()
  await share.click()
  await expect(page.locator('.attachmentHint')).toHaveText('Erneut „Teilen“ wählen.')
  expect(await tools.boundingBox()).toEqual(start)
  await share.click()
  await expect(page.locator('body')).toHaveAttribute('data-shared',String(bytes.length))
  await expect(page.locator('body')).toHaveAttribute('data-reads','1')
  await expect(page.locator('.attachmentHint')).toHaveCount(0)
  await expect(page.locator('.attachment')).toHaveAttribute('aria-label','Beleg')
})

test('D-12 · Web behält die Symbolleiste bei Ablehnung und Abbruch am Bildrand',async({page})=>{
  await page.addInitScript(()=>{
    let attempt=0
    Object.defineProperties(navigator,{
      canShare:{value:({files:[f]}:{files:File[]})=>f.size>0 && ++attempt!==3},
      share:{value:async()=>{
        document.body.dataset.attempt=String(attempt)
        throw new DOMException('Test',attempt<=2?'NotAllowedError':'AbortError')
      }},
    })
  })
  const bytes=readFileSync('public/192x192.png')
  await attach(page,[file('Beispiel.png',bytes,'image/png')])
  await page.locator('.attachment.photo').click()
  const tools=page.locator('.attachmentTools')
  const share=tools.getByRole('button',{name:'Teilen',exact:true})
  const hint=page.locator('.attachmentHint')
  const start=await tools.boundingBox()
  const width=()=>page.locator('.editor .page').evaluate(p=>p.scrollWidth)
  const initialWidth=await width()
  const downloads:string[]=[]
  page.on('download',d=>downloads.push(d.suggestedFilename()))
  await share.click()
  await expect(hint).toHaveAttribute('role','status')
  for(let n=0;n<2;n++) {
    await share.click()
    await expect(hint).toHaveAttribute('role','alert')
    await expect(hint).toBeInViewport({ratio:0.99})
    expect(await tools.boundingBox()).toEqual(start)
    expect(await width()).toBe(initialWidth)
    await expect(tools).toHaveText('')
    await expect(page.locator('body')).toHaveAttribute('data-attempt','2')
  }
  await share.click()
  await expect(page.locator('body')).toHaveAttribute('data-attempt','4')
  await expect(hint).toHaveCount(0)
  expect(downloads).toEqual([])
  expect(await saveOriginal(page)).toEqual(bytes)
})

test('D-12 · Direktzoom betrifft nur das markierte Bild und bleibt ohne Dialog und Dateiabruf',async({page,context})=>{
  await page.addInitScript(()=>localStorage.setItem('attachmentSize','small'))
  const png=readFileSync('public/192x192.png')
  await attach(page,[file('Links.png',png,'image/png'),file('Rechts.png',png,'image/png')])
  const images=page.locator('.attachment.photo')
  const left=images.first(),right=images.last()
  await expect(images).toHaveCount(2)
  await expect(page.locator('.thumbnail canvas')).toBeVisible()
  await context.setOffline(true)
  const widths=()=>images.evaluateAll(items=>items.map(el=>el.clientWidth))
  const initial=await widths()
  expect(initial.every(width=>width<=145)).toBe(true)
  const original=await left.locator('canvas').elementHandle()
  await page.evaluate(()=>{
    const get=IDBObjectStore.prototype.get
    IDBObjectStore.prototype.get=function(key) {
      if(String(key).startsWith('media/')) document.body.dataset.reread='true'
      return get.call(this,key)
    }
  })
  await left.click()
  const tools=page.locator('.attachmentTools')
  const zoomIn=tools.getByRole('button',{name:'Vergrößern'})
  await zoomIn.click()
  await expect(left).toHaveClass(/ProseMirror-selectednode/)
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect.poll(async()=>(await widths())[0]).toBeGreaterThan(300)
  expect((await widths())[1]).toBe(initial[1])
  await expect(tools).toBeInViewport({ratio:0.99})
  await page.keyboard.press('Escape')
  await right.click()
  await expect(zoomIn).toBeVisible()
  await left.click()
  await button(page,'Verkleinern').press('Enter')
  await expect.poll(widths).toEqual(initial)
  await expect(zoomIn).toBeVisible()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  expect(await original.evaluate(canvas=>canvas.isConnected)).toBe(true)
  await expect(page.locator('body')).not.toHaveAttribute('data-reread','true')
  expect(await page.evaluate(()=>localStorage.getItem('attachmentSize'))).toBe('small')
  await zoomIn.click()
  await button(page,'Listenoptionen').click()
  await button(page,'Klein').click()
  await expect.poll(widths).toEqual(initial)
})

test('D-12 · Symbolleiste folgt dem Bildrand, Drehen erhält das Original auch offline',async({page,context})=>{
  const data=await page.evaluate(()=>{
    const canvas=document.createElement('canvas')
    canvas.width=350
    canvas.height=220
    const ctx=canvas.getContext('2d')!
    ctx.fillStyle='#267b96'
    ctx.fillRect(0,0,350,220)
    ctx.fillStyle='#ff9800'
    ctx.fillRect(0,0,80,40)
    return canvas.toDataURL().split(',')[1]
  })
  const bytes=Buffer.from(data,'base64')
  await attach(page,[file('Reise.png',bytes,'image/png')])
  const image=page.locator('.attachment.photo')
  const canvas=image.locator('canvas')
  const tools=page.getByRole('toolbar',{name:'Anhang',exact:true})
  await expect(page.locator('.thumbnail canvas')).toBeVisible()
  await expect(canvas).toBeVisible()
  await page.evaluate(()=>{
    const get=IDBObjectStore.prototype.get
    IDBObjectStore.prototype.get=function(key) {
      if(String(key).startsWith('media/')) document.body.dataset.reread='true'
      return get.call(this,key)
    }
  })
  await image.click()
  await expect(tools).toBeVisible()
  await expect(tools).toHaveText('')
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  const box=(await image.boundingBox())!,bar=(await tools.boundingBox())!
  expect(box.x+box.width-bar.x-bar.width).toBeCloseTo(8,0)
  expect(bar.y).toBeGreaterThan(box.y)
  expect(bar.height).toBeGreaterThan(bar.width*3)
  await button(page,'Drehen').click()
  await expect(canvas).toHaveJSProperty('width',220)
  await expect(canvas).toHaveJSProperty('height',350)
  await expect(image).toHaveClass(/ProseMirror-selectednode/)
  const orange=()=>canvas.evaluate(c=>Array.from((c as HTMLCanvasElement).getContext('2d')!.getImageData(210,10,1,1).data))
  expect(await orange()).toEqual([255,152,0,255])
  for(const width of [350,220,350,220]) {
    await button(page,'Drehen').click()
    await expect(canvas).toHaveJSProperty('width',width)
  }
  expect(await orange()).toEqual([255,152,0,255])
  await expect(page.locator('body')).not.toHaveAttribute('data-reread','true')
  await button(page,'Rückgängig').click()
  await expect(canvas).toHaveJSProperty('width',350)
  await button(page,'Wiederholen').click()
  await expect(canvas).toHaveJSProperty('width',220)
  await page.waitForFunction(()=>window.dispatchEvent(new Event('beforeunload',{cancelable:true})))
  await context.setOffline(true)
  await page.reload()
  await expect(canvas).toHaveJSProperty('height',350)
  expect(await orange()).toEqual([255,152,0,255])
  await image.click()
  expect((await saveOriginal(page)).equals(bytes)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(tools).toHaveCount(0)
  await expect(image).not.toHaveClass(/ProseMirror-selectednode/)
})

test('D-12 · Dateikarte verschiebt die Leiste beim Scrollen und schließt sie beim Tippen in Text',async({page})=>{
  await attach(page,[file('Erste.txt','Start'),file('Zweite.txt','Ende')])
  const card=page.locator('.attachment').first()
  const tools=page.locator('.attachmentTools')
  // End can scroll the whole document on macOS. Put real paragraphs on
  // both sides so neither the card nor its tools reach a viewport edge.
  await page.locator('.tiptap').evaluate(el=>{
    const {state,view}=(el as HTMLElement & {editor:Editor}).editor
    const blank=()=>Array.from({length:24},()=>state.schema.nodes.paragraph.create())
    view.dispatch(state.tr.insert(state.doc.content.size,blank()).insert(state.doc.firstChild!.nodeSize,blank()))
  })
  await card.evaluate(el=>el.scrollIntoView({block:'center'}))
  await card.click()
  await expect(tools).toBeVisible()
  await expect(button(page,'Drehen')).toHaveCount(0)
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  const box=(await card.boundingBox())!,bar=(await tools.boundingBox())!
  expect(bar.x-box.x-box.width).toBeCloseTo(8,0)
  expect(Math.abs((bar.y+bar.height/2)-(box.y+box.height/2))).toBeLessThan(2)
  const scroll=await page.locator('.editor .page').evaluate(p=>{
    const before=p.scrollTop
    p.scrollTop+=55
    return p.scrollTop-before
  })
  expect(scroll).toBeCloseTo(55,0)
  await expect.poll(async()=>Math.abs((await card.boundingBox())!.y-box.y+scroll)).toBeLessThan(2)
  await expect.poll(async()=>Math.abs((await tools.boundingBox())!.y-bar.y+scroll)).toBeLessThan(2)
  await button(page,'Entfernen').click()
  await button(page,'Abbrechen').click()
  await expect(card).toHaveText(/Erste.txt/)
  await page.locator('.tiptap p').filter({hasText:'Prüfprotokoll'}).click()
  await expect(tools).toHaveCount(0)
  await expect(card).not.toHaveClass(/ProseMirror-selectednode/)
})

test('D-12 · PDF am Objekt drehen und bei Bedarf in der Vorschau lesen',async({page})=>{
  await attach(page,[await documentFile()])
  await page.locator('.attachment.pdf').click()
  await button(page,'Drehen').click()
  const canvas=page.locator('.attachment.pdf canvas')
  await expect.poll(()=>canvas.evaluate(c=>c.clientWidth/c.clientHeight)).toBeCloseTo(600/420,1)
  await button(page,'Vorschau').click()
  const first=page.locator('.pdfPage canvas').first()
  await expect.poll(()=>first.evaluate(c=>c.clientWidth/c.clientHeight)).toBeCloseTo(600/420,1)
  await expect(page.locator('.attachmentViewer')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.attachmentTools')).toBeVisible()
})

test('D-12 · Bild lässt sich weiterhin mit Doppelklick und Tastatur vergrößern',async({page})=>{
  await attach(page,[file('Bild.png',readFileSync('public/192x192.png'),'image/png')])
  await page.locator('.attachment.photo').click()
  await button(page,'Vorschau').click()
  const stage=page.locator('.fileDisplay')
  const image=stage.locator('canvas')
  await expect(image).toBeVisible()
  const width=async()=>(await image.boundingBox())!.width
  const initial=await width()
  await stage.dblclick()
  await expect.poll(width).toBeCloseTo(initial*2,0)
  await stage.press('0')
  await expect.poll(width).toBeCloseTo(initial,0)
  await stage.press('=')
  await expect.poll(width).toBeCloseTo(initial*1.5,0)
  await button(page,'Ansicht zurücksetzen').click()
  await expect.poll(width).toBeCloseTo(initial,0)
})

test('D-12 · Audio zeigt in Notiz und Liste das Wiedergabesymbol auch offline ohne Decoder',async({page,context})=>{
  await page.addInitScript(()=>{HTMLMediaElement.prototype.canPlayType=()=>''})
  await attach(page,[file('Aufnahme.webm','Ton','audio/webm'),file('Interview.MP3','Ton'),file('Bericht.txt','Text')])
  await expect(page.locator('.attachment .audioPlay')).toHaveCount(2)
  await expect(page.locator('.attachment').last().locator('b')).toHaveText('TXT')
  await context.setOffline(true)
  await page.reload()
  for(const [selector,size] of [['.attachment','38px'],['.row .thumbnail','20px']]) {
    const icon=page.locator(selector+' .audioPlay').first()
    await expect(icon).toBeVisible()
    await expect(icon).toHaveCSS('width',size)
    expect(await icon.evaluate(el=>getComputedStyle(el,'::after').clipPath)).toMatch(/^polygon/)
  }
  await expect(page.locator('.attachment').first()).toContainText('Aufnahme.webm')
  await expect(page.locator('audio,video')).toHaveCount(0)
})

test('D-12 · Binärdateien, defektes PDF und Medien ohne Decoder lassen sich unverändert sichern',async({page})=>{
  await page.addInitScript(()=>{HTMLMediaElement.prototype.canPlayType=()=>''})
  const samples=[file('Messung.bin',Buffer.from([0,255,10])),file('kaputt.pdf','%PDF-1.6\ninvalid'),
    file('Ton.wav','RIFF','audio/wav'),file('Film.webm',Buffer.from([26,69,223,163]),'video/webm')]
  await attach(page,samples)
  for(const [index,source] of samples.entries()) {
    await page.locator('.attachment').nth(index).click()
    await button(page,'Vorschau').click()
    await expect(page.getByRole('alert')).toContainText('Keine Vorschau')
    const download=page.waitForEvent('download')
    await button(page,'Auf Gerät sichern').click()
    expect(readFileSync(await (await download).path()).equals(source.buffer)).toBe(true)
    await page.mouse.click(2,2)
  }
})

test('D-12 · Abbruch während des Ladens lässt die nächste Datei unverändert',async({page})=>{
  await attach(page,[file('Lang.txt','A'.repeat(90_000)),file('Kurz.txt','Zweiter Bericht')])
  await page.evaluate(()=>{
    const read=File.prototype.arrayBuffer
    File.prototype.arrayBuffer=async function() {
      if(this.name==='Lang.txt') {
        await new Promise<void>(resolve=>{
          document.addEventListener('continue-load',()=>resolve(),{once:true})
          document.body.dataset.pending='yes'
        })
      }
      return read.call(this)
    }
  })
  await page.locator('.attachment').first().click()
  await button(page,'Vorschau').click()
  await expect(page.locator('body')).toHaveAttribute('data-pending','yes')
  await expect(page.locator('.attachmentViewer [role=status]')).toBeVisible()
  await page.mouse.click(2,2)
  await page.locator('.attachment').last().click()
  await button(page,'Vorschau').click()
  const text=page.locator('.fileDisplay pre')
  await expect(text).toHaveText('Zweiter Bericht')
  await page.evaluate(()=>document.dispatchEvent(new Event('continue-load')))
  await expect(text).toHaveText('Zweiter Bericht')
  await expect(page.locator('.attachmentViewer [role=alert]')).toHaveCount(0)
})

test.describe('Mobile PDF-Vorschau',()=>{
  test.use({viewport:{width:375,height:720},hasTouch:true,isMobile:true})
  test('D-12 · Scrollen mit einem Finger, Pinch mit zwei Fingern und Drehen',async({page,browserName})=>{
    await attach(page,[await documentFile()],true)
    await page.locator('.attachment.pdf').tap()
    const tools=page.locator('.attachmentTools')
    await expect(tools).toBeVisible()
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    const image=(await page.locator('.attachment.pdf').boundingBox())!
    const rail=(await tools.boundingBox())!
    expect(image.x+image.width-rail.x-rail.width).toBeCloseTo(8,0)
    await button(page,'Verkleinern').tap()
    await expect(button(page,'Vergrößern')).toBeInViewport()
    const pdf=page.locator('.attachment.pdf')
    expect((await pdf.boundingBox())!.width).toBeLessThanOrEqual(145)
    await expect(pdf).toHaveClass(/ProseMirror-selectednode/)
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    await button(page,'Vergrößern').tap()
    await expect.poll(async()=>(await pdf.boundingBox())!.width).toBeCloseTo(image.width,0)
    await expect(page.locator('dialog[open]')).toHaveCount(0)
    await button(page,'Vorschau').tap()
    const stage=page.locator('.fileDisplay')
    await expect(stage.locator('canvas').first()).toBeVisible()
    const width=()=>stage.locator('.pdfDocument').evaluate(e=>e.clientWidth)
    const initial=await width()
    if(browserName==='chromium') {
      const session=await page.context().newCDPSession(page)
      const gesture=(type:'touchStart'|'touchMove'|'touchEnd',...coords:number[][])=>
        session.send('Input.dispatchTouchEvent',{type,touchPoints:coords.map(([x,y])=>({x,y}))})
      await gesture('touchStart',[150,450])
      await gesture('touchMove',[150,350])
      await gesture('touchMove',[150,280])
      await gesture('touchEnd')
      await expect.poll(()=>stage.evaluate(e=>e.scrollTop)).toBeGreaterThan(0)
      await gesture('touchStart',[120,340],[240,340])
      await gesture('touchMove',[80,340],[280,340])
      await gesture('touchMove',[60,340],[300,340])
      await gesture('touchEnd')
      await session.detach()
    } else {
      // Playwright's WebKit backend exposes taps but no multi-touch input.
      await stage.evaluate(e=>{
        const touch=(type:string,xs:number[])=>e.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),
          {touches:xs.map(clientX=>({clientX,clientY:340}))}))
        touch('touchstart',[120,240])
        touch('touchmove',[60,300])
        touch('touchend',[])
      })
    }
    await expect.poll(width).toBeGreaterThan(initial*1.5)
    await page.setViewportSize({width:915,height:412})
    await expect.poll(width).toBeGreaterThan(1300)
    await button(page,'Ansicht zurücksetzen').tap()
    await expect.poll(width).toBeLessThan(915)
    await page.goBack()
    await expect(stage).toHaveCount(0)
  })
})
