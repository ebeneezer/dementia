// Acceptance probe for the public page. No repository token or local service.
import {chromium,devices,expect} from '@playwright/test'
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
  await expect(page.locator('main a')).toHaveCount(4)
  await expect(page.locator('a.here')).toContainText('Android')
  assert.deepEqual(Object.keys(data).sort(),['android','mac','web','windows'])
  for(const [key,{name,sha256,build,size}] of Object.entries(data)) {
    if(expected) assert.equal(build,expected,key)
    const link=page.locator('a[title="'+name+'"]')
    await expect(link).toContainText('Build '+build)
    assert(name.startsWith('Dementia-'+build))
    const [download]=await Promise.all([page.waitForEvent('download',{timeout:90000}),link.click()])
    assert.equal(download.suggestedFilename(),name)
    const bytes=readFileSync(await download.path())
    assert.equal(bytes.length,size)
    assert.equal(createHash('sha256').update(bytes).digest('hex'),sha256)
    console.log(name,size,'bytes OK')
  }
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
