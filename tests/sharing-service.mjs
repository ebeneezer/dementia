import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,generateKeyPairSync,randomBytes,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {request} from 'node:http'
import {existsSync,mkdirSync,readdirSync,readFileSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {read,save} from '../server/retention.mjs'
import {sharingFixture} from './sharing-service-fixture.mjs'

const random=()=>randomBytes(32).toString('hex')
const hash=value=>createHash('sha256').update(value).digest('hex')
const box=(n=64)=>randomBytes(12).toString('base64url')+'.'+randomBytes(n).toString('base64url')
function identity() {
  const {publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
  return {publicKey:publicKey.export({format:'der',type:'spki'}).toString('base64url'),privateBox:box()}
}
function invite({person},changes={}) {
  const root=changes.root ?? randomUUID()
  return {id:randomUUID(),root,recipient:person,kind:'note',scope:{records:[root],attachments:[]},
    ownerBox:box(),recipientBox:box(),box:box(),...changes}
}
const deny=(promise,status=403)=>assert.rejects(promise,{status})
test('empty profiles receive no sharing identity before publication of their own manifest',async t=>{
  const service=await sharingFixture(undefined,0)
  t.after(()=>service.close())
  assert.equal(service.accounts.length,0)
  assert.equal(service.files.size,0)
  for(const bucket of service.config.buckets) {
    const proof=random()
    const get=()=>service.execute({op:'share',action:'identity',bucket,proof})
    assert.equal((await service.execute({op:'reserve',proof})).bucket,bucket)
    await deny(get())
    await service.execute({op:'claim',proof})
    await deny(get())
    const data={version:1,storage:{owner:hash(proof)},envelopes:{owner:box()}}
    await service.execute({op:'publish',proof,bucket,base:null,data})
    assert.ok((await get()).person)
  }
})

async function fixture(t) {
  const service=await sharingFixture()
  t.after(()=>service.close())
  const clients=[]
  for(const account of service.accounts) {
    const {proof,bucket}=account
    const body=(action,fields={})=>({op:'share',action,bucket,proof,...fields})
    const run=(action,fields)=>service.execute(body(action,fields))
    const {person}=await run('identity')
    const keys=identity()
    assert.deepEqual(await run('identity',keys),{person,...keys})
    clients.push({person,keys,account,run,body})
  }
  const [owner,reader,editor]=clients
  return {...service,owner,reader,editor}
}

test('published accounts alone own one stable identity, lookup never returns a private box',async t=>{
  const {owner,reader,execute,config,files,restart}=await fixture(t)
  const {proof,bucket,etag}=owner.account
  const verify=async()=>{
    assert.deepEqual(await owner.run('identity'),{person:owner.person,...owner.keys})
    assert.deepEqual(await reader.run('lookup',{person:owner.person}),
      {person:owner.person,publicKey:owner.keys.publicKey})
  }
  await verify()
  await deny(owner.run('identity',{proof:random()}))
  await deny(reader.run('identity',{bucket}))
  await deny(owner.run('identity',{...identity(),publicKey:random()}),400)
  await deny(owner.run('identity',{...identity(),privateBox:'not encrypted'}),400)
  await deny(reader.run('lookup',{person:randomUUID()}),404)
  await owner.run('identity',identity())
  await restart()
  await verify()
  const index=readFileSync(config.activityPath+'.shares/index.json','utf8')
  for(const value of [proof,owner.account.code,...owner.account.keys]) assert(!index.includes(value))
  for(const response of files.values()) assert(!response.bytes.toString().includes(owner.keys.privateBox))

  const invitation=invite(reader)
  await owner.run('invite',invitation)
  const next=random(),child=random(),device=randomUUID()
  const data={version:1,storage:{owner:hash(next),[device]:hash(child)},envelopes:{owner:box(),[device]:box()}}
  const result=await execute({op:'publish',proof,bucket,base:etag,data})
  await restart()
  await deny(owner.run('identity'))
  assert.deepEqual(await owner.run('identity',{proof:next}),{person:owner.person,...owner.keys})
  assert.equal((await owner.run('read',{id:invitation.id,proof:child})).envelope,invitation.ownerBox)
  delete data.storage[device]
  delete data.envelopes[device]
  const revoke=execute({op:'publish',proof:next,bucket,base:result.etag,data})
  await Promise.all([revoke,deny(owner.run('read',{id:invitation.id,proof:child}))])
  assert.equal((await owner.run('read',{id:invitation.id,proof:next})).envelope,invitation.ownerBox)
})

test('invitations authorize exactly one person after acceptance and expose only their own envelope',async t=>{
  const {owner,reader,editor,execute,restart}=await fixture(t)
  const message=invite(reader)
  const {id,root,scope}=message
  const created=await owner.run('invite',message)
  assert.equal(created.role,'view')
  assert.equal(created.status,'pending')
  const pending={id,root,kind:'note',role:'view',version:1,rights:1,status:'pending',owner:owner.person,recipient:reader.person}
  assert.deepEqual((await reader.run('list')).shares,[pending])
  assert.deepEqual((await editor.run('list')).shares,[])
  assert.deepEqual((await owner.run('list')).shares,[{...pending,scope}])
  await deny(owner.run('invite',{...message,id:randomUUID()}),409)
  await deny(owner.run('accept',{id}))
  await deny(editor.run('accept',{id,recipient:reader.person}))
  await deny(editor.run('read',{id}))
  await deny(reader.run('read',{id,owner:reader.person}))
  await deny(reader.run('write',{id,box:box(),scope,base:1}))
  await deny(reader.run('role',{id,role:'edit'}))
  await deny(reader.run('revoke',{id}))
  await deny(owner.run('leave',{id}))
  const accepted=await reader.run('accept',{id})
  assert.equal(accepted.version,2)
  assert.equal(accepted.rights,1)
  assert.equal(accepted.status,'accepted')
  assert.deepEqual(await reader.run('accept',{id}),accepted)
  await restart()
  assert.deepEqual(await owner.run('read',{id}),{...accepted,envelope:message.ownerBox,box:message.box})
  assert.deepEqual(await reader.run('read',{id}),{...accepted,envelope:message.recipientBox,box:message.box})
  await deny(reader.run('write',{id,scope,base:2,box:box()}))
  await deny(execute({op:'sign',method:'GET',path:'/dementia/v1/records/'+root,
    bucket:owner.account.bucket,proof:reader.account.proof}))
  await reader.run('leave',{id})
  await deny(reader.run('read',{id}))
  assert.deepEqual((await owner.run('list')).shares,[])
  const second=invite(reader,{root})
  await owner.run('invite',second)
  await owner.run('revoke',{id:second.id})
  await deny(reader.run('accept',{id:second.id}))
})

test('a direct grant and an enclosing folder are independent for each of three accounts',async t=>{
  const {owner,reader,editor,restart}=await fixture(t)
  const note=randomUUID(),folder=randomUUID(),child=randomUUID()
  const direct=invite(reader,{root:note})
  const edit=invite(editor,{root:note,role:'edit'})
  const inherited=invite(reader,{kind:'folder',root:folder,scope:{records:[folder,child,note],attachments:[]}})
  for(const grant of [direct,edit,inherited]) await owner.run('invite',grant)
  for(const {id} of [direct,inherited]) await reader.run('accept',{id})
  const {version}=await editor.run('accept',{id:edit.id})
  await owner.run('revoke',{id:direct.id})
  await restart()
  await deny(reader.run('read',{id:direct.id}))
  await deny(reader.run('read',{id:edit.id}))
  await deny(owner.run('invite',direct),409)
  const [remaining]=(await reader.run('list')).shares
  assert.equal(remaining.root,folder)
  assert(remaining.scope.records.includes(note))
  await editor.run('write',{id:edit.id,scope:edit.scope,base:version,box:box()})
  await owner.run('invite',invite(reader,{root:note}))
  await owner.run('stop',{root:note})
  await deny(editor.run('read',{id:edit.id}))
  assert.deepEqual((await editor.run('list')).shares,[])
  assert.deepEqual((await owner.run('list')).shares,[remaining])
  const scope={records:[child,folder,randomUUID()],attachments:[]}
  await owner.run('write',{id:inherited.id,base:remaining.version,scope,box:box()})
  const moved=await reader.run('read',{id:inherited.id})
  assert.deepEqual(moved.scope.records,scope.records.sort())
  assert(!moved.scope.records.includes(note))
  await owner.run('stop',{root:folder})
  assert.deepEqual((await reader.run('list')).shares,[])
})

test('current role, scope and version decide each write including competing and late offline edits',async t=>{
  const {owner,editor}=await fixture(t)
  const message=invite(editor)
  const {id,scope}=message
  await owner.run('invite',message)
  await editor.run('accept',{id})
  const {version,rights}=await owner.run('role',{id,role:'edit'})
  assert.equal(rights,2)
  assert.equal((await owner.run('role',{id,role:'edit'})).rights,rights)
  const write={id,scope,base:version,box:box()}
  await deny(editor.run('write',{...write,scope:{...scope,attachments:[randomUUID()]}}))
  const [one,two]=await Promise.allSettled([
    editor.run('write',write),owner.run('write',{...write,box:box()}),
  ])
  assert.equal(one.status,'fulfilled')
  assert.equal(two.reason.status,409)
  assert.equal((await owner.run('read',{id})).box,write.box)
  const offline={...write,base:one.value.version,box:box()}
  await owner.run('role',{id,role:'view'})
  await deny(editor.run('write',offline))
  await owner.run('role',{id,role:'edit'})
  await deny(editor.run('write',offline),409)
  const latest=await editor.run('read',{id})
  assert.equal(latest.box,write.box)
  assert.equal(latest.rights,rights+2)
  await owner.run('revoke',{id})
  await deny(editor.run('write',{...offline,base:latest.version}))
  await deny(editor.run('read',{id}))
})

test('only the owner can advance or receive the base for merging consecutive edits',async t=>{
  const {owner,editor,config,restart}=await fixture(t)
  const message=invite(editor,{role:'edit'})
  const {id,scope}=message
  const folder=join(config.activityPath+'.shares',id)
  const saved=()=>readdirSync(folder).filter(name=>name.startsWith('snapshot-')).map(name=>read(join(folder,name)))
  await owner.run('invite',message)
  const accepted=await editor.run('accept',{id})
  const edit={id,scope,base:accepted.version,box:box(),baseBox:box()}
  const first=await editor.run('write',edit)
  const second=await editor.run('write',{...edit,base:first.version,box:box()})
  await restart()
  const latest=await editor.run('read',{id})
  assert(!('baseBox' in latest))
  assert.deepEqual(await owner.run('read',{id}),{...latest,baseBox:message.box,envelope:message.ownerBox})
  assert.deepEqual(saved().sort(),[message.box,latest.box].sort())
  const merged={id,scope,base:second.version,box:box()}
  const next=await owner.run('write',merged)
  assert(!('baseBox' in await owner.run('read',{id})))
  assert.deepEqual(saved(),[merged.box])
  await editor.run('write',{...edit,base:next.version,box:box()})
  assert.equal((await owner.run('read',{id})).baseBox,merged.box)
})

test('only sealed payloads, unambiguous owner scopes, known people and explicit rights are accepted',async t=>{
  const {owner,reader}=await fixture(t)
  const data=invite(reader)
  const root=data.root
  for(const fields of [
    {root:randomUUID()},{id:'../file'},{recipient:owner.person},{role:'owner'},{role:null},{kind:'any'},
    {scope:{records:[root,randomUUID()],attachments:[]}},{scope:{records:[root,root],attachments:[]}},
    {scope:{records:[root],attachments:[root]}},{scope:{records:[root],attachments:['../secret']}},
    {box:'plain text'},{ownerBox:'not sealed'},{recipientBox:data.ownerBox},{scope:null},
  ]) await deny(owner.run('invite',{...data,...fields}),400)
  await deny(owner.run('invite',{...data,recipient:randomUUID()}),404)
  await deny(owner.run('invite',{...data,owner:reader.person}))
  await deny(owner.run('invite',{...data,ownerBox:box(8192)}),413)
  assert.deepEqual((await owner.run('list')).shares,[])
})

test('immutable scoped blocks recheck membership, roles and revisions and disappear after removal',async t=>{
  const {owner,editor,reader,restart,config}=await fixture(t)
  const root=randomUUID(),attachment=randomUUID()
  const scope={records:[root],attachments:[attachment]}
  const message=invite(editor,{root,scope,role:'edit'})
  const {id}=message
  await owner.run('invite',message)
  const part={id,base:1,attachment,index:0}
  await deny(editor.run('get',part))
  await deny(owner.run('get',part),404)
  const block={...part,box:box()}
  await owner.run('put',block)
  await owner.run('put',block)
  await deny(owner.run('put',{...block,box:box()}),409)
  await deny(editor.run('get',part))
  const accepted=await editor.run('accept',{id})
  await deny(editor.run('get',part),409)
  part.base=accepted.version
  await restart()
  assert.deepEqual(await editor.run('get',part),{box:block.box})
  await deny(reader.run('get',part))
  await deny(editor.run('get',{...part,attachment:randomUUID()}))
  await deny(editor.run('get',{...part,index:1}),404)
  for(const index of [-1,0.5,'0',1048576]) await deny(editor.run('get',{...part,index}),400)
  await deny(editor.run('put',{...part,index:1,box:box()}))
  const empty={records:[root],attachments:[]}
  const removed=await owner.run('write',{id,base:part.base,scope:empty,box:box()})
  await deny(editor.run('get',{...part,base:removed.version}))
  const restored=await owner.run('write',{id,base:removed.version,scope,box:box()})
  part.base=restored.version
  await deny(editor.run('get',part),404)
  await owner.run('put',{...part,box:box()})
  await owner.run('revoke',{id})
  await deny(editor.run('get',part))
  const folder=join(config.activityPath+'.shares',id)
  assert(!existsSync(folder))
  // Simulate interruption after the durable denial but before file cleanup.
  mkdirSync(folder)
  save(join(folder,'snapshot-1'),message.box)
  await restart()
  await deny(editor.run('get',part))
  assert(!existsSync(folder))
})

test('HTTP supports encrypted media, keeps legacy size limits and checks the grant at upload completion',async t=>{
  const {url,server,owner,editor}=await fixture(t)
  const headers={'content-type':'application/json',origin:'http://localhost:4173'}
  const send=data=>fetch(url,{method:'POST',headers,body:JSON.stringify(data)})
  const root=randomUUID(),attachment=randomUUID()
  const scope={records:[root],attachments:[attachment]}
  const message=invite(editor,{root,scope,role:'edit',box:box(300000)})
  const {id}=message
  const response=await send(owner.body('invite',message))
  assert.equal(response.status,200)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.equal((await send({...owner.body('invite',message),op:'claim'})).status,413)
  const {version:base}=await editor.run('accept',{id})
  const part={id,base,attachment,index:0}
  const bytes=box(1048576+28)
  assert.equal((await send(owner.body('put',{...part,box:bytes}))).status,200)
  assert.equal((await send(owner.body('put',{...part,index:1,box:box(1200000)}))).status,413)
  assert.deepEqual(await (await send(editor.body('get',part))).json(),{box:bytes})
  const start=once(server,'request')
  const upload=request(url,{method:'POST',headers})
  const result=once(upload,'response')
  const data=JSON.stringify(editor.body('write',{id,scope,base,box:box()}))
  upload.write(data.slice(0,-1))
  await start
  await owner.run('revoke',{id})
  upload.end(data.slice(-1))
  const [denied]=await result
  denied.resume()
  assert.equal(denied.statusCode,403)
  assert.equal((await send(editor.body('get',part))).status,403)
})

test('retirement closes both directions before bucket reuse, even with the original proof',async t=>{
  const {owner,reader,editor,config,execute,files,maintain,restart}=await fixture(t)
  const incoming=invite(reader),outgoing=invite(editor)
  await owner.run('invite',incoming)
  await reader.run('accept',{id:incoming.id})
  await reader.run('invite',outgoing)
  await editor.run('accept',{id:outgoing.id})
  const {bucket,proof}=reader.account
  const old=read(config.activityPath)
  old[bucket]=Date.now()-40*86400000
  save(config.activityPath,old)
  await restart()
  await reader.run('list')
  assert.equal((await maintain()).waiting,1)
  await deny(editor.run('read',{id:outgoing.id}))
  await deny(reader.run('identity'))
  assert.deepEqual((await owner.run('list')).shares,[])
  await restart()
  const receiptDir=join(dirname(config.activityPath),'receipts')
  mkdirSync(receiptDir)
  const {id}=read(config.activityPath+'.retiring')[bucket]
  for(const key of files.keys()) if(key.includes('/'+bucket+'/')) files.delete(key)
  save(join(receiptDir,id+'.json'),{id,bucket,done:true})
  assert.equal((await maintain()).finished,1)
  await execute({op:'claim',proof})
  await deny(reader.run('identity'))
  const data={version:1,storage:{owner:hash(proof)},envelopes:{owner:box()}}
  await execute({op:'publish',bucket,proof,base:null,data})
  const next=await reader.run('identity')
  assert.notEqual(next.person,reader.person)
  assert(!next.privateBox)
  assert.deepEqual((await reader.run('list')).shares,[])
  await deny(owner.run('lookup',{person:reader.person}),404)
})
