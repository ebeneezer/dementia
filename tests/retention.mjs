import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {storage} from '../server/issuer.mjs'
import {read,save} from '../server/retention.mjs'
import {prune} from '../server/prune.mjs'

const secret=()=>randomBytes(32).toString('hex')
const record=()=> 'dementia/v1/records/'+randomUUID()
const claim='dementia/v1/claim'
const origin='https://dementia.mraus.de/'
const start=Date.parse('2028-01-31T12:00:00Z')
const end=Date.parse('2028-03-01T12:01:00Z')

async function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'dementia-job-'))
  const real=Date.now
  let now=start
  t.after(()=>{Date.now=real;rmSync(dir,{recursive:true})})
  Date.now=()=>now
  const bucket='dementia-auto-'+secret().slice(0,24)
  const config={activityPath:join(dir,'activity.json'),receiptDir:join(dir,'receipts'),buckets:[bucket]}
  mkdirSync(config.receiptDir)
  const files=new Map()
  const deleted=[]
  const client={
    sign:(url,init)=>new Request(url,init),
    async fetch(url,{method,body}) {
      assert(url.startsWith(origin+bucket))
      const q=new URL(url)
      const key=q.pathname.slice(bucket.length+2)
      if(q.search==='?versioning') return new Response('<VersioningConfiguration/>')
      if(q.searchParams.has('list-type')) {
        const offset=Number(q.searchParams.get('continuation-token')??0)
        const more=files.size>offset+2
        let xml='<ListBucketResult><Name>'+bucket+'</Name><IsTruncated>'+more+'</IsTruncated>'
        for(const [k,v] of [...files].slice(offset,offset+2)) {
          xml+='<Contents><Key>'+k+'</Key><ETag>'+v.etag+'</ETag><LastModified>'+new Date(v.time).toISOString()+'</LastModified></Contents>'
        }
        if(more) xml+='<NextContinuationToken>'+(offset+2)+'</NextContinuationToken>'
        return new Response(xml+'</ListBucketResult>',{headers:{date:new Date(now).toUTCString()}})
      }
      if(method==='DELETE') {
        deleted.push(key)
        files.delete(key)
        return new Response(null,{status:204})
      }
      if(method==='PUT') files.set(key,{time:now,etag:'"'+secret().slice(0,32)+'"',body})
      const f=files.get(key)
      return f?new Response(f.body,{headers:{ETag:f.etag}}):new Response('<Code>NoSuchKey</Code>',{status:404})
    }
  }
  const restart=()=>storage(config,client)
  const api=restart()
  const proof=secret()
  await api.execute({op:'claim',proof})
  for(let i=0;i<5;i++) files.set(record(),{time:start,etag:'"'+secret().slice(0,32)+'"'})
  const advance=time=>{now=time}
  return {config,bucket,proof,api,client,advance,files,deleted,restart}
}

test('read at the deadline wins, polling alone does not extend the 30 days',async t=>{
  const {api,proof,bucket,advance}=await fixture(t)
  advance(end-1)
  assert.equal((await api.maintain()).waiting,0)
  const read=api.execute({op:'active',proof,bucket})
  await read
  advance(end)
  assert.equal((await api.maintain()).waiting,0)
  advance(Date.parse('2028-04-01T12:00:00Z'))
  await api.execute({op:'sign',method:'GET',proof,bucket,path:'?list-type=2&prefix=dementia%2Fv1%2F&max-keys=1000'})
  assert.equal((await api.maintain()).waiting,1)
  await assert.rejects(api.execute({op:'active',proof,bucket}),{status:403})
})

test('interruption after a delete, restart, lock, paginated retry and reuse',async t=>{
  const {config,bucket,api,advance,files,client,deleted,proof,restart}=await fixture(t)
  advance(end)
  assert.equal((await api.maintain()).waiting,1)
  await assert.rejects(prune(config,bucket,{async fetch(url,init){
    const res=await client.fetch(url,init)
    if(init.method==='DELETE') throw Error('reply-lost')
    return res
  }}),/reply-lost/)
  assert.equal(files.size,5)
  const next=restart()
  await next.load()
  assert.equal((await next.maintain()).waiting,1)
  await assert.rejects(next.execute({op:'open',proof}),{status:403})
  await assert.rejects(next.execute({op:'reserve',proof:secret()}),{status:409})
  await prune(config,bucket,client)
  assert.equal(files.size,0)
  assert.equal(deleted.at(-1),claim)
  assert.equal((await next.maintain()).finished,1)
  assert.equal((await next.execute({op:'claim',proof:secret()})).bucket,bucket)
  await assert.rejects(next.execute({op:'open',proof}),{status:403})
})

test('invalid activity, changed IDs, new objects and foreign keys stop deletion',async t=>{
  const {config,bucket,api,advance,files,client,deleted,restart}=await fixture(t)
  advance(end)
  save(config.activityPath,{})
  assert.equal((await restart().maintain()).waiting,0)
  save(config.activityPath,{[bucket]:start})
  await api.maintain()
  const newer=record()
  files.set(newer,{time:end,etag:'"x"'})
  await assert.rejects(prune(config,bucket,client),/newer-object/)
  files.delete(newer)
  files.set('foreign',{time:start,etag:'"x"'})
  await assert.rejects(prune(config,bucket,client),/unexpected-key/)
  files.delete('foreign')
  files.get(claim).body=JSON.stringify({owner:secret()})
  await assert.rejects(prune(config,bucket,client),/claim/)
  save(config.activityPath,{[bucket]:end})
  await assert.rejects(prune(config,bucket,client),/activity/)
  assert.deepEqual(deleted,[])
  assert.equal(read(config.activityPath)[bucket],end)
})

test('retirement checks media paths before deleting records and file blocks',async t=>{
  const {config,bucket,api,advance,files,client,deleted}=await fixture(t)
  const key='dementia/v1/media/'+randomUUID()+'/'
  const item={time:start,etag:'"'+secret().slice(0,32)+'"'}
  files.set(key+'0',item)
  files.set(key+'unexpected',item)
  advance(end)
  await api.maintain()
  await assert.rejects(prune(config,bucket,client),/unexpected-key/)
  assert.equal(deleted.length,0)
  files.delete(key+'unexpected')
  await prune(config,bucket,client)
  assert.equal(files.size,0)
})
