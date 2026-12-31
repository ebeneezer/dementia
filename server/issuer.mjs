import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { AwsClient } from 'aws4fetch'
import { expiresAt } from './inactivity.mjs'
import { retention, save } from './retention.mjs'
import { sharing } from './sharing.mjs'
import { check, Failure, uuid } from './validation.mjs'
import { origins, bucketState } from './buckets.mjs'
import { registry } from './pool.mjs'
export {origins}

const endpoint = 'https://dementia.mraus.de'
const root = 'dementia/v1/'
const records = root+'records/'
const hex = /^[a-f0-9]{64}$/
const tag = /^"[a-f0-9]{32}"$/
const digest = value => createHash('sha256').update(value).digest('hex')

// The public issuer never receives bucket creation or deletion credentials.
export function storage({buckets:seed,dynamic,accessKeyId,secretAccessKey,activityPath}, client = new AwsClient({
  service:'s3',region:'us-east-1',accessKeyId,secretAccessKey,retries:0,
})) {
  const pool=dynamic ? registry(activityPath,client) : null
  const buckets=()=>pool ? pool.buckets : seed
  check(pool || seed.length && new Set(seed).size===seed.length &&
    seed.every(b=>/^dementia-auto-[a-f0-9]{24}$/.test(b)))
  const accounts = new Map()
  // A reserved slot has no S3 objects or signing rights. Serialize its
  // transition with claim and publish. The S3 claim wins after a crash.
  const file=activityPath && activityPath+'.reservations'
  let reservations=file && existsSync(file) ? JSON.parse(readFileSync(file,'utf8')) : {}
  // Old provisional reservations contained only a verifier and a timestamp.
  // They can migrate without keeping an empty physical bucket assigned.
  if(pool && Object.keys(reservations).some(k=>k.startsWith('dementia-auto-'))) {
    reservations=Object.fromEntries(Object.values(reservations).map(r=>[r.owner,r]))
    save(file,reservations)
  }
  function expireReservations() {
    const next={...reservations}
    let changed=false
    for(const [key,{last}] of Object.entries(reservations)) {
      if(Number.isSafeInteger(last) && expiresAt(last)<=Date.now()) {
        delete next[key]
        changed=true
      }
    }
    if(!changed) return
    if(file) save(file,next)
    reservations=next
  }
  function reserve(bucket,owner) {
    const next={...reservations}
    if(owner) next[bucket]={owner,last:Date.now()}
    else delete next[bucket]
    if(file) save(file,next)
    reservations=next
  }
  const tickets=new Map()
  const activity = activityPath && existsSync(activityPath) ? JSON.parse(readFileSync(activityPath,'utf8')) : {}
  const leases=activityPath && retention(activityPath,accounts,activity,pool)
  const shares=activityPath && sharing(activityPath,bucket=>{
    const account=accounts.get(bucket)
    if(account?.etag && !leases.blocked(bucket)) return account.initial
  },touch)
  function touch(bucket) {
    const now = Date.now()
    if (!activityPath || now - (activity[bucket] ?? 0) < 60000) return
    const next = {...activity,[bucket]:now}
    save(activityPath,next)
    activity[bucket] = now
  }
  async function object(bucket,key,body,base) {
    const url = endpoint+'/'+bucket+'/'+root+key
    const headers = {}
    if (body) {
      headers['X-Amz-Content-Sha256']=digest(body)
      headers[base ? 'If-Match' : 'If-None-Match']=base ?? '*'
      headers['Content-Type']='application/octet-stream'
    }
    const result = await client.fetch(url,{method:body?'PUT':'GET',headers,body,redirect:'error',signal:AbortSignal.timeout(10000)})
    if (!body && result.status===404 && (await result.text()).includes('<Code>NoSuchKey</Code>')) return
    if (result.status===409 || result.status===412) throw new Failure(409)
    check(result.ok,503)
    const etag=result.headers.get('etag')
    check(tag.test(etag),503)
    return {etag,data:body ? undefined : await result.json()}
  }
  function validate(data) {
    check(data?.version===1 && hex.test(data.storage?.owner) && typeof data.storage.owner==='string')
    const ids=Object.keys(data.storage)
    check(data.envelopes && Object.keys(data.envelopes).length===ids.length &&
      new Set(Object.values(data.storage)).size===ids.length)
    for (const id of ids) {
      check((id==='owner'||uuid.test(id)) && typeof data.storage[id]==='string' &&
        hex.test(data.storage[id]) && typeof data.envelopes[id]==='string' &&
        /^[\w-]{16}\.[\w-]+$/.test(data.envelopes[id]))
    }
    return data.storage
  }
  async function load() {
    const entries=[]
    const names=buckets()
    for(let i=0;i<names.length;i+=16) entries.push(...await Promise.all(names.slice(i,i+16).map(async bucket=>{
      if(leases?.blocked(bucket)) return [bucket,null]
      const claim=await object(bucket,'claim')
      const manifest=await object(bucket,'access')
      check(!manifest || claim,503)
      if (!claim) {
        if(pool) {
          // Quarantine an unexpected object without blocking other libraries.
          if(await bucketState(client,bucket)!=='empty') return [bucket,undefined]
          if(!Object.hasOwn(activity,bucket)) touch(bucket)
        }
        return [bucket,null]
      }
      check(hex.test(claim.data.owner),503)
      return [bucket,{initial:claim.data.owner,etag:manifest?.etag,
        grants:manifest ? validate(manifest.data) : claim.data}]
    })))
    accounts.clear()
    for (const [bucket,entry] of entries) {
      accounts.set(bucket,entry)
      const key=pool ? entry?.initial:bucket
      if(entry && reservations[key]) reserve(key,null)
    }
  }
  function find(verifier) {
    return [...accounts].find(([b,a])=>a && !leases?.blocked(b) && Object.values(a.grants).includes(verifier))
  }
  // Serialize changes in this single instance. S3 preconditions guard even
  // a restart or a lost response. Invalidate the cache on uncertain writes.
  let pending=Promise.resolve()
  function maintain() {
    const next=pending.then(async()=>{
      if(!leases) return
      if(!accounts.size) await load()
      expireReservations()
      if(pool) {
        const ready=await pool.collect()
        if(ready) { accounts.set(ready,null); touch(ready) }
      }
      const result=await leases.review(async bucket=>pool ? await bucketState(client,bucket)==='absent'
        : !await object(bucket,'claim') && !await object(bucket,'access'))
      shares.prune()
      return result
    })
    pending=next.catch(()=>{})
    return next
  }
  async function update(req,verifier,onNew) {
    if (!accounts.size) await load()
    const pair=find(verifier)
    if(req.op==='share') {
      check(pair?.[1].etag && pair[0]===req.bucket,403)
      check(shares,503)
      return shares.execute(req)
    }
    if (req.op==='release') {
      check(pair?.[1].etag && typeof req.reservation==='string' && hex.test(req.reservation),403)
      const source=Object.keys(reservations).find(b=>reservations[b]?.owner===digest(req.reservation))
      if(source && !accounts.get(source) && source!==pair[0]) reserve(source,null)
      return {}
    }
    if ((req.op==='reserve'||req.op==='claim') && !pair) {
      check(![...accounts.values()].some(a=>a?.initial===verifier),403)
      expireReservations()
      const held=pool ? (reservations[verifier] && verifier)
        : seed.find(b=>!leases?.blocked(b) && reservations[b]?.owner===verifier)
      if(!held) onNew()
      if(pool && req.op==='reserve') {
        if(!held || Date.now()-reservations[held].last>=60000) reserve(verifier,verifier)
        return {provisional:true}
      }
      let bucket=(!pool && held) || buckets().find(b=>!leases?.blocked(b) && accounts.get(b)===null && !reservations[b])
      if(pool) {
        if(!bucket) bucket=await pool.allocate()
        else check(await bucketState(client,bucket)==='empty',503)
      }
      check(bucket,409)
      if(req.op==='reserve') {
        if(!held || Date.now()-reservations[bucket].last>=60000) reserve(bucket,verifier)
        return {bucket,provisional:true}
      }
      touch(bucket)
      await object(bucket,'claim',JSON.stringify({owner:verifier}))
      accounts.set(bucket,{initial:verifier,grants:{owner:verifier}})
      if(held) reserve(held,null)
      return {bucket}
    }
    check(pair,403)
    const [bucket,account]=pair
    if (req.op==='open' || req.op==='claim' || req.op==='reserve') return {bucket}
    if(req.op==='delegate') {
      // An existing device may append exactly one child envelope. It cannot
      // replace the owner's envelope or change any other recipient.
      const {id,parent,box,envelope,recipient}=req
      check(bucket===req.bucket && typeof parent==='string' && uuid.test(parent) &&
        account.grants[parent]===verifier && account.etag,403)
      check(typeof id==='string' && uuid.test(id) && !account.grants[id] &&
        typeof recipient==='string' && hex.test(recipient) && !find(recipient) &&
        typeof box==='string' && /^[\w-]{16}\.[\w-]{32,1400}$/.test(box))
      const existing=await object(bucket,'access')
      check(existing && existing.etag===req.base && existing.etag===account.etag,409)
      const data=existing.data
      data.envelopes[id]=envelope
      data.storage[id]=recipient
      data.sponsors={...data.sponsors,[id]:{parent,box}}
      const grants=validate(data)
      const body=JSON.stringify(data)
      check(body.length<=262144,413)
      touch(bucket)
      const {etag}=await object(bucket,'access',body,existing.etag)
      accounts.set(bucket,{initial:account.initial,grants,etag})
      return {etag}
    }
    check(bucket===req.bucket && account.grants.owner===verifier,403)
    const grants=validate(req.data)
    check(account.etag ? req.base===account.etag : req.base===null && grants.owner===verifier,409)
    for (const v of Object.values(grants)) {
      const match=find(v)
      check(!match || match[0]===bucket,409)
    }
    touch(bucket)
    const {etag}=await object(bucket,'access',JSON.stringify(req.data),req.base)
    accounts.set(bucket,{initial:account.initial,grants,etag})
    return {etag}
  }
  async function execute(req,onNew=()=>{}) {
    check(typeof req?.proof==='string' && hex.test(req.proof))
    const verifier=digest(req.proof)
    if (['reserve','release','claim','open','publish','delegate','share'].includes(req.op)) {
      const next=pending.then(()=>update(req,verifier,onNew))
      pending=next.catch(error=>{
        if (!(error instanceof Failure) || error.status>=500 || error.status===409 && ['publish','delegate','claim'].includes(req.op)) accounts.clear()
      })
      return next
    }
    await pending
    if (!accounts.size) {
      const reload=pending.then(()=>accounts.size || load())
      pending=reload.catch(()=>{})
      await reload
    }
    if(req.op==='qr') return transfer(req,verifier)
    const {bucket,path,method}=req
    check(find(verifier)?.[0]===bucket && !!bucket,403)
    if (req.op==='active') { touch(bucket); return {} }
    check(req.op==='sign' && typeof path==='string' && (method==='GET'||method==='PUT'))
    const headers={}
    if (path.startsWith('?')) {
      const q = new URLSearchParams(path)
      const token=q.get('continuation-token')
      const expected=new URLSearchParams({'list-type':'2',prefix:root,'max-keys':'1000'})
      if(token) expected.set('continuation-token',token)
      check(method==='GET' && path==='?'+expected)
    } else if (path==='/'+root+'access') {
      check(method==='GET')
    } else {
      const media=path.startsWith('/'+root+'media/')
      if(media) {
        const segments=path.slice(root.length+7).split('/')
        check(segments.length===2 && uuid.test(segments[0]) &&
          /^(0|[1-9][0-9]{0,6})$/.test(segments[1]) && Number(segments[1])<1048576)
        if(method==='PUT') check(req.condition==='*')
      } else check(path.startsWith('/'+records) && uuid.test(path.slice(records.length+1)))
      if (method==='PUT') {
        check(typeof req.digest==='string' && hex.test(req.digest) && typeof req.condition==='string' &&
          (req.condition==='*' || tag.test(req.condition)))
        headers['x-amz-content-sha256']=req.digest
        headers[req.condition==='*'?'if-none-match':'if-match']=req.condition
      }
      touch(bucket)
    }
    const signed=await client.sign(endpoint+'/'+bucket+path,{method,headers})
    return {headers:Object.fromEntries(signed.headers)}
  }
  // Only short-lived, end-to-end encrypted codes are relayed. A browser
  // request has a private collection secret separate from the displayed QR.
  function transfer(req,verifier) {
    const {ticket,action,box}=req
    check(typeof ticket==='string' && hex.test(ticket))
    const now=Date.now()
    for(const [key,item] of tickets) if(item.until<=now) tickets.delete(key)
    const item=tickets.get(ticket)
    const validBox=typeof box==='string' && /^[\w-]{16}\.[\w-]{32,256}$/.test(box)
    if(action==='pending') {
      check(!item || item.creator===verifier,403)
      return {pending:!!item,scanned:item?.offer ? !!item.receiver : undefined,device:item?.device}
    }
    if(action==='offer') {
      // Showing a QR must not commit an empty reservation. Delivery
      // still requires an active grant and the original sender's proof.
      check(find(verifier)?.[1].etag || Object.values(reservations).some(r=>r.owner===verifier && expiresAt(r.last)>now),403)
      check(!item && tickets.size<256,429)
      tickets.set(ticket,{creator:verifier,offer:true,receiver:null,box:null,until:now+180000})
      return {}
    }
    if(action==='show' || action==='request') {
      check(!item && tickets.size<256,429)
      const sender=action==='show'
      if(sender) check(find(verifier)?.[1].etag && validBox,403)
      tickets.set(ticket,{creator:verifier,receiver:sender?ticket:verifier,box:sender?box:null,until:now+180000})
      return {}
    }
    if(action==='cancel') {
      if(!item) return {}
      check(item.creator===verifier || item.offer && item.receiver===verifier,403)
      // The approving screen can close immediately after delivery. Keep
      // the sealed code until the waiting scanner collects it or it expires.
      if(item.offer && item.creator===verifier && item.box) return {}
      tickets.delete(ticket)
      return {}
    }
    check(item,410)
    if(action==='scan') {
      check(item.offer && verifier===ticket && typeof req.recipient==='string' && hex.test(req.recipient),403)
      check(!item.receiver || item.receiver===req.recipient,410)
      if(!item.receiver && ['Android','Mac','Windows','Browser','iPhone','iPad'].includes(req.device)) item.device=req.device
      item.receiver=req.recipient
      return {}
    }
    if(action==='collect') {
      check(item.receiver===verifier,403)
      if(!item.box) return {}
      tickets.delete(ticket)
      return {box:item.box}
    }
    check((action==='inspect'||action==='deliver') && !item.box && find(verifier)?.[1].etag,403)
    if(item.offer) check(item.creator===verifier && item.receiver,403)
    if(action==='deliver') {
      check(validBox)
      item.box=box
    }
    return {}
  }
  return {load,execute,maintain}
}

export function http(service) {
  const limits=new Map()
  let windowStart=Date.now(), total=0, buffered=0
  return createServer({requestTimeout:12000,headersTimeout:6000},async (req,res)=>{
    let size=0
    const send=(status,body={})=>{
      res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
      res.end(JSON.stringify(body))
    }
    try {
      check(req.url==='/v1/storage',404)
      const origin=req.headers.origin
      if (origin) {
        check(origins.has(origin),403)
        res.setHeader('Access-Control-Allow-Origin',origin)
        res.setHeader('Vary','Origin')
        res.setHeader('Access-Control-Allow-Methods','POST')
        res.setHeader('Access-Control-Allow-Headers','Content-Type')
        res.setHeader('Access-Control-Max-Age','600')
      }
      if(req.method==='OPTIONS') return send(204)
      check(req.method==='POST' && req.headers['content-type']==='application/json',405)
      if(Date.now()-windowStart>60000) {limits.clear();windowStart=Date.now();total=0}
      const ip=String(req.headers['x-forwarded-for']??req.socket.remoteAddress).split(',').at(-1).trim()
      check(++total<=6000,429)
      let body=''
      for await (const chunk of req) {
        size+=chunk.length
        buffered+=chunk.length
        check(size<=9*1024*1024,413)
        check(buffered<=24*1024*1024,429)
        body+=chunk.toString('latin1')
      }
      let input
      try {input=JSON.parse(body)} catch {throw new Failure(400)}
      check(size<=262144 || input?.op==='share' && ['invite','write','put'].includes(input.action),413)
      const onNew=()=>{
        const claims=(limits.get(ip)??0)+1
        limits.set(ip,claims)
        check(claims<=3,429)
      }
      send(200,await service.execute(input,onNew))
    } catch (error) {
      send(error instanceof Failure ? error.status : 503)
    } finally { buffered-=size }
  })
}
