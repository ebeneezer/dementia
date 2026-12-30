// Real S3 objects only inside both empty, dedicated lab buckets. Fast-forward
// the two clocks exclusively in this test process, never on a server.
import {mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {AwsClient} from 'aws4fetch'
import assert from 'node:assert/strict'
import {storage} from '../server/issuer.mjs'
import {prune} from '../server/prune.mjs'

export async function lab(path) {
  assert(path?.endsWith('/issuer-lab/issuer.json'))
  const config=JSON.parse(readFileSync(path))
  const worker=JSON.parse(readFileSync(path.replace(/issuer.json$/,'prune.json')))
  assert.equal(worker.uid,'dementia-auto-lab-prune')
  assert.equal(config.buckets.length,2)
  assert.deepEqual(worker.buckets,config.buckets)
  const client=new AwsClient({...worker,service:'s3',region:'us-east-1',retries:0})
  async function empty(){
    for(const bucket of config.buckets) {
      assert(/^dementia-auto-[a-f0-9]{24}$/.test(bucket))
      const res=await client.fetch('https://dementia.mraus.de/'+bucket+'?list-type=2',{redirect:'error'})
      assert.equal(res.status,200)
      assert.match(await res.text(),/<KeyCount>0<\/KeyCount>/)
    }
  }
  await empty()
  const dir=mkdtempSync(join(tmpdir(),'dementia-retention-'))
  const activityPath=join(dir,'activity.json'),receiptDir=join(dir,'receipts')
  mkdirSync(receiptDir)
  const service=storage({...config,activityPath})
  await service.load()
  async function cleanup() {
    // Drop all caches, including lost responses to successful requests.
    const restart=storage({...config,activityPath})
    await restart.load()
    const original=Date.now
    const future=original()+40*86400000
    Date.now=()=>future
    try {
      const queued=await restart.maintain()
      if(queued.waiting) {
        const jobs=JSON.parse(readFileSync(activityPath+'.retiring'))
        for(const bucket of Object.keys(jobs)) {
          const options={...worker,activityPath,receiptDir}
          await assert.rejects(prune(options,bucket,client),/gateway-clock/)
          await prune(options,bucket,{async fetch(url,init){
            const r=await client.fetch(url,init)
            const headers=new Headers(r.headers)
            headers.set('date',new Date(future).toUTCString())
            return new Response(r.body,{status:r.status,headers})
          }})
        }
      }
      const result=await restart.maintain()
      assert.equal(result.finished,queued.waiting)
      assert.equal(result.waiting,0)
      await empty()
      console.log('Monatswechsel simuliert, echte Labordaten entfernt und leere Buckets bestätigt:',result.finished)
      rmSync(dir,{recursive:true})
    } finally {Date.now=original}
  }
  return {service,cleanup}
}
