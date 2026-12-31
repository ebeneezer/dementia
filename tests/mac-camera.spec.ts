import {expect,test,type Page} from '@playwright/test'

const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true})
async function capture(page:Page,mode='Foto aufnehmen') {
  await button(page,'Anhängen').click()
  await page.getByRole('menuitem',{name:mode,exact:true}).click()
  await expect(page.locator('.macCapture')).toBeVisible()
  await expect(button(page,'Kamera wechseln')).toHaveCount(0)
}

test.beforeEach(async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'platform',{value:'MacIntel'})
    const state={opens:0,closes:[] as number[],videoRequests:0,stills:0,error:'',audio:0}
    const parts=new Map<string,string>()
    function jpeg(width:number) {
      const c=document.createElement('canvas')
      c.width=width;c.height=width*9/16
      const ctx=c.getContext('2d')!
      ctx.fillStyle='#33607a';ctx.fillRect(0,0,c.width,c.height)
      ctx.fillStyle='#ecdfba';ctx.fillRect(width*.25,20,width*.5,c.height-40)
      return Uint8Array.from(atob(c.toDataURL('image/jpeg').split(',')[1]),v=>v.charCodeAt(0)).buffer
    }
    const preview=jpeg(800)
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async (options:MediaStreamConstraints)=>{
      if(options.video!==false || !options.audio) {state.videoRequests++;throw Error('USB default')}
      state.audio++
      const context=new AudioContext()
      await context.resume()
      const sink=context.createMediaStreamDestination()
      const oscillator=context.createOscillator()
      oscillator.connect(sink)
      oscillator.start()
      return sink.stream
    }}})
    Object.assign(window,{isTauri:true,cam:state,__TAURI_INTERNALS__:{
      async invoke(cmd:string,args:any) {
        switch(cmd) {
          case 'languages':return ['de-DE']
          case 'local_only':return true
          case 'load_records':return []
          case 'read_state':return null
          case 'save_record':case 'write_state':return
          case 'write_part':parts.set(args.id+args.part,args.data);return
          case 'read_part':return Uint8Array.from(atob(parts.get(args.id+args.part)!),v=>v.charCodeAt(0)).buffer
          case 'camera_open':if(state.error) throw state.error;return ++state.opens
          case 'camera_close':state.closes.push(args.token);return
          case 'camera_frame':
            if(state.error) throw state.error
            if(args.width) return preview
            state.stills++
            return jpeg(1600)
          default:throw Error(cmd)
        }
      },
    }})
  })
  await page.goto('/')
  await button(page,'Neue Notiz').click()
  await page.keyboard.insertText('LinksRechts')
  for(let i=0;i<6;i++) await page.keyboard.press('ArrowLeft')
  expect(await page.evaluate(()=>(window as any).cam.opens)).toBe(0)
})

test.afterEach(async({page})=>{
  expect(await page.evaluate(()=>(window as any).cam.videoRequests)).toBe(0)
})

test('Mac – Teilen übernimmt die Farbe der benachbarten Werkzeugsymbole',async({page})=>{
  const share=button(page,'Notiz teilen').locator('svg')
  const options=button(page,'Notizoptionen').locator('svg')
  await expect(share).toBeVisible()
  for(const colorScheme of ['dark','light'] as const) {
    await page.emulateMedia({colorScheme})
    const color=await options.evaluate(icon=>getComputedStyle(icon).stroke)
    await expect(share).toHaveCSS('stroke',color)
  }
})

test('Mac – Dateiablage auf freier Notizfläche bei verlorenem Fokus',async({page})=>{
  await page.locator('.tiptap').evaluate(el=>{
    // Leave the app in the same event turn as the last caret movement.
    document.getSelection()!.collapse(el.querySelector('p')!.firstChild,3)
    el.blur()
  })
  await page.locator('.page').drop({files:'public/192x192.png'})
  const card=page.locator('.attachment')
  await expect(card.locator('canvas')).toBeVisible()
  expect(await card.evaluate(el=>[el.previousSibling?.textContent,el.nextSibling?.textContent]))
    .toEqual(['Lin','ksRechts'])
})

test('Mac – kompakte Vorschau, neu aufnehmen und Original am Cursor einfügen',async({page})=>{
  await capture(page)
  const panel=page.locator('.macCapture')
  const rect=(await panel.boundingBox())!
  const anchor=(await page.locator('.attachTool button.action').boundingBox())!
  expect(rect.width).toBeLessThan(400)
  expect(rect.y).toBeGreaterThan(anchor.y+anchor.height)
  expect(anchor.x+anchor.width/2).toBeGreaterThan(rect.x)
  expect(anchor.x+anchor.width/2).toBeLessThan(rect.x+rect.width)
  await button(page,'Auslösen').click()
  await expect(page.locator('.scanSheet img')).toHaveJSProperty('naturalWidth',1600)
  await button(page,'Neu aufnehmen').click()
  await button(page,'Auslösen').click()
  await expect(page.locator('.attachment')).toHaveCount(0)
  await button(page,'Einfügen').click()
  await expect(page.locator('.attachment canvas')).toBeVisible()
  expect(await page.locator('.attachment').evaluate(el=>[el.previousSibling?.textContent,el.nextSibling?.textContent])).toEqual(['Links','Rechts'])
  expect(await page.evaluate(()=>(window as any).cam)).toMatchObject({stills:2,closes:[1,2],audio:0})
})

async function expectEmptyLine(page:Page) {
  const editor=page.locator('.ProseMirror')
  const line=editor.locator('p').last()
  await expect(editor).toBeFocused()
  await expect(line).toHaveText('')
  await expect(line).toHaveAttribute('data-style','text')
  await expect.poll(()=>line.evaluate(p=>{
    const sel=getSelection()
    const rect=p.getBoundingClientRect()
    const area=p.closest('.page')!.getBoundingClientRect()
    return sel?.isCollapsed && sel.anchorNode===p && sel.anchorOffset===0 &&
      rect.height>0 && rect.top>=area.top && rect.bottom<=area.bottom-12
  }),{timeout:2000}).toBe(true)
  return line
}

for(const colorScheme of ['light','dark'] as const) {
  test('Mac – leere Zeile mitten in der Notiz blinkt ohne Scrollen – '+colorScheme,async({page})=>{
    await page.emulateMedia({colorScheme})
    const editor=page.locator('.ProseMirror')
    for(let i=0;i<6;i++) await page.keyboard.press('ArrowRight')
    for(const text of ['Abschnitt','Darunter','Noch mehr Text']) {
      await page.keyboard.press('Enter')
      await page.keyboard.insertText(text)
    }
    const paragraphs=editor.locator('p')
    await paragraphs.nth(1).evaluate(p=>getSelection()!.collapse(p,p.childNodes.length))
    await button(page,'Formatierung').click()
    await page.getByRole('group',{name:'Format',exact:true}).getByRole('button',{name:'Überschrift',exact:true}).click()
    await expect(paragraphs.nth(1)).toHaveAttribute('data-style','heading')
    await page.keyboard.press('Enter')
    const line=paragraphs.nth(2)
    await expect(paragraphs).toHaveText(['LinksRechts','Abschnitt','','Darunter','Noch mehr Text'])
    await expect.poll(()=>line.evaluate(p=>{
      const caret=getComputedStyle(p,'::after')
      return getSelection()?.anchorNode===p && p.closest('.page')!.scrollTop===0 &&
        caret.animationName!=='none' && parseFloat(caret.width)>0 && parseFloat(caret.height)>0
    }),{timeout:2000}).toBe(true)
    await page.keyboard.insertText('Mitte')
    await expect(line).toHaveText('Mitte')
    expect(await line.evaluate(p=>getComputedStyle(p,'::after').content)).toBe('none')
    await expect(paragraphs.nth(3)).toHaveText('Darunter')
  })

  test('Mac – Enter nach Überschrift hält die Schreibzeile sichtbar – '+colorScheme,async({page})=>{
    await page.emulateMedia({colorScheme})
    await page.setViewportSize({width:1180,height:670})
    for(let i=0;i<6;i++) await page.keyboard.press('ArrowRight')
    for(let i=0;i<26;i++) {
      await page.keyboard.press('Enter')
      await page.keyboard.insertText('Absatz '+i)
    }
    for(const style of ['Überschrift','Unterüberschrift','Titel']) {
      await button(page,'Formatierung').click()
      await page.getByRole('group',{name:'Format',exact:true}).getByRole('button',{name:style,exact:true}).click()
      await page.keyboard.press('Enter')
      const line=await expectEmptyLine(page)
      await page.keyboard.insertText('Nach '+style)
      await expect(line).toHaveText('Nach '+style)
    }
  })
}

test('Mac – Enter nach dem letzten Bild zeigt die leere Schreibzeile vor dem ersten Zeichen',async({page})=>{
  const editor=page.locator('.ProseMirror')
  // End scrolls on macOS. Move across the six remaining characters.
  for(let i=0;i<6;i++) await page.keyboard.press('ArrowRight')
  for(let i=0;i<15;i++) {
    await page.keyboard.press('Enter')
    await page.keyboard.insertText('Absatz '+i)
  }
  await page.keyboard.press('Enter')
  await expect(editor.locator('p').last()).toHaveText('')
  await capture(page)
  await button(page,'Auslösen').click()
  await button(page,'Einfügen').click()
  await expect(editor.locator('.attachment canvas')).toBeVisible()
  await expect(editor).toBeFocused()
  await page.keyboard.press('Enter')
  const line=await expectEmptyLine(page)
  await page.keyboard.insertText('Unter dem Foto')
  await expect(line).toHaveText('Unter dem Foto')
  await expect(editor.locator('p:has(.attachment) + p')).toHaveText('Unter dem Foto')
})

test('Mac – Abbruch durch Außenklick und Escape, danach in dieselbe Tabellenzelle einfügen',async({page})=>{
  await button(page,'Tabelle einfügen').click()
  const cell=page.locator('.ProseMirror td').first()
  await cell.click()
  await page.keyboard.insertText('Zelle')
  await capture(page)
  await expect(button(page,'Auslösen')).toBeEnabled()
  await page.mouse.click(15,100)
  await expect(page.locator('.ProseMirror')).toBeFocused()
  await capture(page,'Dokument scannen')
  await expect(button(page,'Auslösen')).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(page.locator('.ProseMirror')).toBeFocused()
  await expect(cell).toHaveText('Zelle')
  await capture(page)
  await button(page,'Auslösen').click()
  await button(page,'Einfügen').click()
  await expect(cell.locator('.attachment canvas')).toBeVisible()
  expect(await page.evaluate(()=>(window as any).cam.closes)).toEqual([1,2,3])
})

test('Mac – USB allein, Zugriff verweigert und interne Kamera getrennt',async({page})=>{
  const error=(value:string)=>page.evaluate(value=>{(window as any).cam.error=value},value)
  await error('camera-missing')
  await capture(page,'Text scannen')
  const alert=page.locator('.macCapture [role=alert]')
  await expect(alert).toContainText('Keine eingebaute Kamera')
  await expect(button(page,'Bild auswählen')).toBeVisible()
  await error('camera-denied')
  await button(page,'Erneut versuchen').click()
  await expect(alert).toContainText('Systemeinstellungen')
  await error('')
  await button(page,'Erneut versuchen').click()
  await expect(button(page,'Auslösen')).toBeEnabled()
  await page.setViewportSize({width:390,height:490})
  await expect(button(page,'Auslösen')).toBeInViewport()
  await error('camera-missing')
  await expect(alert).toContainText('Keine eingebaute Kamera')
  await button(page,'Abbrechen').click()
  await expect(page.locator('.ProseMirror')).toHaveText('LinksRechts')
  expect(await page.evaluate(()=>(window as any).cam.closes)).toEqual([1])
})

test('Mac – für Video nur Ton über WebKit anfordern',async({page})=>{
  test.skip(!await page.evaluate(()=>typeof MediaRecorder!=='undefined'),'WebKit without media recording')
  await capture(page,'Video aufnehmen')
  await expect(button(page,'Aufnahme starten')).toBeEnabled()
  expect(await page.evaluate(()=>(window as any).cam.audio)).toBe(1)
  await button(page,'Abbrechen').click()
  await expect(page.locator('.ProseMirror')).toHaveText('LinksRechts')
  expect(await page.evaluate(()=>(window as any).cam.closes)).toEqual([1])
})

test('Mac – Videovorschau und Einfügen mit synthetischem Bild und Ton',async({page,browserName})=>{
  test.skip(browserName!=='chromium','Synthetische Aufnahme mit Canvas und Web Audio')
  await page.evaluate(()=>{
    const start=MediaRecorder.prototype.start
    MediaRecorder.prototype.start=function(ms?:number) {
      this.addEventListener('dataavailable',e=>{if(e.data.size) document.body.dataset.encoded='yes'})
      start.call(this,ms)
    }
  })
  await capture(page,'Video aufnehmen')
  await button(page,'Aufnahme starten').click()
  await expect(page.locator('body')).toHaveAttribute('data-encoded','yes',{timeout:15000})
  await button(page,'Aufnahme beenden').click()
  await expect(page.locator('.macCapture video')).toBeVisible()
  await expect.poll(()=>page.locator('.macCapture video').evaluate(e=>(e as HTMLVideoElement).videoWidth)).toBe(800)
  await button(page,'Einfügen').click()
  await expect(page.locator('.attachment.video canvas')).toHaveJSProperty('width',800)
  await expect(page.locator('.thumbnail.video canvas')).toBeVisible()
  for(const canvas of await page.locator('.video canvas').all()) {
    // The test camera has a light centre stripe with a dark frame on both sides.
    expect(await canvas.evaluate(element=>{
      const image=element as HTMLCanvasElement
      const ctx=image.getContext('2d')!
      const red=(x:number)=>ctx.getImageData(x,image.height/2,1,1).data[0]
      return red(image.width/2)-red(1)
    })).toBeGreaterThan(100)
  }
  await page.locator('.attachment.video').click()
  await expect(page.locator('.fileDisplay video[controls]')).toBeVisible()
  await expect(page.locator('.fileDisplay')).toHaveAttribute('data-zoomable','false')
  await button(page,'Fertig').click()
  expect(await page.evaluate(()=>(window as any).cam)).toMatchObject({audio:1,videoRequests:0,closes:[1]})
})

test('Mac – verspätete Freigabe schließt eine neue Aufnahme nicht',async({page})=>{
  await page.evaluate(()=>{
    const w=window as any,raw=w.__TAURI_INTERNALS__.invoke
    w.__TAURI_INTERNALS__.invoke=async(cmd:string,args:any)=>{
      const result=await raw(cmd,args)
      if(cmd==='camera_open' && result===1) await new Promise(resolve=>w.release=resolve)
      return result
    }
  })
  await capture(page)
  await expect.poll(()=>page.evaluate(()=>(window as any).cam.opens)).toBe(1)
  await button(page,'Abbrechen').click()
  await capture(page)
  await expect(button(page,'Auslösen')).toBeEnabled()
  await page.evaluate(()=>(window as any).release())
  await expect.poll(()=>page.evaluate(()=>(window as any).cam.closes)).toEqual([1])
  await button(page,'Auslösen').click()
  await button(page,'Einfügen').click()
  await expect(page.locator('.attachment canvas')).toBeVisible()
  expect(await page.evaluate(()=>(window as any).cam)).toMatchObject({opens:2,closes:[1,2],videoRequests:0})
})
