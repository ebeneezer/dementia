// Test the native entry contract, validation and lifetime against the actual store.
// The Android emulator separately exercises the real sheet with a keyboard.
import {native} from './native.mjs'
import {chromium,expect} from '@playwright/test'
import {preview} from 'vite'
const app=await preview({configFile:false,build:{outDir:process.env.DEMENTIA_TEST_DIST||'dist'},
  preview:{host:'localhost',port:4196,strictPort:true}})
const browser=await chromium.launch()
try {
  const page=await browser.newPage({locale:'de-DE'})
  const device=await native(page,{localOnly:true,biometric:()=>''})
  await page.addInitScript(()=>{
    localStorage.setItem('dementia.locks.systemUnlock','off')
    window.entry=[]
    window.DementiaLockEntry={postMessage:s=>window.entry.push(JSON.parse(s))}
    window.DementiaFiles={postMessage:s=>{
      if(JSON.parse(s).op==='locale') queueMicrotask(()=>window.DementiaFiles.onmessage({data:'{"languages":["de-DE"]}'}))
    }}
    new MutationObserver(records=>{
      for(const r of records)for(const el of r.addedNodes){
        if(el.matches?.('input[type=password]')||el.querySelector?.('input[type=password]'))window.passwordDetected=true
      }
    }).observe(document,{subtree:true,childList:true})
  })
  const password='Ä  richtig  007!  '
  const last=()=>page.evaluate(()=>window.entry.at(-1))
  const send=(token,value,repeat)=>page.evaluate(data=>window.DementiaLockEntry.onmessage({
    data:JSON.stringify(data)
  }),{token,value,repeat,op:value?'submit':'cancel'})
  const row=page.locator('.row'),paper=page.locator('.ProseMirror')
  await page.goto('http://localhost:4196')
  await page.getByRole('button',{name:'Neue Notiz',exact:true}).click()
  await page.keyboard.insertText('Vertraulich')
  await row.click({button:'right'})
  await page.getByRole('menuitem',{name:'Sperren',exact:true}).click()
  await expect.poll(last).toMatchObject({op:'open',create:true})
  const first=(await last()).token
  await send(first,password,'abc')
  await expect.poll(last).toMatchObject({op:'error',problem:'Die Passwörter stimmen nicht überein.'})
  await send(first,password,password)
  await expect.poll(last).toMatchObject({op:'close',token:first})
  await expect(row.locator('.lockIcon')).toHaveAttribute('data-state','closed')
  await expect(row).toContainText('Vertraulich')
  await row.click()
  await expect.poll(last).toMatchObject({op:'open',create:false})
  const second=(await last()).token
  await send(second)
  await expect.poll(last).toMatchObject({op:'close',token:second})
  await row.click()
  await expect.poll(last).toMatchObject({op:'open',create:false})
  const third=(await last()).token
  await send(second,password)
  await send(third,'falsch')
  await expect.poll(last).toMatchObject({op:'error',token:third,problem:expect.stringMatching('Falsches Passwort')})
  await expect(paper).toHaveCount(0)
  await send(third,password)
  await expect(paper).toContainText('Vertraulich')
  await expect.poll(last).toMatchObject({op:'close',token:third})
  expect(await page.evaluate(()=>!!window.passwordDetected)).toBe(false)
  await page.close()
  await device.exit
  console.log('Android IPC, cancel, stale reply, incorrect password, Unicode and no WebView password fields OK')
} finally {await browser.close(); await app.close()}
