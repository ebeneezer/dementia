import {randomBytes,randomUUID} from 'node:crypto'
import {existsSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {read,save} from './retention.mjs'
import {bucketState,createBucket} from './buckets.mjs'
import {check,Failure,uuid} from './validation.mjs'

const valid=b=>typeof b==='string' && /^dementia-auto-[a-f0-9]{24}$/.test(b)

// Single issuer writer. Seed the registry once during installation. A lost
// registry must never silently revert to the old list of bucket names.
export function registry(path,client) {
  const file=path+'.pool'
  const state=read(file)
  const {buckets}=state
  check(Array.isArray(buckets) && buckets.every(valid) && new Set(buckets).size===buckets.length,503)
  check(!state.pending || uuid.test(state.pending),503)
  function commit(data) {
    save(file,data)
    Object.assign(state,data)
  }
  async function collect() {
    if(!state.pending) return
    const receipt=join(dirname(path),'receipts',state.pending+'.json')
    if(!existsSync(receipt)) return
    const {id,bucket,ready}=read(receipt)
    check(id===state.pending && valid(bucket) && !state.buckets.includes(bucket),503)
    if(!ready) return
    check(await bucketState(client,bucket)==='empty',503)
    commit({buckets:[...state.buckets,bucket],pending:null})
    return bucket
  }
  async function allocate() {
    if(!state.pending) commit({buckets:state.buckets,pending:randomUUID()})
    for(let i=0;i<80;i++) {
      const bucket=await collect()
      if(bucket) return bucket
      await delay(100)
    }
    // A retry or the periodic review will pick up the same creation.
    throw new Failure(503)
  }
  function forget(bucket) {
    commit({...state,buckets:state.buckets.filter(b=>b!==bucket)})
  }
  return {get buckets(){return state.buckets},allocate,collect,forget}
}

// Only the private worker chooses names and has credentials to create
// buckets. Persist the name before PUT so a lost response is recoverable.
export async function provision(config,client) {
  const {activityPath,receiptDir,uid,allocator}=config
  const {pending:id,buckets}=read(activityPath+'.pool')
  if(!id) return
  check(uuid.test(id),503)
  const file=join(receiptDir,id+'.json')
  if(!existsSync(file)) save(file,{id,bucket:'dementia-auto-'+randomBytes(12).toString('hex'),ready:false})
  const request=read(file)
  const {bucket}=request
  check(request.id===id && valid(bucket) && !buckets.includes(bucket),503)
  if(request.ready===true) return
  check(request.ready===false,503)
  await createBucket(client,bucket,allocator.applicationUid,uid)
  save(file,{id,bucket,ready:true})
}
