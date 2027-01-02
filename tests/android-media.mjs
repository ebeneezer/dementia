// Exercise the WebView side of the Sharesheet and save protocol. An actual
// Android device is still needed for URI grants, the chooser and permissions.
import {native} from './native.mjs'
import {chromium,expect} from '@playwright/test'
import {preview} from 'vite'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const app=await preview({configFile:false,build:{outDir:process.env.DEMENTIA_TEST_DIST||'dist'},
  preview:{host:'localhost',port:4194,strictPort:true}})
const browser=await chromium.launch()
const p=await browser.newPage({locale:'de-DE',viewport:{width:375,height:720},hasTouch:true,isMobile:true,colorScheme:'dark',
  userAgent:'Mozilla/5.0 (Linux; Android 15)'})
p.setDefaultTimeout(7500)
const device=await native(p,{localOnly:true})
const image=readFileSync('public/192x192.png')
const name='Grüße vom Bildschirmfoto 2026-12-30 um 02.54.45.png'
const chunks=[]
const button=name=>p.getByRole('button',{name,exact:true})
try {
  await p.exposeFunction('savedPart',data=>{chunks.push(Buffer.from(data,'base64'))})
  await p.addInitScript(({name,bytes})=>{
    const incoming=[
      {metadata:JSON.stringify({name,mime:'image/png'})},{chunk:bytes},
      {incoming:'file'},{metadata:JSON.stringify({name:'Anlage.txt',mime:'text/plain'})},
      {chunk:btoa('abc')},{chunk:btoa('def')},{incoming:'file'},{incoming:'done'},
    ]
    const send=(obj)=>queueMicrotask(()=>window.DementiaFiles.onmessage({data:JSON.stringify(obj)}))
    window.DementiaFiles={async postMessage(msg){
      const req=JSON.parse(msg)
      if(req.op==='locale') send({languages:['it-IT','en-CA']})
      if(req.op==='ready') send({offer:2})
      if(req.op==='pickMedia') {
        if(!window.pick) {send({incoming:'picked'});window.pick=true;return}
        incoming.push({incoming:'file'},{incoming:'picked'})
        send({metadata:JSON.stringify({name,mime:'image/png'})})
        send({chunk:bytes})
      }
      if(req.op==='accept' || req.op==='more') {
        send(incoming.shift())
        if(incoming[0]?.chunk) send(incoming.shift())
      }
      if(req.op==='save' || req.op==='share') {
        window.lastExport=req
        send({export:'next'})
      }
      if(req.op==='write') {
        if(req.data) await window.savedPart(req.data)
        send({export:req.data?'next':'done'})
      }
    }}
  },{name,bytes:image.toString('base64')})
  await p.goto('http://localhost:4194')
  await expect(p.locator('html')).toHaveAttribute('lang','en-CA')
  await expect(p.locator('dialog')).toContainText('Shared Files (2)')
  await expect(p.locator('.attachment')).toHaveCount(0)
  await p.locator('dialog').getByRole('button',{name:'New Note'}).click()
  await expect(p.locator('.attachment')).toHaveCount(2)
  await p.locator('.attachment canvas').tap()
  const viewer=p.locator('.attachmentViewer')
  const icon=label=>viewer.getByRole('button',{name:label,exact:true})
  const tools=p.locator('.attachmentTools')
  const tool=label=>tools.getByRole('button',{name:label,exact:true})
  await expect(viewer).toHaveCount(0)
  await expect(tool('Share')).toHaveCSS('color','rgb(255, 202, 67)')
  await expect(tool('Share')).toBeInViewport()
  await tool('Zoom Out').tap()
  await expect(viewer).toHaveCount(0)
  await tool('Zoom In').tap()
  await expect(viewer).toHaveCount(0)
  await tool('Preview').tap()
  const canvas=viewer.locator('.fileDisplay canvas')
  await expect(viewer.locator('.viewerName')).toHaveText(name)
  await expect(viewer.locator('input')).toHaveCount(0)
  await expect(canvas).toBeVisible()
  const width=()=>canvas.evaluate(c=>c.getBoundingClientRect().width)
  await expect.poll(width).toBeCloseTo(375,0)
  const cdp=await p.context().newCDPSession(p)
  const touch=async(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,
    touchPoints:points.map(([x,y],id)=>({x,y,id}))})
  await touch('touchStart',[[142,360],[232,360]])
  await touch('touchMove',[[80,360],[294,360]])
  await touch('touchEnd',[])
  await expect.poll(width).toBeGreaterThan(750)
  const before=await canvas.boundingBox()
  await touch('touchStart',[[150,360]])
  await touch('touchMove',[[220,360]])
  await touch('touchEnd',[])
  await expect.poll(async()=>(await canvas.boundingBox()).x).toBeGreaterThan(before.x+40)
  await cdp.detach()
  await p.setViewportSize({width:915,height:412})
  await expect(icon('Reset Zoom')).toBeVisible()
  await expect.poll(width).toBeCloseTo(300*214/90,0)
  await icon('Reset Zoom').tap()
  await expect.poll(width).toBeCloseTo(300,0)
  await expect(canvas).toBeInViewport({ratio:0.99})
  await p.setViewportSize({width:375,height:720})
  await expect.poll(width).toBeCloseTo(375,0)
  await icon('Done').tap()
  await expect(viewer).toHaveCount(0)
  await expect(p.locator('.ProseMirror')).not.toBeFocused()
  await tool('Rename Attachment').tap()
  await expect(tools.locator('input')).toBeFocused()
  await tool('Cancel').tap()
  await expect(tools.locator('input')).toHaveCount(0)
  await tool('Share').tap()
  await expect.poll(()=>Buffer.concat(chunks).equals(image)).toBe(true)
  assert.deepEqual(await p.evaluate(()=>window.lastExport),{op:'share',name,mime:'image/png',size:image.length})
  chunks.length=0
  await tool('Save Original').tap()
  await expect.poll(()=>Buffer.concat(chunks).equals(image)).toBe(true)
  assert.equal(await p.evaluate(()=>window.lastExport.op),'save')
  chunks.length=0
  await p.locator('.attachment').last().tap()
  await tool('Save Original').tap()
  await expect.poll(()=>Buffer.concat(chunks).toString()).toBe('abcdef')
  assert.equal(await p.locator('.row').count(),1)
  const pick=async()=>{
    await p.locator('.attachTool button.action').tap()
    await p.getByRole('menuitem',{name:'Choose Photo or Video'}).tap()
  }
  await pick()
  await expect(p.locator('.attachment')).toHaveCount(2)
  await pick()
  await expect(p.locator('.attachment')).toHaveCount(3)
  await expect(p.locator('.attachment canvas')).toHaveCount(2)
  await expect(p.locator('dialog')).toHaveCount(0)
  console.log('Native Galerie abgebrochen, danach Bild direkt eingefügt')
  console.log('Simulierter Android-Kanal, OS-Sprache, Pinch, Verschieben, Drehen, Teilen und bytegleiches Sichern OK')
} finally {
  await browser.close()
  await device.exit
  await app.close()
}
