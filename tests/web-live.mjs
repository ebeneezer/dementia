// Use a disposable local-only profile. The public download and the installed
// Web app can drift independently, even when every archive has the right hash.
import {chromium,expect} from '@playwright/test'
import {createHash,X509Certificate} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const build=Number(process.argv[2])
assert(Number.isSafeInteger(build) && build>0)
const url='https://dev.ts.mraus.de:4174/'
const cert=new X509Certificate(readFileSync(join(homedir(),'.local/state/dementia/preview/dev.ts.mraus.de.pem')))
const pin=createHash('sha256').update(cert.publicKey.export({type:'spki',format:'der'})).digest('base64')
const browser=await chromium.launch({args:['--ignore-certificate-errors-spki-list='+pin]})
try {
  const context=await browser.newContext({locale:'de-DE'})
  await context.addInitScript(()=>localStorage.setItem('dementia.localOnly','1'))
  const page=await context.newPage()
  await page.goto(url)
  assert.equal(page.url(),url)
  const version=()=>expect(page.locator('.buildNumber')).toHaveText('Build '+build)
  await version()
  await expect.poll(()=>page.evaluate(async()=>
    (await navigator.serviceWorker.getRegistration())?.active?.state),{timeout:30000}).toBe('activated')
  const marker='Offline-Test der Web-App'
  await page.getByRole('button',{name:'Neue Notiz',exact:true}).click()
  await page.keyboard.insertText(marker)
  await expect(page.locator('.row')).toContainText(marker)
  await page.reload()
  await expect(page.locator('.ProseMirror')).toContainText(marker)
  await context.setOffline(true)
  await page.reload()
  await version()
  await expect(page.locator('.ProseMirror')).toContainText(marker)
  console.log('Live Web',build,'online and offline with test note OK')
} finally {await browser.close()}
