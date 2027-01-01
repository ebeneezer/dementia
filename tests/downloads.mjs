// Check the public packages and the actual installed Web app on Dev.
import {chromium,devices,expect} from '@playwright/test'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const base='https://ebeneezer.github.io/dementia/'
const expected=process.argv[2] && Number(process.argv[2])
const browser=await chromium.launch()
try {
  const page=await browser.newPage({...devices['Pixel 7'],acceptDownloads:true})
  const response=page.waitForResponse(r=>r.url().startsWith(base+'builds.json?'))
  await page.goto(base)
  const data=await (await response).json()
  await expect(page.locator('main a')).toHaveCount(5)
  await expect(page.locator('a.here')).toContainText('Android')
  assert.deepEqual(Object.keys(data).sort(),['android','ios','mac','web','windows'])
  const ios=await browser.newPage({...devices['iPhone 13'],acceptDownloads:true})
  await ios.goto(base)
  await expect(ios.locator('a.here')).toHaveAttribute('title',data.ios.name)
  await expect(ios.locator('a.here')).toContainText('Signierung erforderlich')
  const tablet=await browser.newPage({...devices['Desktop Safari'],hasTouch:true})
  await tablet.addInitScript(()=>Object.defineProperty(navigator,'maxTouchPoints',{value:5}))
  await tablet.goto(base)
  await expect(tablet.locator('a.here')).toHaveAttribute('title',data.ios.name)
  const mac=await browser.newPage({...devices['Desktop Safari'],acceptDownloads:true})
  await mac.goto(base)
  await expect(mac.locator('a.here')).toHaveAttribute('title',data.mac.name)
  for(const [key,{name,sha256,build,size}] of Object.entries(data)) {
    if(expected) assert.equal(build,expected,key)
    const client=key==='mac'?mac:key==='ios'?ios:page
    const link=client.locator('a[title="'+name+'"]')
    await expect(link).toContainText('Build '+build)
    assert(name.startsWith('Dementia-'+build))
    const [download]=await Promise.all([client.waitForEvent('download',{timeout:90000}),link.click()])
    assert.equal(download.suggestedFilename(),name)
    const path=await download.path()
    const bytes=readFileSync(path)
    assert.equal(bytes.length,size)
    assert.equal(createHash('sha256').update(bytes).digest('hex'),sha256)
    await expect(client.locator('details div')).toContainText(sha256)
    if(key==='ios') {
      const actual=execFileSync('python3',['-B','-c',`
import sys
sys.path.insert(0,'scripts')
from publish_downloads import check_ipa
print(check_ipa(sys.argv[1]))
`,path],{encoding:'utf8'}).trim()
      assert.equal(Number(actual),build)
    }
    if(key==='mac') {
      // Check the installed version even if an older ZIP was renamed.
      const version=execFileSync('python3',['-c',`
import plistlib, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    info=plistlib.loads(archive.read("Dementia.app/Contents/Info.plist"))
    assert info["CFBundleIdentifier"]=="io.github.ebeneezer.dementia"
    assert info["CFBundleVersion"]==info["CFBundleShortVersionString"]
    print(info["CFBundleShortVersionString"])
`,path],{encoding:'utf8'}).trim()
      assert.equal(version,[Math.floor(build/1e6),Math.floor(build/1000)%1000,build%1000].join('.'))
      console.log('Mac app version',version,'OK')
    }
    console.log(name,size,'bytes OK')
  }
  execFileSync(process.execPath,['tests/web-live.mjs',String(data.web.build)],{stdio:'inherit'})
  // Simulate rollout, delayed replies and disconnection without publishing.
  const newer=structuredClone(data)
  newer.android.build++
  newer.android.name='Dementia-'+newer.android.build+'.apk'
  const here=page.locator('a.here')
  await page.route('**/builds.json?*',r=>r.fulfill({json:newer}))
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
  await expect(here).toContainText('Build '+newer.android.build)
  await expect(here).toHaveAttribute('title',newer.android.name)
  await page.route('https://api.github.com/**',r=>r.abort())
  await page.route('**/builds.json?*',r=>r.fulfill({json:data}))
  await page.getByRole('button',{name:'Aktualisieren'}).click()
  await expect(page.getByRole('status')).toContainText('nicht aktualisierbar')
  await expect(here).toHaveAttribute('title',newer.android.name)
  console.log('Open tab, versioned links and stale data handling OK')
} finally {await browser.close()}
