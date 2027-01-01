import * as desktop from './desktop.ts'
import {chromium,expect} from '@playwright/test'
import {mkdirSync,writeFileSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'

// Capture only synthetic editor scenarios in this disposable user account.
async function observe(page,step) {
  const snapshot=await page.locator('.ProseMirror').evaluate(editor=>{
    const selection=window.getSelection()
    const lines=[...editor.querySelectorAll('p')]
    const point=(node,offset)=>[lines.findIndex(p=>p.contains(node)),offset]
    return {
      dark:matchMedia('(prefers-color-scheme: dark)').matches,
      focus:document.activeElement===editor?'editor':document.activeElement.className,
      anchor:point(selection.anchorNode,selection.anchorOffset),
      head:point(selection.focusNode,selection.focusOffset),
      selected:selection.toString(),
      lines:lines.map(p=>[p.textContent,p.dataset.style,p.dataset.kind]),
      tools:[...document.querySelectorAll('.editor header button')].filter(el=>el.offsetWidth).map(el=>el.ariaLabel)
    }
  })
  mkdirSync('evidence',{recursive:true})
  writeFileSync('evidence/'+step+'.json',JSON.stringify(snapshot,null,2))
  await page.screenshot({path:'evidence/'+step+'.png'})
  console.log(step,snapshot.focus,snapshot.anchor,snapshot.head,snapshot.selected)
}

const [exe,phase]=process.argv.slice(2)
assert(process.platform==='win32' && process.env.RUNNER_ENVIRONMENT==='github-hosted' && process.env.DEMENTIA_LOCAL_ONLY==='1')
const port=9222
const app=spawn(exe,[])
const stopped=once(app,'exit')
let browser
try {
  for(let i=0;i<100 && !browser;i++){
    assert.equal(app.exitCode,null,'App stopped during startup')
    browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:3000}).catch(()=>undefined)
    if(!browser) await wait(300)
  }
  assert(browser,'WebView2 unavailable')
  console.log('WebView2',browser.version())
  const context=browser.contexts()[0]
  const page=context.pages()[0] ?? await context.waitForEvent('page',{timeout:15000})
  page.setDefaultTimeout(15000)
  page.on('pageerror',error=>console.error(error.message))
  await page.waitForURL(/^https?:\/\/tauri\.localhost/)
  console.log(phase,await page.evaluate(()=>[navigator.userAgent,innerWidth,innerHeight,devicePixelRatio]))
  assert(await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('local_only')))
  const title='Einkauf Samstag'
  const edit=page.locator('.ProseMirror')
  console.log('Windows locales',await page.evaluate(async()=>[
    await window.__TAURI_INTERNALS__.invoke('languages'),
    await window.__TAURI_INTERNALS__.invoke('regional_locale'),document.documentElement.lang]))
  if(['shoppingList','addApples','findApples','project'].includes(phase)){
    await expect(page.locator('html')).toHaveAttribute('lang',/^de/)
    if(phase==='shoppingList'){
      await desktop.action(page,'Neuer Ordner').click()
      await desktop.nameItem(page,'Dementia UX')
      await desktop.shoppingList(page,false,step=>observe(page,step))
      await desktop.note(page).click()
      await expect(desktop.note(page)).toBeFocused()
      await observe(page,'11-return')
    } else {
      await desktop[phase](page)
      await observe(page,phase)
    }
    if(phase==='findApples'){
      await expect(desktop.action(page,'Neue Notiz')).toBeVisible()
      await expect(desktop.note(page)).toBeVisible()
      const current=page.locator('time[datetime]')
      const formatted=await current.evaluate(el=>new Intl.DateTimeFormat('de-AT',{dateStyle:'long',timeStyle:'short'}).format(new Date(el.dateTime)))
      await expect(current).toHaveText(formatted)
      assert.equal(await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('regional_locale')),'de-AT')
      console.log('Offline restart, accessible names and regional date OK',formatted)
    }
    await desktop.waitForSave(page)
  } else if(phase==='onenote'){
    const {execFile}=await import('node:child_process')
    const {promisify}=await import('node:util')
    const button=name=>page.getByRole('button',{name,exact:true})
    const open=async()=>{
      await button('Listenoptionen').click()
      await button('Notizen importieren …').click()
      await page.getByRole('button',{name:/Dateien öffnen/}).click()
      await promisify(execFile)('pwsh',['-NoProfile','-File','scripts/windows-dialog.ps1',String(app.pid),'onenote'],{timeout:25000})
      await expect(page.locator('dialog')).toContainText('Test Page',{timeout:10000})
    }
    await open()
    await expect(page.locator('dialog')).toContainText('testing.docx')
    await expect(page.getByLabel('Ordnername')).toHaveValue('OneNote')
    await page.getByLabel('Ordnername').fill('Windows-Import')
    await expect(page.locator('dialog')).toContainText('Handschrift prüfen')
    await button('Importieren').click()
    await expect(page.locator('dialog')).toContainText('Übernommen 2')
    await button('Fertig').click()
    await page.locator('.folders .folder').filter({hasText:'New Section 1'}).click()
    await expect(edit.locator('table')).toHaveCount(2)
    await expect(edit.locator('[role=checkbox]')).toHaveCount(2)
    await expect(edit.locator('.attachment canvas')).toHaveCount(2)
    await edit.locator('td').first().click()
    await page.keyboard.press('End')
    await page.keyboard.insertText(' Windows-Test')
    const records=()=>page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('load_records'))
    await expect.poll(async()=>JSON.stringify(await records())).toContain('Windows-Test')
    await page.reload()
    await open()
    await expect(page.locator('dialog')).toContainText('Andere Fassung behalten')
    await expect(page.getByLabel('Zielordner').locator('option:checked')).toHaveText('Windows-Import')
    await button('Fertig').click()
    const items=await records()
    assert.equal(items.filter(x=>x.kind==='document').length,2)
    const doc=items.find(r=>r.folder===items.find(f=>f.name==='OneWithFileData').id)
    assert(doc.blocks.flatMap(b=>b.runs??[]).some(r=>r.file?.name==='testing.docx' && r.file.size===14660))
    assert(JSON.stringify(items).includes('Windows-Test'))
    console.log('OneNote .one, multiple files, independent import folder, tables, ink, photo, tasks and repeat OK')
  } else if(phase==='pairing'){
    const {pairing}=await import('./windows-pairing.mjs')
    await pairing(page)
  } else if(['media','restore','capture','ocr','offlineOCR'].includes(phase)){
    const features=await import('./windows-media.mjs')
    if(phase==='offlineOCR' || phase==='ocr') await features.ocr(page,phase==='offlineOCR')
    else await features[phase](page,name=>features.saveDialog(app.pid,name))
    await desktop.waitForSave(page)
  } else if(phase==='missing'){
    await expect(page.locator('.startup[role=alert]')).toBeVisible()
    await expect(edit).toHaveCount(0)
  } else {
    await expect(page.getByRole('button',{name:phase==='language'?'Neue Notiz':'New Note',exact:true})).toBeVisible()
    if(phase==='write'){
      await page.getByRole('button',{name:'New Note',exact:true}).click()
      await expect(edit).toBeFocused()
      await page.keyboard.insertText(title)
      await page.keyboard.press('Enter')
      await page.keyboard.insertText('Kaffee und Milch')
    }
    await expect(page.locator('.row')).toHaveCount(1)
    await expect(edit.locator('p')).toHaveText([title,'Kaffee und Milch'])
    // Wait for the acknowledged value in the native store, not a render.
    await expect.poll(()=>page.evaluate(async()=>JSON.stringify(await window.__TAURI_INTERNALS__.invoke('load_records')))).toContain('Kaffee und Milch')
  }
  console.log(phase,'OK')
} catch(error) {
  console.error(phase, String(error).slice(0,2000),error.stack?.split('    at ').slice(1,4))
  process.exitCode=1
} finally {
  await browser?.close()
  if(app.exitCode===null) app.kill()
  await stopped
}
