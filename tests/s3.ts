import {expect, type Page} from '@playwright/test'
import type {GatewayAccess} from '../src/rgw'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import type { AddressInfo } from 'node:net'

interface ObjectVersion { bytes: Buffer; etag: string }

// Only the S3 operations used by this preview. A unique loopback server and
// bucket per test, without administrative access to an actual deployment.
export function bucket() {
  const objects = new Map<string,ObjectVersion>()
  const state = {unavailable:false,empty:false,lostReply:false,failures:0,conditional:0,stallMedia:false,stalled:0,
    lists:0,mediaDelay:0,activeMedia:0,peakMedia:0,firstAccess:undefined as ObjectVersion | undefined}
  const server = createServer(async (req,res) => {
    res.setHeader('Access-Control-Allow-Origin','*')
    res.setHeader('Access-Control-Allow-Headers',req.headers['access-control-request-headers'] ?? '*')
    res.setHeader('Access-Control-Allow-Methods','GET, PUT')
    res.setHeader('Access-Control-Expose-Headers','ETag')
    if (req.method === 'OPTIONS') return res.writeHead(204).end()
    if (!req.headers.authorization?.startsWith('AWS4-HMAC-SHA256 Credential=test-device/')) return res.writeHead(403).end()
    if (state.unavailable) { state.failures++; return res.writeHead(503).end() }
    const url = new URL(req.url!,'http://127.0.0.1')
    const key = url.pathname.substring('/dementia-test-local/'.length)
    if(state.stallMedia && key.includes('/media/') && key.endsWith('/1')) {
      state.stalled++
      return res.writeHead(503).end()
    }
    const previous = objects.get(key)
    if (url.searchParams.get('list-type') === '2') {
      state.lists++
      const prefix = url.searchParams.get('prefix')!
      const entries = state.empty ? [] : [...objects.entries()].filter(([k]) => k.startsWith(prefix)).sort()
      return res.end('<ListBucketResult><IsTruncated>false</IsTruncated>' + entries.map(([k,v]) =>
        '<Contents><Key>'+k+'</Key><ETag>'+v.etag+'</ETag></Contents>').join('')+'</ListBucketResult>')
    }
    if (req.method === 'GET') {
      if (state.firstAccess && key==='dementia/v1/access') {
        const stale=state.firstAccess
        state.firstAccess=undefined
        return res.writeHead(200,{ETag:stale.etag}).end(stale.bytes)
      }
      if (!previous) return res.writeHead(404).end()
      return res.writeHead(200,{ETag:previous.etag}).end(previous.bytes)
    }
    if (req.method !== 'PUT') return res.writeHead(405).end()
    if (state.mediaDelay && key.includes('/media/')) {
      state.peakMedia=Math.max(state.peakMedia,++state.activeMedia)
      await new Promise(resolve=>setTimeout(resolve,state.mediaDelay))
      state.activeMedia--
    }
    const chunks:Buffer[] = []
    for await (const chunk of req) chunks.push(chunk)
    const bytes = Buffer.concat(chunks)
    if (createHash('sha256').update(bytes).digest('hex') !== req.headers['x-amz-content-sha256']) return res.writeHead(400).end()
    if (!req.headers['if-match'] && req.headers['if-none-match'] !== '*') return res.writeHead(428).end()
    if (objects.get(key)?.etag !== req.headers['if-match']) return res.writeHead(412).end()
    if (previous) state.conditional++
    const etag = '"' + createHash('md5').update(bytes).digest('hex') + '"'
    objects.set(key,{bytes,etag})
    if (state.lostReply) { state.lostReply = false; state.failures++; return res.writeHead(503).end() }
    res.writeHead(200,{ETag:etag}).end()
  })
  return {server,objects,state,endpoint:''}
}

export async function startBucket() {
  const s3=bucket()
  await new Promise<void>(resolve=>s3.server.listen(0,'127.0.0.1',resolve))
  s3.endpoint='http://127.0.0.1:'+(s3.server.address() as AddressInfo).port
  return s3
}
const button = (p:Page,name:string) => p.getByRole('button',{name,exact:true})
const field = (p:Page,name:string) => p.getByLabel(name,{exact:true})
const status = (p:Page) => button(p,'Abgleich')
export async function connected(p:Page) {
  await expect(status(p)).toHaveText('Abgeglichen',{timeout:8500})
}
export async function configure(p:Page, endpoint:string, code?:string, access?:GatewayAccess) {
  await p.addInitScript(()=>localStorage.setItem('dementia.localOnly','1'))
  await p.goto(p.url()==='about:blank' ? '/' : p.url())
  await status(p).click()
  await p.getByText('Eigener S3-Speicher').click()
  await button(p,code ? 'Gerät verbinden oder wiederherstellen' : 'Neuen Speicher einrichten').click()
  await field(p,'S3-Adresse').fill(endpoint)
  await field(p,'Bucket').fill(access?.bucket ?? 'dementia-test-local')
  if (access) await field(p,'Region').fill(access.region)
  if (access?.sessionToken) await field(p,'Sitzungstoken (optional)').fill(access.sessionToken)
  await field(p,'Zugangskennung').fill(access?.accessKeyId ?? 'test-device')
  await field(p,'Geheimer Zugangsschlüssel').fill(access?.secretAccessKey ?? 'Testzugang-7712')
  if (code) await field(p,'Geräte- oder Wiederherstellungscode').fill(code)
  else {
    await field(p,'Code sicher verwahrt').check()
    code = await field(p,'Wiederherstellungscode').inputValue()
    await button(p,'Einrichten').click()
    await connected(p)
    return code
  }
  await button(p,'Verbinden').click()
  return code
}
