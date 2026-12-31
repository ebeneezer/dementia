import {chromium,expect} from '@playwright/test'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'

const [exe,phase]=process.argv.slice(2)
assert(process.platform==='win32' && process.env.RUNNER_ENVIRONMENT==='github-hosted' && process.env.DEMENTIA_LOCAL_ONLY==='1')
const port=9222
const app=spawn(exe,[],{env:{...process.env,
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:`--remote-debugging-port=${port} --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE *.localhost" --disable-background-networking`}})
const stopped=once(app,'exit')
let browser
try {
  for(let i=0;i<100 && !browser;i++){
    assert.equal(app.exitCode,null,'App stopped during startup')
    browser=await chromium.connectOverCDP('http://127.0.0.1:'+port,{timeout:3000}).catch(()=>undefined)
    if(!browser) await wait(300)
  }
  assert(browser,'WebView2 unavailable')
  const context=browser.contexts()[0]
  const page=context.pages()[0] ?? await context.waitForEvent('page',{timeout:15000})
  page.setDefaultTimeout(15000)
  page.on('pageerror',error=>console.error(error.message))
  await page.waitForURL(/^https?:\/\/tauri\.localhost/)
  console.log(phase,await page.evaluate(()=>[navigator.userAgent,innerWidth,innerHeight,devicePixelRatio]))
  assert(await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('local_only')))
  const title='Einkauf Samstag'
  const edit=page.locator('.ProseMirror')
  if(phase==='missing'){
    await expect(page.locator('.startup[role=alert]')).toBeVisible()
    await expect(edit).toHaveCount(0)
  } else {
    if(phase==='write'){
      await page.getByRole('button',{name:/^(New Note|Neue Notiz)$/}).click()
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
} finally {
  await browser?.close()
  if(app.exitCode===null) app.kill()
  await stopped
}
