import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setImmediate as tick} from 'node:timers/promises'
import {storage} from '../server/issuer.mjs'
import {provision} from '../server/pool.mjs'
import {prune} from '../server/prune.mjs'
import {read,save} from '../server/retention.mjs'

const secret=()=>randomBytes(32).toString('hex')
const start=Date.parse('2027-01-31T12:00:00Z')
const end=start+30*86400000
function fixture(t,n=0) {
  const dir=mkdtempSync(join(tmpdir(),'dementia-pool-'))
  const clock=Date.now
  let now=start
  t.after(()=>{Date.now=clock;rmSync(dir,{recursive:true})})
  Date.now=()=>now
  const activityPath=join(dir,'activity.json'),receiptDir=join(dir,'receipts')
  mkdirSync(receiptDir)
  const buckets=Array.from({length:n},()=> 'dementia-auto-'+secret().slice(0,24))
  const config={dynamic:true,uid:'prune',allocator:{applicationUid:'signer'},activityPath,receiptDir,buckets}
  const registry=activityPath+'.pool'
  save(registry,{buckets})
  const files=new Map(buckets.map(bucket=>[bucket,new Map()]))
  const policies=new Map()
  const client={async fetch(url,{method,body,headers}) {
    const {pathname,search,searchParams}=new URL(url)
    const [,bucket,...path]=pathname.split('/')
    const key=path.join('/')
    const data=files.get(bucket)
    if(!data) {
      if(method!=='PUT') return new Response('<Code>NoSuchBucket</Code>',{status:404})
      assert(!search && !key && body.includes('default:dementia'))
      files.set(bucket,new Map())
      return new Response()
    }
    const date=new Date(now).toUTCString()
    if(searchParams.has('list-type')) {
      const items=[...data].map(([key,{time}])=>'<Contents><Key>'+key+'</Key><ETag>"'+'a'.repeat(32)+
        '"</ETag><LastModified>'+new Date(time).toISOString()+'</LastModified></Contents>')
      return new Response('<ListBucketResult><Name>'+bucket+'</Name><IsTruncated>false</IsTruncated>'+
        items.join('')+'</ListBucketResult>',{headers:{date}})
    }
    if(search==='?versioning') return new Response('<VersioningConfiguration/>')
    if(search==='?cors') { assert(body.includes('tauri://localhost'));return new Response() }
    if(search==='?policy') {
      if(method==='PUT') policies.set(bucket,body)
      return new Response(policies.get(bucket))
    }
    if(method==='DELETE') {
      if(key) assert(data.delete(key))
      else { assert.equal(data.size,0); files.delete(bucket) }
      return new Response(null,{status:204})
    }
    if(method==='PUT') {
      assert.equal(headers['If-None-Match'],'*')
      assert(!data.has(key))
      data.set(key,{body,time:now})
    }
    if(!data.has(key)) return new Response('<Code>NoSuchKey</Code>',{status:404})
    return new Response(data.get(key).body,{headers:{etag:'"'+'a'.repeat(32)+'"'}})
  }}
  return {config,client,files,policies,registry,advance:v=>{now=v},restart:()=>storage(config,client)}
}

test('ten full buckets, concurrent eleventh claim, safe retry and restart',async t=>{
  const {config,client,files,policies,restart,registry}=fixture(t,10)
  const api=restart()
  const claim={op:'claim',proof:secret()}
  for(const bucket of config.buckets) assert.equal((await api.execute({...claim,proof:secret()})).bucket,bucket)
  assert.deepEqual(await api.execute({...claim,op:'reserve'}),{provisional:true})
  const claims=Promise.all([api.execute(claim),api.execute(claim)])
  await tick()
  const {pending}=read(registry)
  assert(pending)
  await assert.rejects(provision(config,{async fetch(url,init){
    const res=await client.fetch(url,init)
    if(init.method==='PUT') throw Error('lost-reply')
    return res
  }}),/lost-reply/)
  await provision(config,client)
  const [{bucket},retry]=await claims
  assert.equal(bucket,retry.bucket)
  assert.equal(files.size,11)
  assert.equal(read(registry).buckets.length,11)
  const {Statement}=JSON.parse(policies.get(bucket))
  assert.equal(Statement.filter(r=>r.Principal.AWS.endsWith('/signer')).length,2)
  assert.deepEqual(Statement.filter(r=>r.Action.includes('s3:DeleteBucket')).map(r=>r.Principal.AWS),['arn:aws:iam:::user/prune'])
  assert.equal((await restart().execute({...claim,op:'open'})).bucket,bucket)
})

test('old reservations migrate, empty profiles stay virtual and can still offer QR pairing',async t=>{
  const {config,files,restart,advance}=fixture(t,1)
  const proof=secret(),owner=createHash('sha256').update(proof).digest('hex')
  const file=config.activityPath+'.reservations'
  save(file,{[config.buckets[0]]:{owner,last:start}})
  const api=restart()
  await api.execute({op:'qr',action:'offer',ticket:secret(),proof})
  for(let i=0;i<20;i++) await api.execute({op:'reserve',proof:secret()})
  assert.equal(files.size,1)
  assert.equal(files.get(config.buckets[0]).size,0)
  assert.equal(Object.keys(read(file)).length,21)
  advance(end)
  await api.maintain()
  assert.deepEqual(read(file),{})
  await assert.rejects(api.execute({op:'qr',action:'offer',ticket:secret(),proof}),{status:403})
})

for(const vacant of [true,false]) test('physical expiry and lost DELETE response, vacant='+vacant,async t=>{
  const {config,client,files,restart,advance,registry}=fixture(t,1)
  const api=restart(),bucket=config.buckets[0]
  await api.load()
  if(!vacant) await api.execute({op:'claim',proof:secret()})
  advance(end+59999)
  assert.equal((await api.maintain()).waiting,0)
  advance(end+60000)
  assert.equal((await api.maintain()).waiting,1)
  if(vacant) {
    files.get(bucket).set('dementia/v1/claim',{time:start,body:'{}'})
    await assert.rejects(prune(config,bucket,client),/not-empty/)
    files.get(bucket).clear()
  }
  await assert.rejects(prune(config,bucket,{async fetch(url,init) {
    const res=await client.fetch(url,init)
    if(init.method==='DELETE' && url.endsWith(bucket)) throw Error('lost-reply')
    return res
  }}),/lost-reply/)
  assert.equal(files.size,0)
  await assert.rejects(prune(config,bucket,{fetch:async()=>new Response('404',{status:404})}),/list-404/)
  await prune(config,bucket,client)
  assert.equal((await restart().maintain()).finished,1)
  assert.deepEqual(read(registry).buckets,[])
  assert.deepEqual(read(config.activityPath),{})
  await restart().load()
})

test('a late creation is collected and expires even if the client never retries',async t=>{
  const {config,client,restart,advance,registry,files}=fixture(t)
  save(registry,{buckets:[],pending:randomUUID()})
  await provision(config,client)
  const api=restart()
  await api.maintain()
  const [bucket]=read(registry).buckets
  assert(files.has(bucket))
  advance(end+60000)
  assert.equal((await api.maintain()).queued,1)
  await prune(config,bucket,client)
  assert.equal((await api.maintain()).finished,1)
  assert.equal(files.size,0)
})

test('unclaimed bucket with unexpected data is neither assigned nor removed',async t=>{
  const {config,files,advance,restart}=fixture(t,2)
  const [foreign,free]=config.buckets
  files.get(foreign).set('foreign',{time:start,body:'unknown'})
  const api=restart()
  assert.equal((await api.execute({op:'claim',proof:secret()})).bucket,free)
  advance(end+60000)
  assert.equal((await api.maintain()).queued,1)
  assert.deepEqual(Object.keys(read(config.activityPath+'.retiring')),[free])
})
