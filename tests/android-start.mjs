import {androidLock} from './android-lock.mjs'
import {attachments,checkAudio} from './android-attachments.mjs'
// Exercise the packaged ARM64 app, including Activity, WebView and Keystore.
// Only use an offline, disposable phone emulator. No pm clear or uninstall.
import {scan} from './android-scan.mjs'
import { _android, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { basename, dirname, join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const [apk, mode] = process.argv.slice(2)
const seed = mode === '--seed'
// A broken predecessor cannot create the fixture. Test its update with a
// new note on the first successful launch, then read it back on the second.
const recovery = mode === '--recover'
assert(apk && (!mode || seed || recovery), 'node tests/android-start.mjs <APK> [--seed|--recover]')
// The previous APK is an immutable upgrade fixture and may contain DWARF.
// Reject new previews with embedded Rust debug information before installing.
if(process.env.CI && !seed && basename(apk)==='candidate.apk') {
  const library=execFileSync('unzip',['-p',apk,'lib/arm64-v8a/libdementia_app.so'],{maxBuffer:256*1024*1024})
  assert(!library.includes(Buffer.from('.debug_info\0')), 'Rebuild with CARGO_PROFILE_DEV_DEBUG=0')
}
const serial = process.env.ANDROID_SERIAL
assert.match(serial ?? '', /^emulator-\d+$/, 'ANDROID_SERIAL des Testemulators angeben')
const pkg = 'io.github.ebeneezer.dementia'
const marker = 'Dementia APK upgrade test'
const timeout = process.env.CI ? 30_000 : 600_000
const adb = (...args) => execFileSync('adb', ['-s',serial,...args], {
  encoding:'utf8', timeout,
}).trim()
const shell = (...args) => adb('shell',...args)
assert.equal(shell('getprop','ro.kernel.qemu'), '1')
assert.equal(shell('getprop','sys.boot_completed'), '1')
assert.equal(shell('settings','get','global','airplane_mode_on'), '1', 'Flugmodus einschalten')
// The boot service may reapply the previous Wi-Fi setting even after
// sys.boot_completed. Disable it again on this disposable emulator only.
for(let i=0;i<10;i++) {
  if(shell('settings','get','global','wifi_on')==='0' &&
    /wi-?fi is disabled/i.test(shell('cmd','wifi','status'))) break
  shell('svc','wifi','disable')
  await new Promise(resolve=>setTimeout(resolve,1000))
}
assert.match(shell('cmd','wifi','status'),/wi-?fi is disabled/i)
assert.equal(shell('settings','get','global','wifi_on'), '0', 'WLAN ausschalten')
const tools = join(process.env.ANDROID_HOME,'build-tools/36.0.0')
const info = execFileSync(join(tools,'aapt'),['dump','badging',apk],{encoding:'utf8'})
assert(info.startsWith("package: name='"+pkg+"' "))
const build = Number(info.match(/versionCode='(\d+)'/)[1])
const sha256 = createHash('sha256').update(readFileSync(apk)).digest('hex')
if(process.env.CI && ['previous.apk','candidate.apk'].includes(basename(apk))) {
  const versions=JSON.parse(readFileSync(new URL('../.github/android-test.json',import.meta.url)))
  const expected=versions[basename(apk,'.apk')]
  assert.equal(sha256,expected.sha256)
  if(expected.build!==undefined) assert.equal(build,expected.build)
}
const installed = () => shell('dumpsys','package',pkg).match(/versionCode=(\d+)/)?.[1]
const previous = Number(installed() ?? 0)
assert(seed ? previous === 0 : previous > 0 && previous < build, 'Falsche Ausgangsversion '+previous)
const staged = '/data/local/tmp/dementia-' + sha256 + '.apk'
adb('push','-Z',apk,staged)
try {
  assert.match(shell('pm','install',...(seed ? [] : ['-r']),staged), /Success/)
} finally {
  shell('rm','-f',staged)
}
assert.equal(Number(installed()),build)
console.log('Android',shell('getprop','ro.build.version.release'),previous,'→',build,sha256)

const checkScan=!seed && build>=3005
const checkMedia=!seed && build>=3006
if(checkScan) shell('pm','grant',pkg,'android.permission.CAMERA')

// The debugging socket can appear before Android creates its page. Playwright
// attaches just once without a timeout, so wait for the app document first.
async function waitForDocument(pid) {
  assert(Number.isInteger(pid) && pid>0)
  const port=adb('forward','tcp:0','localabstract:webview_devtools_remote_'+pid)
  assert(/^\d+$/.test(port))
  try {
    await expect.poll(async()=>{
      try {
        const res=await fetch('http://127.0.0.1:'+port+'/json/list',{
          redirect:'error',signal:AbortSignal.timeout(1500),
        })
        return (await res.json()).some(p=>p.type==='page' && /^https?:\/\/tauri\.localhost(?:[/:]|$)/.test(p.url))
      } catch { return false }
    },{timeout:25000,message:'Waiting for the local Dementia WebView document'}).toBe(true)
  } finally {adb('forward','--remove','tcp:'+port)}
}

// Exercise the packaged WASM worker in the offline Android WebView. Like
// the OCR fixtures, the public sample is retrieved by the CI host only.
async function oneNote(page) {
  const sample=(path,sha)=>{
    const buffer=execFileSync('curl',['-fsSL','--retry','3','--max-time','15',
      'https://raw.githubusercontent.com/msiemens/onenote.rs/10dc1644ebfb12d057bbe8a47513e0757cf05e8b/crates/parser/tests/samples/'+encodeURI(path)])
    assert.equal(createHash('sha256').update(buffer).digest('hex'),sha)
    return {name:basename(path),mimeType:'application/octet-stream',buffer}
  }
  const files=[sample('New Section 1.one','e9ec2cc5e234681a3d701145aefcf0c19aea4d2981929da227d103d2dc44aff9')]
  if(build>=5002) files[0].name='Büro + März #1.one'
  if(build>=5001) files.push(sample('onenote-2016/OneWithFileData.one','26ec59da7bb81c48e8f41554d06d381b53f88166727eed231baa665d9833266e'))
  await page.locator('.editor header .back').click()
  await page.getByRole('button',{name:/List Options|Listenoptionen/i}).click()
  await page.getByRole('button',{name:/Import Notes|Notizen importieren/i}).click()
  const dialog=page.locator('dialog.oneNote')
  await dialog.locator('input[type=file]').setInputFiles(files)
  await expect(dialog).toContainText('Test Page',{timeout:15000})
  if(build>=5002) await expect(dialog.locator('h3')).toContainText(['Büro + März #1'])
  await dialog.locator('.importTarget input').fill('OneNote Android')
  await dialog.getByRole('button',{name:/^(Import|Importieren)$/i}).click()
  await expect(dialog).toContainText(new RegExp('(Imported|Übernommen) '+files.length),{timeout:15000})
  assert(await page.evaluate(async multiple=>{
    const records=await window.__TAURI_INTERNALS__.invoke('load_records')
    const note=records.find(r=>r.blocks?.[0]?.runs?.[0]?.text==='Test Page')
    const section=records.find(r=>r.id===note?.folder)
    if(multiple) {
      const sibling=records.find(r=>r.parent===section?.parent && r.name==='OneWithFileData')
      const doc=sibling && records.find(r=>r.folder===sibling.id)
      if(!doc?.blocks.flatMap(b=>b.runs??[]).some(r=>r.file?.name==='testing.docx' && r.file.size===14660)) return false
    }
    return records.some(r=>r.id===section?.parent && r.name==='OneNote Android') &&
      note.blocks.filter(b=>b.kind==='table').length===2 &&
      note.blocks.flatMap(b=>b.runs??[]).filter(r=>r.file).length===2
  },files.length>1))
  console.log('Android offline OneNote worker, root, tables, photo and handwriting OK',files.length,'files')
}

async function start(create,offline=false) {
  shell('am','force-stop',pkg)
  console.log(shell('am','start','-W','-n',pkg+'/.MainActivity'))
  const devices = await _android.devices({omitDriverInstall:true})
  try {
    const device = devices.find(d => d.serial() === serial)
    device.setDefaultTimeout(timeout)
    const view = await device.webView({pkg},{timeout})
    console.log('WebView',view.pid())
    await waitForDocument(view.pid())
    const page = await view.page()
    page.setDefaultTimeout(timeout)
    await expect(page.locator('.workspace[data-pane=folders] .folder').first()).toBeVisible({timeout})
    await expect(page.locator('.buildNumber')).toHaveText('Build '+build)
    console.log('Ordnerübersicht',build)
    assert(await page.evaluate(() => !!window.__TAURI_INTERNALS__))
    await page.locator('.folders .folder').first().click()
    if (create) {
      await page.locator('.notes footer button').last().click()
      await page.locator('.ProseMirror').fill(marker)
    } else {
      await page.locator('.row').filter({hasText:marker}).click()
    }
    await expect(page.locator('.ProseMirror')).toHaveText(marker,{timeout})
    console.log('Testnotiz im Editor sichtbar')
    await expect.poll(() => page.evaluate(async text => {
      const records = await window.__TAURI_INTERNALS__.invoke('load_records')
      return records.some(r => r.kind === 'document' && r.blocks[0].runs[0]?.text === text)
    }, marker),{timeout}).toBe(true)
    if(checkScan) {
      await scan(page,offline,checkMedia)
      await expect(page.locator('.ProseMirror')).toHaveText(marker,{timeout})
      if(checkMedia) await attachments(page,adb,offline)
      if(offline && build>=5007) await checkAudio(page)
      if(offline && build>=4002) await androidLock(page,adb)
      if(offline && build>=5000) await oneNote(page)
    }
    console.log('Build',build,'Ordnerübersicht und native Testnotiz OK, PID',shell('pidof',pkg))
  } finally {
    await Promise.all(devices.map(d => d.close()))
  }
}

await start(seed || recovery)
if (!seed) {
  await start(false,true)
  writeFileSync(join(dirname(apk),'android-start.json'),JSON.stringify({
    sha256,build,previous,starts:2,recovery,ocr:checkScan,gallery:checkMedia,cameraRetry:checkMedia,nativeLock:build>=4002,oneNote:build>=5000,
  })+'\n')
}
