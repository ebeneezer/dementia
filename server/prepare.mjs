// One-time operator tool. Never copy this script, SSH credentials or the
// bucket owner's credentials into the running issuer.
import {execFileSync} from 'node:child_process'
import {existsSync, readFileSync, writeFileSync, statSync} from 'node:fs'
import {randomBytes,createHash} from 'node:crypto'
import {resolve} from 'node:path'
import {AwsClient} from 'aws4fetch'
import assert from 'node:assert/strict'
import {origins} from './issuer.mjs'
const [path,group,number]=process.argv.slice(2)
process.umask(0o077)
assert(path && resolve(path).startsWith(process.env.HOME+'/.config/dementia/'))
assert(!(statSync(path).mode & 0o077))
assert(/^dementia-auto-[a-z0-9]{2,18}$/.test(group))
const count=Number(number)
assert(Number.isInteger(count) && count>0 && count<=100)
const admin=(...args)=>{
  assert(args.every(arg=>/^[a-z0-9=,-]+$/.test(arg)))
  return JSON.parse(execFileSync('ssh',['-oBatchMode=yes','siegfried.oldfire.de','radosgw-admin',...args],{encoding:'utf8'}))
}
const save=(name,data)=>writeFileSync(path+'/'+name+'.json',JSON.stringify(data),{mode:0o600,flag:'wx',flush:true})
function create(name,limit){
  const uid=group+'-'+name
  const info=admin('user','create','--uid='+uid,'--display-name='+uid,'--max-buckets='+limit,'--op-mask=read,write')
  assert.equal(info.max_buckets,limit)
  return {uid,accessKeyId:info.keys[0].access_key,secretAccessKey:info.keys[0].secret_key}
}
const file=path+'/setup.json'
if(!existsSync(file)) {
  const buckets=Array.from({length:count},()=> 'dementia-auto-'+randomBytes(12).toString('hex'))
  save('setup',{group,buckets,owner:create('owner',count),application:create('app',-1)})
}
const {owner,application,buckets,group:saved}=JSON.parse(readFileSync(file,'utf8'))
assert.equal(saved,group)
assert.equal(buckets.length,count)
const client=new AwsClient({...owner,service:'s3',region:'us-east-1',retries:0})
const endpoint='https://dementia.mraus.de/'
async function put(bucket,query,body) {
  const response=await client.fetch(endpoint+bucket+query,{method:'PUT',body,redirect:'error',
    headers:{'Content-MD5':createHash('md5').update(body).digest('base64'),
      'X-Amz-Content-Sha256':createHash('sha256').update(body).digest('hex')},
    signal:AbortSignal.timeout(12000)})
  if(!response.ok) throw Error(query+' '+response.status+' '+(await response.text()).match(/<Code>([A-Za-z0-9]+)<\/Code>/)?.[1])
}
for(const bucket of buckets) {
  assert(/^dementia-auto-[a-f0-9]{24}$/.test(bucket))
  const head=await client.fetch(endpoint+bucket,{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(12000)})
  if(head.status===404) await put(bucket,'','<CreateBucketConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><LocationConstraint>default:dementia</LocationConstraint></CreateBucketConfiguration>')
  else assert(head.ok)
  const info=admin('bucket','stats','--bucket='+bucket)
  assert(info.owner===owner.uid && info.placement_rule==='dementia' && !info.bucket_quota.enabled)
  const cors='<CORSConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><CORSRule>'+
    [...origins].map(s=>'<AllowedOrigin>'+s+'</AllowedOrigin>').join('')+
    '<AllowedMethod>GET</AllowedMethod><AllowedMethod>PUT</AllowedMethod><AllowedHeader>*</AllowedHeader><ExposeHeader>ETag</ExposeHeader><MaxAgeSeconds>600</MaxAgeSeconds></CORSRule></CORSConfiguration>'
  await put(bucket,'?cors',cors)
  const Principal={AWS:'arn:aws:iam:::user/'+application.uid}
  const arn='arn:aws:s3:::'+bucket
  const policy={Version:'2012-10-17',Statement:[
    {Effect:'Allow',Principal,Action:'s3:ListBucket',Resource:arn},
    {Effect:'Allow',Principal,Action:['s3:GetObject','s3:PutObject'],Resource:arn+'/dementia/v1/*'},
  ]}
  // Do not drop the separate worker's permissions on a CORS refresh.
  if(!existsSync(path+'/prune.json')) await put(bucket,'?policy',JSON.stringify(policy))
  console.log('Privater Bucket eingerichtet',buckets.indexOf(bucket)+1)
}
if(!existsSync(path+'/issuer.json')) save('issuer',{buckets,accessKeyId:application.accessKeyId,
  secretAccessKey:application.secretAccessKey,bind:'0.0.0.0',activityPath:'/state/activity.json'})
