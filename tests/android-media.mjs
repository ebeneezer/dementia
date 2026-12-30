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
const p=await browser.newPage({locale:'de-DE',viewport:{width:375,height:720},
  userAgent:'Mozilla/5.0 (Linux; Android 15)'})
p.setDefaultTimeout(7500)
const device=await native(p,{localOnly:true})
const image=readFileSync('public/192x192.png')
const name='Grüße.png'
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
      if(req.op==='accept' || req.op==='more') {
        send(incoming.shift())
        if(incoming[0]?.chunk) send(incoming.shift())
      }
      if(req.op==='save') send({export:'next'})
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
  await p.locator('.attachment canvas').click()
  await expect(p.locator('.fileDialog h2')).toHaveText(name)
  await button('Save Original').click()
  await expect.poll(()=>Buffer.concat(chunks).equals(image)).toBe(true)
  await button('Done').last().click()
  chunks.length=0
  await p.locator('.attachment').last().click()
  await button('Save Original').click()
  await expect.poll(()=>Buffer.concat(chunks).toString()).toBe('abcdef')
  assert.equal(await p.locator('.row').count(),1)
  console.log('Simulierter Android-Kanal, OS-Sprache, zwei eingehende Dateien und bytegleiche Ausgabe OK')
} finally {
  await browser.close()
  await device.exit
  await app.close()
}
