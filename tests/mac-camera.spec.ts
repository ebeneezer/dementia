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
  await expect(page.locator('.attachment')).toBeVisible()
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
