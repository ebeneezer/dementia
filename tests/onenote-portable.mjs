// Real files and WebAssembly, with simulated file selection and mobile WebViews.
// Use the public sample from the parser repository, never a user's library.
import {chromium,webkit,devices,expect} from '@playwright/test'
import {preview} from 'vite'
import {batch,checkBatch} from './onenote-batch.mjs'
import {native} from './native.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const [sample,packageFile]=process.argv.slice(2)
assert(sample,'Provide New Section 1.one')
const bytes=readFileSync(sample)
// Reproduce a missing outline timestamp using only the public sample.
// The remaining properties and the page's actual date stay intact.
const noTime=Buffer.from(bytes)
const signature=Buffer.from('7a1d0014201c0024121c001c031c000c','hex')
assert(noTime.includes(signature))
for(let offset=noTime.indexOf(signature);offset!==-1;offset=noTime.indexOf(signature,offset+signature.length))
  noTime.writeUInt16LE(0xfffe,offset)
const app=await preview({configFile:false,build:{outDir:process.env.DEMENTIA_TEST_DIST||'dist'},
  preview:{host:'localhost',port:4192,strictPort:true}})
const url='http://localhost:4192/'
try {
  for(const kind of ['Web','Android','iPhone','iPad',...(process.env.ONENOTE_BATCH?['Batch Web','Batch Android','Batch iOS','Batch iPad']:[])]) {
    const platform=kind.replace(/^Batch /,'')
    const web=platform==='Web',android=platform==='Android'
    const browser=web||android?await chromium.launch():await webkit.launch({executablePath:process.env.WEBKIT_EXECUTABLE||undefined})
    const device=web?'Desktop Chrome':android?'Pixel 7':platform==='iPad'?'iPad Pro 11':'iPhone 13'
    const p=await browser.newPage({...devices[device],locale:'de-DE'})
    const button=name=>p.getByRole('button',{name,exact:true})
    const dialog=p.locator('dialog')
    const errors=[],nativeCalls=[],outside=[]
    p.setDefaultTimeout(10000)
    p.on('pageerror',e=>errors.push(e.message))
    p.on('request',req=>{if(/^https?:/.test(req.url())&&!req.url().startsWith(url)) outside.push(req.url())})
    if(web) await p.addInitScript(()=>localStorage.setItem('dementia.localOnly','1'))
    else await native(p,{localOnly:true,observe:cmd=>nativeCalls.push(cmd)})
    if(android) await p.addInitScript(()=>{
      window.DementiaFiles={postMessage:s=>{
        if(JSON.parse(s).op==='locale') queueMicrotask(()=>window.DementiaFiles.onmessage({data:'{"languages":["de-DE"]}'}))
      }}
    })
    async function menu() {
      if(!web && platform!=='iPad' && !await button('Listenoptionen').isVisible()) await p.locator('.folder').first().click()
      await button('Listenoptionen').click()
      await button('Notizen importieren …').click()
      await expect(button('Bei Microsoft anmelden')).toHaveCount(0)
    }
    async function load(file) {
      const chosen=p.waitForEvent('filechooser')
      await p.getByRole('button',{name:/Dateien öffnen/}).click()
      const chooser=await chosen
      assert(chooser.isMultiple())
      await chooser.setFiles(file)
    }
    try {
      await p.goto(url)
      await expect(p.locator('.folder').first()).toBeAttached()
      if(web) {
        await p.evaluate(async()=>{await navigator.serviceWorker.ready})
        await p.reload()
        await p.context().setOffline(true)
      }
      if(kind.startsWith('Batch')) {
        await checkBatch(p,async()=>{
          if(await p.locator('.editor header .back').isVisible()) await p.locator('.editor header .back').click()
          await menu()
          await load(batch(process.env.ONENOTE_BATCH))
        },()=>p.evaluate(async web=>{
          if(!web) return window.nativeInvoke('load_records')
          const scripts=performance.getEntriesByType('resource').filter(r=>r.name.includes('/assets/browser-'))
          for(const script of scripts) {
            const {openBrowserStore}=await import(script.name)
            if(openBrowserStore) return (await openBrowserStore()).entries
          }
          throw Error('Browser store missing')
        },web))
        assert.deepEqual(errors,[])
        assert.deepEqual(outside,[])
        continue
      }
      await menu()
      await load({name:'Fehler.one',mimeType:'application/octet-stream',buffer:Buffer.from('bad')})
      await expect(dialog.getByRole('alert')).toHaveText('OneNote-Datei nicht lesbar.')
      await load(packageFile||sample)
      await expect(dialog).toContainText('Test Page',{timeout:12000})
      if(packageFile) await expect(dialog).toContainText('Projekt › New Section 1')
      await expect(p.getByLabel('Ordnername')).toHaveValue('OneNote')
      await p.getByLabel('Ordnername').fill('Meine Ablage')
      assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
      await button('Importieren').click()
      await expect(dialog).toContainText('Übernommen 1',{timeout:10000})
      await button('Fertig').click()
      await expect(p.locator('.ProseMirror table')).toHaveCount(2)
      await expect(p.locator('.ProseMirror .attachment canvas')).toHaveCount(2)
      await p.reload()
      await expect(p.locator('.folder').first()).toBeAttached()
      await menu()
      const input=(name,buffer=Buffer.from('bad'))=>({name,mimeType:'application/octet-stream',buffer})
      const renamed=input('Büro + März #1.one',noTime)
      if(web) {
        await load([input('Fehler.one'),input('Open Notebook.onetoc2'),renamed])
        await expect(dialog.getByRole('alert')).toContainText('Fehler.one')
        await expect(dialog).not.toContainText('.onetoc2')
      } else await load(renamed)
      await expect(dialog.locator('article h3').first()).toHaveText('Büro + März #1')
      await expect(dialog).toContainText('Bereits vorhanden')
      await expect(button('Importieren')).toHaveCount(0)
      await button('Fertig').click()
      assert(!nativeCalls.some(cmd=>cmd.startsWith('onenote_')))
      assert.deepEqual(errors,[])
      assert.deepEqual(outside,[])
      console.log(kind,'local import, invalid file, root, attachments, reload and repeat OK')
    } catch(e) {
      console.error(kind,(await p.locator('body').innerText()).slice(-660),errors,outside)
      throw e
    } finally {await browser.close()}
  }
  assert.deepEqual(readFileSync(sample),bytes)
} finally {app.httpServer.close()}
