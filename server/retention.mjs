import {randomUUID} from 'node:crypto'
import {closeSync,existsSync,fsyncSync,openSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {dirname} from 'node:path'
import {expiresAt} from './inactivity.mjs'

export function save(path,data) {
  writeFileSync(path+'.tmp',JSON.stringify(data),{mode:0o600,flush:true})
  renameSync(path+'.tmp',path)
  const fd=openSync(dirname(path),'r')
  try {fsyncSync(fd)} finally {closeSync(fd)}
}

export function read(path) { return JSON.parse(readFileSync(path,'utf8')) }

// The issuer batches activity for up to one minute. Always round in the
// user's favour.
export function due(last,now) {
  return Number.isSafeInteger(last) && last>0 && expiresAt(last+60000)<=now
}

// Called only in the issuer's serialized update queue. The worker has
// read-only access to the leases and timestamps, never to the signing key.
export function retention(path,accounts,activity,pool) {
  const file=path+'.retiring'
  const jobs=existsSync(file)?read(file):{}
  if(!jobs || typeof jobs!=='object' || Array.isArray(jobs)) throw Error('retention-state')
  function blocked(bucket) { return Object.hasOwn(jobs,bucket) }
  async function review(empty,now=Date.now()) {
    let queued=0,finished=0
    for(const bucket of new Set([...accounts.keys(),...Object.keys(jobs)])) {
      const entry=accounts.get(bucket)
      if(blocked(bucket)) {
        const job=jobs[bucket]
        if(!/^[a-f0-9-]{36}$/.test(job?.id)) throw Error('retention-job')
        const result=dirname(path)+'/receipts/'+job.id+'.json'
        if(!existsSync(result)) continue
        const receipt=read(result)
        if(receipt.id!==job.id || receipt.bucket!==bucket) throw Error('retention-receipt')
        if(receipt.done===false) continue
        if(receipt.done!==true || !await empty(bucket)) {
          throw Error('retention-receipt')
        }
        // Keep the durable lock until the worker verified the empty bucket
        // and the issuer independently confirmed the claim is gone.
        pool?.forget(bucket)
        delete activity[bucket]
        save(path,activity)
        const next={...jobs}
        delete next[bucket]
        save(file,next)
        if(pool) accounts.delete(bucket)
        else accounts.set(bucket,null)
        delete jobs[bucket]
        finished++
      } else if((entry || pool && entry===null) && due(activity[bucket],now)) {
        const job={id:randomUUID(),last:activity[bucket],initial:entry?.initial??null,etag:entry?.etag??null}
        save(file,{...jobs,[bucket]:job})
        jobs[bucket]=job
        queued++
      }
    }
    return {queued,finished,waiting:Object.keys(jobs).length}
  }
  return {blocked,review}
}
