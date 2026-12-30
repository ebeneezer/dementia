// Run on Dev only. Keep both owner and admin access out of the containers.
import {execFileSync} from 'node:child_process'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {AwsClient} from 'aws4fetch'
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
const env=process.argv[2]
assert(['lab','preview'].includes(env))
const path=process.env.HOME+'/.config/dementia/issuer-'+env+'/'
const {owner,application,group,buckets}=JSON.parse(readFileSync(path+'setup.json'))
assert(group==='dementia-auto-'+env)
assert.equal(buckets.length,env==='lab'?2:10)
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
  const arn='arn:aws:s3:::'+b,Principal={AWS:'arn:aws:iam:::user/'+uid}
  const rules=[
    {Effect:'Allow',Principal,Action:['s3:ListBucket','s3:GetBucketVersioning'],Resource:arn},
    {Effect:'Allow',Principal,Action:'s3:GetObject',Resource:arn+'/dementia/v1/claim'},
    {Effect:'Allow',Principal,Action:'s3:DeleteObject',Resource:['claim','access','records/*','media/*'].map(k=>arn+'/dementia/v1/'+k)}
  ]
  const existing=policy.Statement.filter(r=>r.Principal?.AWS===Principal.AWS)
  if(existing.length) {
    if(isDeepStrictEqual(existing,rules)) continue
    // Upgrade only the documented T2 grant. Preserve every other statement.
    const previous=structuredClone(rules)
    previous[2].Resource.pop()
    assert.deepEqual(existing,previous)
    existing[2].Resource=rules[2].Resource
  } else {
    assert(policy.Statement.length===2 && policy.Statement.every(r=>r.Principal.AWS==='arn:aws:iam:::user/'+application.uid))
    policy.Statement.push(...rules)
  }
  const body=JSON.stringify(policy)
  const r=await client.fetch(url,{method:'PUT',body,redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{'Content-MD5':createHash('md5').update(body).digest('base64'),
      'X-Amz-Content-Sha256':createHash('sha256').update(body).digest('hex')}})
  assert(r.ok)
  assert.deepEqual(await get(),policy)
}
console.log(env,buckets.length,'Bucket-Regeln geprüft')
