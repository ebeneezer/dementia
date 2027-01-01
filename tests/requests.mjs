// Compare one or two compiled clients against the two dedicated lab buckets.
// The issuer is local. S3 traffic goes over HTTPS to the actual gateway.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium,webkit,expect} from '@playwright/test'
import {preview} from 'vite'
import {http} from '../server/issuer.mjs'
import {lab} from './lab.mjs'
import {native} from './native.mjs'

const [profile,...builds]=process.argv.slice(2)
const platforms={web:null,android:'Android',macos:'MacIntel',windows:'Win32'}
assert(Object.hasOwn(platforms,profile) && builds.length>=1 && builds.length<=2,
  'node tests/requests.mjs web|android|macos|windows <web-dir> [<web-dir>]')
const origin='http://localhost:4173'
const gateway='https://dementia.mraus.de'
const storage=gateway+'/.dementia/v1/storage'

async function measure(page,dir,signer) {
  const button=name=>page.getByRole('button',{name,exact:true})
  const ready=()=>expect(button('Abgleich')).toHaveText('Abgeglichen',{timeout:60000})
  const draft=async()=>{await button('Neue Notiz').click();await wait(600)}
  const discard=async()=>{
    if(profile==='web') return button('Notiz löschen').click()
    await page.locator('.row').first().click({button:'right'})
    await page.getByRole('menuitem',{name:'In den Papierkorb'}).click()
  }
  if(platforms[profile]) {
    await native(page)
    await page.addInitScript(platform=>{
      Object.defineProperty(navigator,'platform',{value:platform})
      if(platform==='Android') window.DementiaFiles={postMessage:s=>{
        if(JSON.parse(s).op==='locale') queueMicrotask(()=>
          window.DementiaFiles.onmessage({data:JSON.stringify({languages:['de-DE']})}))
      }}
    },platforms[profile])
  }

  let counts={},peak=0,firstPart,lastPart
  const active=new Set(),errors=[]
  const count=key=>counts[key]=(counts[key]??0)+1
  page.on('pageerror',error=>errors.push(error.name))
  page.on('request',req=>{
    const url=new URL(req.url())
    if(url.origin!==gateway || url.href===storage || req.method()==='OPTIONS') return
    if(req.method()==='PUT' && url.pathname.includes('/media/')) {
      firstPart??=performance.now()
      active.add(req)
      peak=Math.max(peak,active.size)
      count('media')
    } else count(url.searchParams.has('list-type')?'list':req.method())
  })
  page.on('response',resp=>{
    if(active.delete(resp.request())) lastPart=performance.now()
    if(resp.status()>=400) errors.push(resp.status())
  })
  await page.route(storage,async route=>{
    const payload=route.request().postDataJSON()
    count(payload.op)
    const res=await fetch(signer,{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify(payload)})
    await route.fulfill({status:res.status,body:await res.text(),
      headers:{'content-type':'application/json','access-control-allow-origin':origin}})
  })
  async function sample(action,work) {
    counts={}
    const start=performance.now()
    await work()
    const readyMs=Math.round(performance.now()-start)
    await wait(Math.max(0,5000-readyMs))
    assert.deepEqual(errors,[])
    assert.equal(active.size,0)
    if(action==='attachment') assert.equal(counts.media,10)
    console.log(JSON.stringify({profile,dir,action,total:Object.values(counts).reduce((a,b)=>a+b,0),
      counts,readyMs,windowMs:Math.round(performance.now()-start),
      ...(firstPart===undefined?{}:{peak,mediaMs:Math.round(lastPart-firstPart)})}))
  }
  await page.goto(origin)
  await expect(button('Abgleich')).toHaveText('Bereit')
  await button('Neue Notiz').click()
  await page.keyboard.insertText('Labor')
  await ready()
  await wait(900)
  await sample('idle',async()=>{})
  await draft()
  await sample('draft',async()=>{await discard();await ready()})
  await draft()
  await page.keyboard.insertText('x')
  await ready()
  await page.keyboard.press('Backspace')
  await ready()
  await wait(600)
  await expect(page.locator('.editor .ProseMirror')).toHaveText('')
  await sample('saved',async()=>{await discard();await ready()})
  await sample('typing',async()=>{
    await button('Neue Notiz').click()
    await page.keyboard.type('Testnotiz 12345',{delay:125})
    await ready()
  })
  await sample('attachment',async()=>{
    if(profile==='web') {
      await button('Anhängen').click()
      const pick=page.waitForEvent('filechooser')
      await page.getByText('Datei anhängen',{exact:true}).click()
      await (await pick).setFiles({name:'Probe.bin',mimeType:'application/octet-stream',
        buffer:Buffer.alloc(10_000_000,41)})
    } else await page.evaluate(()=>{
      const dataTransfer=new DataTransfer()
      dataTransfer.items.add(new File([new Uint8Array(10_000_000).fill(41)],'Probe.bin',
        {type:'application/octet-stream'}))
      document.querySelector('.editor .page').dispatchEvent(new DragEvent('drop',
        {dataTransfer,bubbles:true,cancelable:true}))
    })
    await expect(page.locator('.attachment')).toBeVisible({timeout:60000})
    await ready()
  })
}

const {service,cleanup}=await lab(process.env.DEMENTIA_CLOUD_TEST)
const api=http(service).listen(0,'127.0.0.1')
let browser
try {
  await once(api,'listening')
  browser=profile==='macos'?await webkit.launch({executablePath:process.env.WEBKIT_EXECUTABLE}):await chromium.launch()
  for(const dir of builds) {
    const app=await preview({configFile:false,build:{outDir:dir},preview:{host:'localhost',port:4173,strictPort:true}})
    try {
      const page=await browser.newPage({locale:'de-DE',serviceWorkers:'block'})
      await measure(page,dir,'http://127.0.0.1:'+api.address().port+'/v1/storage')
      await page.close()
    } finally {await app.close()}
  }
} finally {
  await browser?.close()
  api.close()
  api.closeAllConnections()
  await cleanup()
}
