import {existsSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import {AwsClient} from 'aws4fetch'
import {page,bucketState} from './buckets.mjs'
import {provision} from './pool.mjs'
import {due,read,save} from './retention.mjs'

const root='dementia/v1/'
const record=/^dementia\/v1\/records\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const media=/^dementia\/v1\/media\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/(0|[1-9][0-9]{0,6})$/
const claim=root+'claim', access=root+'access'
const check=(condition,message)=>{if(!condition) throw Error(message)}

// A job belongs to one generation of one private bucket. Never delete
// unknown keys. Check the complete inventory before removing any record.
export async function prune(config,bucket,client) {
  const {activityPath,receiptDir,dynamic}=config
  const buckets=dynamic ? read(activityPath+'.pool').buckets:config.buckets
  check(/^dementia-auto-[a-f0-9]{24}$/.test(bucket) && buckets.includes(bucket),'bucket')
  const jobs=activityPath+'.retiring'
  const job=read(jobs)[bucket]
  const vacant=dynamic && job?.initial===null && job.etag===null
  check(/^[0-9a-f-]{36}$/.test(job?.id) && (vacant || /^[a-f0-9]{64}$/.test(job.initial)),'job')
  const receipt=join(receiptDir,job.id+'.json')
  const prior=existsSync(receipt)?read(receipt):null
  check(!prior || prior.id===job.id && prior.bucket===bucket,'receipt')
  if(prior?.done) return
  const verify=()=>{
    check(JSON.stringify(read(jobs)[bucket])===JSON.stringify(job),'job-changed')
    check(read(activityPath)[bucket]===job.last && due(job.last,Date.now()),'activity')
  }
  const url='https://dementia.mraus.de/'+bucket
  async function request(path,method='GET') {
    const response=await client.fetch(url+path,{method,signal:AbortSignal.timeout(20000),redirect:'error'})
    check(response.ok && (method!=='DELETE' || response.status===204),'rgw-'+response.status)
    return response
  }
  async function inventory() {
    const records=[]
    const tokens=new Set()
    let owner,manifest,next
    do {
      const q=new URLSearchParams({'list-type':'2','max-keys':'1000'})
      if(next) q.set('continuation-token',next)
      const res=await request('?'+q)
      const now=Date.parse(res.headers.get('date'))
      check(due(job.last,now),'gateway-clock')
      const result=page(await res.text(),bucket)
      next=result.next
      check(!tokens.has(next),'repeated-page')
      tokens.add(next)
      for(const row of result.items) {
        const key=row.Key
        check(due(Date.parse(row.LastModified),now),'newer-object')
        if(key===claim) owner=row.ETag
        else if(key===access) manifest=row.ETag
        else {
          check(record.test(key) || Number(media.exec(key)?.[1])<1048576,'unexpected-key')
          records.push(key)
        }
      }
    } while(next)
    return {records,owner,manifest}
  }
  verify()
  if(dynamic && prior?.removing && await bucketState(client,bucket)==='absent') {
    verify()
    save(receipt,{id:job.id,bucket,done:true})
    return
  }
  const versioning=await (await request('?versioning')).text()
  check(/<VersioningConfiguration(?:\s+xmlns="[^"]+")?\s*(?:\/>|>\s*<\/VersioningConfiguration>)\s*$/.test(versioning),'versioning')
  const {records,owner,manifest}=await inventory()
  if(vacant) check(!owner && !manifest && !records.length,'not-empty')
  else if(owner) {
    const src=await request('/'+claim)
    check((await src.json()).owner===job.initial && src.headers.get('etag')===owner,'claim')
  } else check(prior && !records.length && !manifest,'missing-claim')
  check((manifest??null)===job.etag || prior && !manifest && !records.length,'manifest')
  verify()
  if(!prior) save(receipt,{id:job.id,bucket,done:false})
  async function remove(key) {
    verify()
    await request('/'+key,'DELETE')
  }
  for(const key of records) await remove(key)
  if(manifest) await remove(access)
  if(owner) await remove(claim)
  const result=await inventory()
  check(!result.records.length && !result.manifest && !result.owner,'not-empty')
  verify()
  if(dynamic) {
    save(receipt,{id:job.id,bucket,done:false,removing:true})
    verify()
    await request('','DELETE')
  }
  save(receipt,{id:job.id,bucket,done:true})
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const config=read(process.argv[2])
  const client=new AwsClient({...config,service:'s3',region:'us-east-1',retries:0})
  // Keep provisioning responsive during a long, paginated cleanup.
  if(config.dynamic) {
    const allocator=new AwsClient({...config.allocator,service:'s3',region:'us-east-1',retries:0})
    let processed
    const run=async()=>{
      try {
        const version=statSync(config.activityPath+'.pool',{bigint:true}).mtimeNs
        if(version!==processed) {
          await provision(config,allocator)
          processed=version
        }
      }
      catch { console.error('Bucket-Erstellung fehlgeschlagen'); await delay(5000) }
      setTimeout(run,400)
    }
    void run()
  }
  const file=config.activityPath+'.retiring'
  do {
    if(existsSync(file)) for(const bucket of Object.keys(read(file))) {
      try {await prune(config,bucket,client)}
      catch(error) {console.error('Bereinigung gestoppt',String(error.message).slice(0,40))}
    }
    await delay(60000)
  } while(true)
}
