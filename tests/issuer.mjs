import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {http,storage} from '../server/issuer.mjs'
import {review} from '../server/inactivity.mjs'

const random=()=>randomBytes(32).toString('hex')
const verifier=p=>createHash('sha256').update(p).digest('hex')
const buckets=Array.from({length:2},()=> 'dementia-auto-'+random().slice(0,24))
const manifest=(owner,device)=>{
  const storage={owner:verifier(owner)}
  if(device) storage[randomUUID()]=verifier(device)
  return {version:1,storage,envelopes:Object.fromEntries(Object.keys(storage).map(id=>[id,'abcdefghijklmnop.'+random()]))}
}
async function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'dementia-issuer-test-'))
  t.after(()=>rmSync(dir,{recursive:true}))
  const activityPath=join(dir,'activity.json')
  const files=new Map()
  const signer={
    async fetch(url,{method,headers,body}) {
      const current=files.get(url)
      if(method==='GET') return current ? current.clone() : new Response('<Code>NoSuchKey</Code>',{status:404})
      assert.equal(method,'PUT')
      if(current ? headers['If-Match']!==current.headers.get('etag') : headers['If-None-Match']!=='*') {
        return new Response(null,{status:412})
      }
      const result=new Response(body,{headers:{ETag:'"'+random().slice(0,32)+'"'}})
      files.set(url,result)
      return result.clone()
    },
    sign(url,{method,headers}) {return new Request(url,{method,headers})},
  }
  const api=storage({buckets,activityPath},signer)
  await api.load()
  return {...api,activityPath,files,restart:()=>storage({buckets,activityPath},signer)}
}
test('concurrent retries, hard capacity, restart and isolated scopes',async t=>{
  const {execute,load,files}=await fixture(t)
  const proof=random()
  const claim={op:'claim',proof}
  const reservations=await Promise.all([execute(claim),execute(claim),execute({...claim,proof:random()})])
  assert.deepEqual(reservations.map(x=>x.bucket),[buckets[0],...buckets])
  assert.equal(files.size,2)
  await assert.rejects(execute({...claim,proof:random()}),{status:409})
  await load()
  assert.deepEqual(await execute(claim),reservations[0])
  const request={op:'sign',proof,method:'GET',path:'/dementia/v1/access',bucket:buckets[0]}
  await assert.rejects(execute({...request,bucket:buckets[1]}),{status:403})
  await assert.rejects(execute({...request,proof:random()}),{status:403})
  for (const path of ['/dementia/v1/claim','/', '?policy', '/dementia/v1/records/'+randomUUID()+'?acl']) {
    await assert.rejects(execute({...request,path}),{status:400})
  }
  await assert.rejects(execute({...request,method:'DELETE'}),{status:400})
  await assert.rejects(execute({...request,method:'PUT'}),{status:400})
  const put={...request,method:'PUT',path:'/dementia/v1/records/'+randomUUID(),digest:random()}
  await assert.rejects(execute(put),{status:400})
  const {headers}=await execute({...put,condition:'*'})
  assert.equal(headers['if-none-match'],'*')
  assert.equal(headers['x-amz-content-sha256'],put.digest)
})
test('grants, revocation and owner rotation survive an issuer restart',async t=>{
  const {execute,load,files}=await fixture(t)
  const proof=random(), next=random(), device=random()
  const {bucket}=await execute({op:'claim',proof})
  const req={op:'publish',proof,bucket,base:null,data:manifest(proof,device)}
  const {etag}=await execute(req)
  await load()
  assert.equal((await execute({op:'open',proof:device})).bucket,bucket)
  await assert.rejects(execute({...req,base:etag,proof:device}),{status:403})
  await assert.rejects(execute(req),{status:409})
  await execute({...req,base:etag,data:manifest(next)})
  await load()
  for (const old of [proof,device]) await assert.rejects(execute({op:'open',proof:old}),{status:403})
  assert.equal((await execute({op:'open',proof:next})).bucket,bucket)
  for(const f of files.values()) {
    const data=await f.clone().text()
    for (const value of [proof,next,device]) assert(!data.includes(value))
  }
})
test('listing is not activity, interactive access is, missing dates are never expired',async t=>{
  const {execute,activityPath}=await fixture(t)
  const proof=random()
  const now=Date.now
  let time=Date.parse('2028-01-31T12:00:00Z')
  Date.now=()=>time
  try {
    const {bucket}=await execute({op:'claim',proof})
    const stamps=()=>JSON.parse(readFileSync(activityPath,'utf8'))
    const then=time
    time+=180000
    await execute({op:'sign',proof,bucket,path:'?list-type=2&prefix=dementia%2Fv1%2F&max-keys=1000',method:'GET'})
    assert.equal(stamps()[bucket],then)
    const expiry=Date.parse('2028-02-29T12:00:00Z')
    assert.deepEqual(review(buckets,stamps(),expiry).map(a=>a.status),['review','unknown'])
    await execute({op:'active',proof,bucket})
    assert.equal(stamps()[bucket],time)
    assert.equal(review(buckets,stamps(),expiry)[0].status,'active')
  } finally {Date.now=now}
})
test('HTTP interface refuses unlisted origins and never caches credentials',async t=>{
  const server=http(await fixture(t)).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port+'/v1/storage'
  const submit=origin=>fetch(url,{method:'POST',headers:{origin,'content-type':'application/json'},
    body:JSON.stringify({op:'claim',proof:random()})})
  assert.equal((await submit('https://example.org')).status,403)
  const ok=await submit('tauri://localhost')
  assert.equal(ok.status,200)
  assert.equal(ok.headers.get('cache-control'),'no-store')
  assert.equal(ok.headers.get('access-control-allow-origin'),'tauri://localhost')
  assert.deepEqual(await ok.json(),{bucket:buckets[0]})
})
test('empty reservations survive restart without rights, release needs both proofs and is idempotent',async t=>{
  const {execute,files,restart,activityPath}=await fixture(t)
  const pending=random(), target=random(), third=random()
  const held=await execute({op:'reserve',proof:pending})
  assert.deepEqual(held,{bucket:buckets[0],provisional:true})
  assert.equal(files.size,0)
  assert(!readFileSync(activityPath+'.reservations','utf8').includes(pending))
  const {execute:again}=restart()
  assert.deepEqual(await again({op:'reserve',proof:pending}),held)
  await assert.rejects(again({op:'open',proof:pending}),{status:403})
  await assert.rejects(again({op:'sign',method:'GET',path:'/dementia/v1/access',bucket:held.bucket,proof:pending}),{status:403})
  const {bucket}=await again({op:'claim',proof:target})
  const release={op:'release',reservation:pending,proof:target}
  await assert.rejects(again(release),{status:403})
  await again({op:'publish',bucket,proof:target,base:null,data:manifest(target)})
  await again({...release,reservation:random()})
  await assert.rejects(again({op:'reserve',proof:third}),{status:409})
  await again(release)
  assert.deepEqual(await again({op:'reserve',proof:third}),held)
  await again(release)
  await assert.rejects(again({op:'reserve',proof:pending}),{status:409})
  await again({op:'claim',proof:third},()=>assert.fail('promotion must not consume a second slot'))
  await again({...release,reservation:third})
  assert.deepEqual(await restart().execute({op:'open',proof:third}),{bucket:held.bucket})
  assert.equal(files.size,3)
})
test('only an unclaimed reservation can expire after a calendar month',async t=>{
  const {execute}=await fixture(t)
  const now=Date.now
  try {
    Date.now=()=>Date.parse('2028-01-31T12:00:00Z')
    const proof=random()
    const {bucket}=await execute({op:'claim',proof})
    const held=await execute({op:'reserve',proof:random()})
    Date.now=()=>Date.parse('2028-02-29T11:59:59Z')
    await assert.rejects(execute({op:'reserve',proof:random()}),{status:409})
    Date.now=()=>Date.parse('2028-02-29T12:00:00Z')
    assert.deepEqual(await execute({op:'reserve',proof:random()}),held)
    assert.deepEqual(await execute({op:'open',proof}),{bucket})
  } finally {Date.now=now}
})
test('QR delivery requires an active sender and a separate receiver, expires or cancels and is single-use',async t=>{
  const {execute}=await fixture(t)
  const proof=random(), recipient=random(), box='abcdefghijklmnop.'+random()
  const op='qr', ticket=verifier(recipient)
  const show={op,action:'show',ticket,proof,box}
  const collect={op,action:'collect',ticket,proof:recipient}
  await assert.rejects(execute(show),{status:403})
  const {bucket}=await execute({op:'claim',proof})
  await execute({op:'publish',proof,bucket,base:null,data:manifest(proof)})
  await execute(show)
  await assert.rejects(execute({...collect,proof:random()}),{status:403})
  assert.deepEqual(await execute(collect),{box})
  await assert.rejects(execute(collect),{status:410})
  const request={op,action:'request',proof:random(),ticket}
  await execute(request)
  await assert.rejects(execute(collect),{status:403})
  assert.deepEqual(await execute({...collect,proof:request.proof}),{})
  await assert.rejects(execute({...show,action:'deliver',proof:random()}),{status:403})
  await execute({...show,action:'deliver'})
  await assert.rejects(execute({...show,action:'deliver'}),{status:403})
  assert.deepEqual(await execute({...collect,proof:request.proof}),{box})
  await execute(show)
  await assert.rejects(execute({...collect,action:'cancel'}),{status:403})
  await execute({...show,action:'cancel'})
  await assert.rejects(execute(collect),{status:410})
  await execute(show)
  const now=Date.now
  try {
    Date.now=()=>now()+180001
    await assert.rejects(execute(collect),{status:410})
  } finally {Date.now=now}
})
test('a linked device can append an independent grant but cannot replace owner or peers',async t=>{
  const {execute,restart}=await fixture(t)
  const proof=random(), device=random(), child=random()
  const {bucket}=await execute({op:'claim',proof})
  const data=manifest(proof,device)
  const {etag}=await execute({op:'publish',proof,bucket,base:null,data})
  const parent=Object.keys(data.storage)[1]
  const req={op:'delegate',proof:device,bucket,base:etag,id:randomUUID(),parent,
    recipient:verifier(child),box:'abcdefghijklmnop.'+random(),envelope:'abcdefghijklmnop.'+random()}
  await assert.rejects(execute({...req,parent:'owner'}),{status:403})
  await assert.rejects(execute({...req,id:'owner'}),{status:400})
  await assert.rejects(execute({...req,id:parent}),{status:400})
  await assert.rejects(execute({...req,base:null}),{status:409})
  await execute(req)
  const api=restart()
  for (const p of [proof,device,child]) assert.deepEqual(await api.execute({op:'open',proof:p}),{bucket})
})
test('a displayed offer requires one scanner and explicit delivery by the original sender',async t=>{
  const {execute}=await fixture(t)
  const proof=random(),other=random(),qr=random(),receiver=random()
  const {bucket}=await execute({op:'claim',proof})
  await execute({op:'publish',proof,bucket,base:null,data:manifest(proof,other)})
  const offer={op:'qr',action:'offer',ticket:verifier(qr),proof}
  const scan={...offer,action:'scan',proof:qr,recipient:verifier(receiver)}
  const deliver={...offer,action:'deliver',box:'abcdefghijklmnop.'+random()}
  const read={...offer,action:'collect',proof:receiver}
  const pending=()=>execute({...offer,action:'pending'})
  await assert.rejects(execute({...offer,proof:random()}),{status:403})
  await execute(offer)
  assert.deepEqual(await pending(),{pending:true,scanned:false,device:undefined})
  await assert.rejects(execute(deliver),{status:403})
  await assert.rejects(execute({...scan,proof:random()}),{status:403})
  await execute(scan)
  await execute(scan)
  assert.deepEqual(await pending(),{pending:true,scanned:true,device:undefined})
  await assert.rejects(execute({...scan,recipient:random()}),{status:410})
  assert.deepEqual(await execute(read),{})
  await assert.rejects(execute({...deliver,proof:other}),{status:403})
  await execute(deliver)
  await execute({...offer,action:'cancel'})
  await assert.rejects(execute({...read,proof:qr}),{status:403})
  assert.deepEqual(await execute(read),{box:deliver.box})
  await assert.rejects(execute(read),{status:410})
  await execute(offer)
  await execute(scan)
  await execute({...read,action:'cancel'})
  await assert.rejects(execute(deliver),{status:410})
})
test('a reserved owner can show a QR without claiming storage or delivering grants',async t=>{
  const {execute,files}=await fixture(t)
  const proof=random()
  await execute({op:'reserve',proof})
  for(const name of ['Mac','Windows','Browser','Android','Windows 11']) {
    const qr=random(),recipient=random()
    const offer={op:'qr',action:'offer',ticket:verifier(qr),proof}
    await execute(offer)
    const scan={...offer,action:'scan',proof:qr,recipient}
    await execute({...scan,device:name})
    await execute({...scan,device:'iPhone'}) // A retry cannot rename the first scanner.
    assert.deepEqual(await execute({...offer,action:'pending'}),
      {pending:true,scanned:true,device:name==='Windows 11'?undefined:name})
    await assert.rejects(execute({...offer,action:'deliver',box:'abcdefghijklmnop.'+random()}),{status:403})
    await execute({...offer,action:'cancel'})
  }
  assert.equal(files.size,0)
})
test('media paths are scoped and immutable',async t=>{
  const {execute}=await fixture(t)
  const proof=random()
  const {bucket}=await execute({op:'claim',proof})
  const base='/dementia/v1/media/'+randomUUID()+'/'
  const req={op:'sign',method:'PUT',bucket,proof,condition:'*',path:base+'0',digest:random()}
  await execute(req)
  await execute({...req,method:'GET'})
  await assert.rejects(execute({...req,condition:'"'+random().slice(0,32)+'"'}))
  for(const suffix of ['-1','abc','0/x','1?x','../records','000','1048576']) {
    await assert.rejects(execute({...req,path:base+suffix}))
  }
})
