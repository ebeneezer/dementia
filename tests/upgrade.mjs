// Exercise a real waiting worker with old files isolated on loopback.
import {createServer} from 'node:http'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import {extname} from 'node:path'
import {chromium,expect} from '@playwright/test'
import assert from 'node:assert/strict'
const [previous,current]=process.argv.slice(2)
const version=dir=>Number(dir.match(/Build-(\d+)\/web$/)[1])
assert(version(current)>version(previous))
const cache=readFileSync(current+'/sw.js','utf8').match(/const cacheName = '([^']+)'/)[1]
let root=previous
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.wasm':'application/wasm',
  '.txt':'text/plain','.png':'image/png','.webmanifest':'application/manifest+json'}
const server=createServer((req,res)=>{
  const path=req.url==='/'?'/index.html':req.url
  if(/^\/(assets\/)?[\w.-]+\.[a-z]+$/.test(path) && types[extname(path)]) {
    try {
      const file=readFileSync(root+path)
      res.writeHead(200,{'Content-Type':types[extname(path)],'Cache-Control':'no-cache'})
      return res.end(file)
    } catch { /* 404 */ }
  }
  res.writeHead(404).end()
}).listen(0,'127.0.0.1')
await once(server,'listening')
const url='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch()
try {
  const context=await browser.newContext({locale:'de-DE'})
  await context.addInitScript(()=>localStorage.setItem('dementia.localOnly','1'))
  const check=async(p,dir)=>expect(p.locator('.buildNumber')).toHaveText('Build '+version(dir))
  const marker='Offline beim Versionswechsel'
  const p=await context.newPage()
  await p.goto(url)
  await check(p,previous)
  await p.evaluate(async()=>{await navigator.serviceWorker.ready})
  await p.getByRole('button',{name:'Neue Notiz'}).click()
  await p.keyboard.insertText(marker)
  await expect(p.locator('.row')).toContainText(marker)
  await p.reload()
  await expect(p.locator('.ProseMirror')).toContainText(marker)
  root=current
  await p.reload()
  await expect.poll(()=>p.evaluate(async key=>(await caches.keys()).includes(key) &&
    (await navigator.serviceWorker.getRegistration())?.waiting?.state==='installed',cache),
    {timeout:20000}).toBe(true)
  await p.close()
  const next=await context.newPage()
  await next.goto(url)
  await check(next,current)
  await expect(next.locator('.ProseMirror')).toContainText(marker)
  await context.setOffline(true)
  await next.reload()
  await check(next,current)
  await expect(next.locator('.ProseMirror')).toContainText(marker)
  console.log(version(previous),'→',version(current),'einschließlich Offline-Neustart und Testnotiz OK')
} finally {await browser.close();server.close();server.closeAllConnections()}
