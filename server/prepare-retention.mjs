// Run on Dev only. Keep both owner and admin access out of the containers.
import {execFileSync} from 'node:child_process'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {pruneRules,put} from './buckets.mjs'
import {AwsClient} from 'aws4fetch'
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
const env=process.argv[2]
assert(['lab','preview'].includes(env))
const path=process.env.HOME+'/.config/dementia/issuer-'+env+'/'
const {owner,application,group,buckets}=JSON.parse(readFileSync(path+'setup.json'))
assert(group==='dementia-auto-'+env)
assert(env==='lab'?buckets.length===2:buckets.length>0)
const file=path+'prune.json'
const uid=group+'-prune'
if(!existsSync(file)) {
  const info=JSON.parse(execFileSync('ssh',['-oBatchMode=yes','siegfried.oldfire.de','radosgw-admin',
    'user','create','--uid='+uid,'--display-name='+uid,'--max-buckets=-1','--op-mask=read,delete'],{encoding:'utf8'}))
  const {access_key:accessKeyId,secret_key:secretAccessKey}=info.keys[0]
  writeFileSync(file,JSON.stringify({uid,buckets,accessKeyId,secretAccessKey,
    activityPath:'/state/activity.json',receiptDir:'/receipts'}),{mode:0o600,flag:'wx',flush:true})
}
const worker=JSON.parse(readFileSync(file))
assert.equal(worker.uid,uid)
assert.deepEqual(worker.buckets,buckets)
const client=new AwsClient({...owner,service:'s3',region:'us-east-1',retries:0})
for(const b of buckets) {
  assert(/^dementia-auto-[a-f0-9]{24}$/.test(b))
  const url='https://dementia.mraus.de/'+b+'?policy'
  const get=async()=>{
    const r=await client.fetch(url,{redirect:'error',signal:AbortSignal.timeout(10000)})
    assert.equal(r.status,200)
    return r.json()
  }
  const policy=await get()
  const rules=pruneRules(b,uid,env==='preview')
  const existing=policy.Statement.filter(r=>r.Principal?.AWS===rules[0].Principal.AWS)
  if(existing.length) {
    if(isDeepStrictEqual(existing,rules)) continue
    const previous=pruneRules(b,uid,false)
    if(!isDeepStrictEqual(existing,previous)) previous[2].Resource.pop()
    assert.deepEqual(existing,previous)
    existing[0].Action=rules[0].Action
    existing[2].Resource=rules[2].Resource
  } else {
    assert(policy.Statement.length===2 && policy.Statement.every(r=>r.Principal.AWS==='arn:aws:iam:::user/'+application.uid))
    policy.Statement.push(...rules)
  }
  await put(client,b,'?policy',JSON.stringify(policy))
  assert.deepEqual(await get(),policy)
}
console.log(env,buckets.length,'Bucket-Regeln geprüft')
