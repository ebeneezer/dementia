// Linux WebKit + a private Rust store. Only iOS prompts and file pickers are simulated.
import {webkit,devices,expect} from '@playwright/test'
import {preview} from 'vite'
import {native} from './native.mjs'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const app=await preview({configFile:false,build:{outDir:process.env.DEMENTIA_TEST_DIST||'dist'},
  preview:{host:'localhost',port:4197,strictPort:true}})
const browser=await webkit.launch({executablePath:process.env.WEBKIT_EXECUTABLE||undefined})
try {
  for(const tablet of [false,true]) {
    const page=await browser.newPage({...devices[tablet?'iPad Pro 11':'iPhone 13'],locale:'en-US'})
    page.setDefaultTimeout(9000)
    const problems=[]
    page.on('pageerror',e=>problems.push(e.message))
    const button=name=>page.getByRole('button',{name,exact:true})
    const kind=tablet?'Touch ID':'Face ID'
    const received=[],calls=[]
    let blocks=[],aborted=false,interrupt=true
    const name='Protokoll.png'
    const buffer=Buffer.concat([readFileSync('public/192x192.png'),Buffer.alloc(800000,43)])
    if(tablet) await page.addInitScript(()=>{
      Object.defineProperty(navigator,'platform',{value:'MacIntel'})
      Object.defineProperty(navigator,'userAgent',{value:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15'})
      Object.defineProperty(navigator,'maxTouchPoints',{value:5})
    })
    const store=await native(page,{localOnly:true,biometryKind:kind,
      observe:(cmd,args)=>calls.push(cmd==='read_state' && args.slot==='account'?'read_account':cmd),
      exportCommand(cmd,args){
        if(cmd==='export_begin') {
          assert.deepEqual(args,{name,size:buffer.length})
          blocks=[]
        } else if(cmd==='export_append') {
          assert(args.data.length<=524288)
          if(interrupt && blocks.length===1) {interrupt=false;throw Error('storage')}
          blocks.push(Buffer.from(args.data,'base64'))
        } else if(cmd==='export_abort') {
          aborted=true
          blocks=[]
        } else if(cmd==='export_finish') {
          assert.equal(blocks.length,3)
          assert(buffer.equals(Buffer.concat(blocks)))
          received.push(args.share)
        } else assert.fail(cmd)
      }})
    await page.goto('http://localhost:4197')
    await expect(page.locator('html')).toHaveClass(/ios/)
    if(!tablet) await page.locator('.folder').first().tap()
    await button('Listenoptionen').waitFor()
    // On iPad the list is visible before the startup effect reads the account.
    await expect.poll(()=>calls.includes('read_account')).toBe(true)
    const before=calls.length
    await page.waitForTimeout(3000)
    assert.deepEqual(calls.slice(before),[],'Unexpected native calls in local-only idle state')
    assert.equal(calls.filter(c=>c==='read_account').length,1)
    assert.equal(calls.filter(c=>c==='biometry_kind').length,1)
    assert(!calls.includes('biometric'))
    await button('Listenoptionen').tap()
    await expect(page.getByRole('checkbox',{name:kind+' auf diesem Gerät'})).toBeChecked()
    await page.touchscreen.tap(6,6)
    await button('Neue Notiz').tap()
    await page.locator('.ProseMirror').tap()
    await page.keyboard.insertText('Reise 4016')
    await page.keyboard.press('Enter')
    await button('Anhängen').tap()
    const attach=page.getByRole('menuitem',{name:'Datei anhängen'})
    // Playwright auto-scrolls clipped controls before tapping. The bottom
    // menu item must be visible without scrolling the editor header.
    await expect.poll(()=>attach.evaluate(el=>{
      const r=el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
    })).toBe(true)
    const picker=page.waitForEvent('filechooser')
    await attach.tap()
    await (await picker).setFiles({name,buffer,mimeType:'image/png'})
    await expect(page.locator('.attachment canvas')).toBeVisible()
    await page.waitForFunction(()=>window.dispatchEvent(new Event('beforeunload',{cancelable:true})))
    await page.reload()
    if(!tablet) {
      await page.locator('.folder').first().tap()
      await page.locator('.row').tap()
    }
    await expect(page.locator('.ProseMirror')).toContainText('Reise 4016')
    await page.locator('.attachment').tap()
    const sheet=page.locator('.attachmentTools')
    await sheet.getByRole('button',{name:'Verkleinern'}).tap()
    await expect(page.locator('.attachmentViewer')).toHaveCount(0)
    await sheet.getByRole('button',{name:'Vergrößern'}).tap()
    await expect(page.locator('.attachmentViewer')).toHaveCount(0)
    for(const action of ['Original sichern','Original sichern','Teilen']) {
      await sheet.getByRole('button',{name:action,exact:true}).tap()
      await expect.poll(()=>aborted).toBe(true)
      await expect(sheet.getByRole('button',{name:'Teilen',exact:true})).toBeEnabled()
    }
    assert.deepEqual(received,[false,true])
    assert(!calls.includes('save_export') && !calls.includes('camera_open'))
    assert.deepEqual(problems,[])
    console.log(tablet?'iPadOS desktop UA':'iPhone',kind,'native DE, restart, save, abort, retry and share OK',buffer.length)
    await page.close()
    await store.exit
  }
} finally {await browser.close();await app.close()}
