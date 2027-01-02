import {test,expect,type Page} from '@playwright/test'
import {readFileSync} from 'node:fs'

const button=(page:Page,name:string)=>page.getByRole('button',{name,exact:true})
async function open(page:Page,mobile=false) {
  await page.goto('/')
  if(mobile) await page.locator('.folder').first().click()
  await button(page,'Neue Notiz').click()
  await page.keyboard.insertText('LinksRechts')
  for(let i=0;i<6;i++) await page.keyboard.press('ArrowLeft')
  await page.evaluate(async()=>{await navigator.serviceWorker.ready})
}
async function capture(page:Page,mode:string) {
  await button(page,'Anhängen').click()
  await page.getByRole('menuitem',{name:mode,exact:true}).click()
  await expect(page.locator('.capture')).toBeVisible()
}
async function picture(page:Page,paper=false) {
  const base64=await page.evaluate(paper=>{
    const canvas=document.createElement('canvas')
    canvas.width=900
    canvas.height=520
    const ctx=canvas.getContext('2d')!
    ctx.fillStyle='#242424'
    ctx.fillRect(0,0,900,520)
    ctx.fillStyle='white'
    if(paper) {
      ctx.beginPath()
      ctx.moveTo(110,40);ctx.lineTo(800,80);ctx.lineTo(850,450);ctx.lineTo(55,500)
      ctx.fill()
    } else ctx.fillRect(0,0,900,520)
    ctx.fillStyle='black'
    ctx.font='44px sans-serif'
    ctx.fillText('Berlin Hamburg',175,160)
    ctx.fillText('London Paris',175,250)
    return canvas.toDataURL().split(',')[1]
  },paper)
  const wait=page.waitForEvent('filechooser')
  await button(page,'Bild auswählen').click()
  await (await wait).setFiles({name:'Blatt.png',mimeType:'image/png',buffer:Buffer.from(base64,'base64')})
  await expect(page.locator('.scanSheet img')).toBeVisible()
}
async function noCamera(page:Page) {
  await page.addInitScript(()=>Object.defineProperty(navigator,'mediaDevices',{value:{
    getUserMedia:async()=>{throw Error('denied')},
  }}))
}

test('Aufnahme verweigert und abgebrochen, keine Änderung',async({page})=>{
  await noCamera(page)
  await open(page)
  await capture(page,'Foto aufnehmen')
  await expect(page.locator('.capture [role=alert]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.ProseMirror')).toHaveText('LinksRechts')
  await expect(page.locator('.attachment')).toHaveCount(0)
})

test('Foto und Video erst nach Freigabe am Cursor einfügen, Kamera schließen',async({page,browserName})=>{
  test.skip(browserName!=='chromium','Synthetische Aufnahme mit Canvas und Web Audio')
  await page.addInitScript(()=>{
    // The test system may take longer than one recording interval to
    // initialize the encoder. Wait for actual output before stopping it.
    const start=MediaRecorder.prototype.start
    MediaRecorder.prototype.start=function(timeslice?:number) {
      this.addEventListener('dataavailable',e=>{
        if(e.data.size) document.body.dataset.encoded='true'
      })
      start.call(this,timeslice)
    }
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async({audio}:{audio:boolean})=>{
      const c=document.createElement('canvas')
      c.width=640;c.height=480
      const ctx=c.getContext('2d')!
      const stream=c.captureStream(10)
      if(audio) {
        const context=new AudioContext()
        await context.resume()
        const sink=context.createMediaStreamDestination()
        const source=context.createOscillator()
        source.connect(sink)
        source.start()
        stream.addTrack(sink.stream.getAudioTracks()[0])
        stream.addEventListener("inactive",()=>void context.close())
      }
      const timer=setInterval(()=>{
        ctx.fillStyle='#fa0'
        ctx.fillRect(0,0,640,480)
        ctx.fillStyle='#fff'
        ctx.fillText(String(performance.now()),10,60)
        if(!stream.active) clearInterval(timer)
      },75)
      Object.assign(window,{stream})
      return stream
    }}})
  })
  await open(page)
  await capture(page,'Foto aufnehmen')
  await button(page,'Auslösen').click()
  await expect(page.getByRole('img',{name:'Bild prüfen'})).toBeVisible()
  await expect.poll(()=>page.evaluate(()=>(window as any).stream.active)).toBe(false)
  await page.keyboard.press('Escape')
  await expect(page.locator('.attachment')).toHaveCount(0)
  await capture(page,'Foto aufnehmen')
  await button(page,'Auslösen').click()
  await button(page,'Einfügen').click()
  await expect(page.locator('.attachment canvas')).toBeVisible()
  expect(await page.locator('.attachment').evaluate(el=>[el.previousSibling?.textContent,el.nextSibling?.textContent])).toEqual(['Links','Rechts'])
  await capture(page,'Video aufnehmen')
  await button(page,'Aufnahme starten').click()
  await page.waitForFunction(()=>document.body.dataset.encoded==='true',null,{timeout:12000})
  await button(page,'Aufnahme beenden').click()
  await expect.poll(()=>page.locator('.capture video[controls]').evaluate(e=>(e as HTMLVideoElement).videoWidth)).toBe(640)
  await button(page,'Einfügen').click()
  await expect(page.locator('.attachment')).toHaveCount(2)
  const poster=page.locator('.attachment.video canvas')
  await expect(poster).toHaveJSProperty('width',640)
  await expect(poster).toHaveJSProperty('height',480)
  await expect.poll(()=>page.evaluate(()=>(window as any).stream.active)).toBe(false)
  await page.context().setOffline(true)
  await page.reload()
  await expect(page.locator('.attachment')).toHaveCount(2)
  await expect(poster).toBeVisible()
  await poster.click()
  await button(page,'Vorschau').click()
  const player=page.locator('.fileDisplay video[controls]')
  await expect(player).toHaveJSProperty('videoWidth',640)
  await expect(player).toHaveJSProperty('paused',true)
})

test('Standbild und Freigabe am Auslöser, auch wenn das JPEG noch aussteht',async({page,browserName})=>{
  test.skip(browserName!=='chromium','Kamerastream aus einem Canvas')
  await page.setViewportSize({width:390,height:780})
  await open(page,true)
  await page.evaluate(()=>{
    const encode=HTMLCanvasElement.prototype.toBlob
    const pending:((fail?:boolean)=>Promise<void>)[]=[]
    HTMLCanvasElement.prototype.toBlob=function(callback,type,quality) {
      if(type!=='image/jpeg' || this.width!==640) return encode.call(this,callback,type,quality)
      pending.push(fail=>new Promise<void>(resolve=>{
        const done=(blob:Blob|null)=>{callback(blob);resolve()}
        if(fail) done(null)
        else encode.call(this,done,type,quality)
      }))
    }
    let shots=0
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>{
      const live=document.createElement('canvas')
      live.width=640;live.height=480
      const ctx=live.getContext('2d')!
      const stream=live.captureStream(20)
      ctx.fillStyle=++shots===1?'red':'blue'
      const timer=setInterval(()=>{
        ctx.fillRect(0,0,640,480)
        if(!stream.active) clearInterval(timer)
      },30)
      Object.assign(window,{stream,pending})
      return stream
    }}})
  })
  await capture(page,'Foto aufnehmen')
  const still=page.locator('.scanSheet canvas')
  const release=(index:number,fail=false)=>page.evaluate(({index,fail})=>
    (window as any).pending[index](fail),{index,fail})
  async function take(count:number) {
    await button(page,'Auslösen').click()
    await page.waitForFunction(count=>(window as any).pending.length===count,count)
    await expect(page.getByText('Kamera wird geöffnet …')).toHaveCount(0)
    await expect(still).toBeVisible()
    await expect(button(page,'Einfügen')).toBeEnabled()
    await expect(button(page,'Neu aufnehmen')).toBeEnabled()
    expect(await page.evaluate(()=>(window as any).stream.active)).toBe(false)
  }
  await take(1)
  await button(page,'Neu aufnehmen').click()
  await take(2)
  await release(0)
  await page.setViewportSize({width:780,height:390})
  await expect(still).toBeInViewport({ratio:1})
  expect(await still.evaluate(c=>(c as HTMLCanvasElement).getContext('2d')!.getImageData(20,20,1,1).data[2])).toBeGreaterThan(240)
  await button(page,'Einfügen').click()
  await expect(page.getByRole('status').filter({hasText:'Bild wird verarbeitet'})).toBeVisible()
  await expect(page.locator('.attachment')).toHaveCount(0)
  await release(1)
  await expect(page.locator('.attachment canvas')).toBeVisible()
  await expect(page.locator('.attachment')).toHaveCount(1)
  expect(await page.locator('.attachment canvas').evaluate(c=>
    (c as HTMLCanvasElement).getContext('2d')!.getImageData(20,20,1,1).data[2])).toBeGreaterThan(240)
  await capture(page,'Foto aufnehmen')
  await take(3)
  await button(page,'Einfügen').click()
  await release(2,true)
  await expect(page.locator('.capture [role=alert]')).toContainText('nicht verarbeitet')
  await expect(still).toBeVisible()
  await button(page,'Einfügen').click()
  await page.keyboard.press('Escape')
  await release(3)
  await expect(page.locator('.capture')).toHaveCount(0)
  await expect(page.locator('.attachment')).toHaveCount(1)

  // The scanner can work on the captured pixels directly, without a JPEG round trip.
  await capture(page,'Dokument scannen')
  await button(page,'Auslösen').click()
  await expect(button(page,'Ecke 1')).toBeVisible()
  await expect(still).toHaveJSProperty('width',640)
  await button(page,'Drehen').click()
  await expect(page.locator('.scanSheet img')).toHaveJSProperty('naturalWidth',480)
  await page.keyboard.press('Escape')
})

test('Dokument mit zwei Seiten, Ränder, Perspektive und Drehung im Telefonformat',async({page})=>{
  await noCamera(page)
  await page.setViewportSize({width:375,height:720})
  await open(page,true)
  await capture(page,'Dokument scannen')
  await picture(page,true)
  const corner=button(page,'Ecke 1')
  await expect(corner).toBeVisible()
  const bounds=await page.locator('.scanSheet img').boundingBox()
  const start=(await corner.boundingBox())!
  expect((start.x+start.width/2-bounds!.x)/bounds!.width).toBeCloseTo(110/900,1)
  await page.mouse.move(start.x+22,start.y+22)
  await page.mouse.down()
  await page.mouse.move(start.x+50,start.y+30)
  await page.mouse.up()
  expect((await corner.boundingBox())!.x).toBeGreaterThan(start.x+20)
  await page.setViewportSize({width:690,height:375})
  await button(page,'Seite hinzufügen').click()
  await expect(page.locator('.attachment')).toHaveCount(0)
  await picture(page)
  await button(page,'Drehen').click()
  await expect.poll(()=>page.locator('.scanSheet img').evaluate(img=>(img as HTMLImageElement).naturalWidth)).toBe(520)
  await button(page,'Sichern').click()
  await expect(page.locator('.attachment.pdf')).toContainText('2 Seiten',{timeout:10000})
  await page.locator('.attachment').click()
  await button(page,'Vorschau').click()
  await button(page,'Nächste Seite').click()
  await expect(page.locator('.viewerPages')).toContainText('2 / 2')
})

test('Kein Netz beim ersten Scan, Bild bleibt verfügbar und Abbruch ändert nichts',async({page})=>{
  await noCamera(page)
  await open(page)
  await page.evaluate(()=>{
    const request=window.fetch
    window.fetch=(url,options)=>String(url).startsWith('https://raw.githubusercontent.com/')
      ? Promise.reject(Error('offline')) : request(url,options)
  })
  await capture(page,'Text scannen')
  await picture(page)
  await button(page,'Text erkennen').click()
  await expect(page.locator('.capture [role=alert]')).toContainText('Sprachdaten fehlen')
  await expect(page.locator('.scanSheet img')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.ProseMirror')).toHaveText('LinksRechts')
})

test('OCR erkennt echten Drucktext, korrigiert am Cursor einfügen und offline wiederholen',async({page,context})=>{
  test.skip(!process.env.OCR_TEST_DIR,'Sprachdaten aus dem lokalen OCR-Vergleich erforderlich')
  await noCamera(page)
  await open(page)
  const requests:string[]=[]
  await page.exposeFunction('model', (url:string)=>{
    const name=url.split('/').pop()!
    expect(name).toMatch(/^(deu|eng|fra|spa)\.traineddata$/)
    requests.push(name)
    return readFileSync(process.env.OCR_TEST_DIR+'/'+name).toString('base64')
  })
  // WebKit can forward requests through the service worker outside page.route.
  await page.evaluate(()=>{
    const request=window.fetch
    window.fetch=async(url,options)=>{
      if(!String(url).startsWith('https://raw.githubusercontent.com/')) return request(url,options)
      if(options?.body || options?.method) throw Error('Only model downloads are allowed')
      const data=await (window as any).model(String(url))
      return new Response(Uint8Array.from(atob(data),c=>c.charCodeAt(0)))
    }
  })
  for(let i=0;i<2;i++) {
    await capture(page,'Text scannen')
    await picture(page)
    await button(page,'Text erkennen').click()
    const result=page.getByLabel('Erkannter Text')
    await expect(result).toHaveValue(/Berlin Hamburg[\s\S]*London Paris/,{timeout:15000})
    expect(requests).toHaveLength(4)
    if(i===1) {await page.keyboard.press('Escape');break}
    await result.fill('Prüfung\n<Berlin>')
    await button(page,'Einfügen').click()
    await expect(page.locator('.ProseMirror p')).toHaveText(['LinksPrüfung','<Berlin>Rechts'])
    await expect(page.locator('.attachment')).toHaveCount(0)
    await context.setOffline(true)
    await page.reload()
    await expect(page.locator('.ProseMirror')).toContainText('Prüfung')
  }
})

test('Hängenden Kamerastart wiederholen und verspätete Freigabe zurückgeben',async({page})=>{
  await open(page)
  await page.clock.install()
  await page.evaluate(()=>{
    let attempt=0
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:()=>{
      if(++attempt===1) return new Promise(resolve=>{
        Object.assign(window,{grantLate:()=>resolve({
          getTracks:()=>[{stop(){document.body.dataset.late='closed'}}],
        })})
      })
      return Promise.reject(Error('denied'))
    }}})
  })
  await capture(page,'Foto aufnehmen')
  await expect(page.locator('.capture [role=status]')).toBeVisible()
  await page.clock.fastForward(16000)
  await expect(page.locator('.capture [role=alert]')).toContainText('antwortet nicht')
  await button(page,'Erneut versuchen').click()
  await expect(page.locator('.capture [role=alert]')).toContainText('Zugriff')
  await page.evaluate(()=>(window as any).grantLate())
  await expect(page.locator('body')).toHaveAttribute('data-late','closed')
  await page.keyboard.press('Escape')
  await expect(page.locator('.ProseMirror')).toHaveText('LinksRechts')
})
