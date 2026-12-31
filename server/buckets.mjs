import {SaxesParser} from 'saxes'
import {createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'

const check=(ok,message)=>{if(!ok) throw Error(message)}
const endpoint='https://dementia.mraus.de/'
export const origins = new Set(['https://dev.ts.mraus.de:4174','tauri://localhost','https://tauri.localhost',
  'http://tauri.localhost', ...['localhost','127.0.0.1'].flatMap(h=>[4173,5173].map(p=>'http://'+h+':'+p))])

export function page(xml,bucket) {
  const parser=new SaxesParser()
  const stack=[],items=[]
  let token,more,name,count,text='',entry
  parser.on('doctype',()=>{throw Error('doctype')})
  parser.on('opentag',tag=>{
    stack.push(tag.name)
    check(stack[0]==='ListBucketResult','list')
    if(tag.name==='Contents') entry={}
    text=''
  })
  parser.on('text',part=>{text+=part})
  parser.on('closetag',()=>{
    const field=stack.pop()
    if(stack.length===1) {
      if(field==='Contents') items.push(entry)
      if(field==='IsTruncated') more=text
      if(field==='NextContinuationToken') token=text
      if(field==='Name') name=text
      if(field==='KeyCount') count=text
    }
    if(stack.at(-1)==='Contents' && ['Key','ETag','LastModified'].includes(field)) entry[field]=text
  })
  parser.write(xml).close()
  check(name===bucket && ['true','false'].includes(more) && (count===undefined || count===String(items.length)),'page')
  check(more==='false' || !!token,'continuation')
  return {items,next:more==='true'?token:undefined}
}

export async function bucketState(client,bucket) {
  const res=await client.fetch(endpoint+bucket+'?list-type=2&max-keys=1',{
    method:'GET',redirect:'error',signal:AbortSignal.timeout(10000)})
  const xml=await res.text()
  if(res.status===404 && xml.includes('<Code>NoSuchBucket</Code>')) return 'absent'
  check(res.ok,'list-'+res.status)
  const {items,next}=page(xml,bucket)
  return items.length || next ? 'occupied':'empty'
}

export function pruneRules(bucket,uid,removeBucket) {
  const arn='arn:aws:s3:::'+bucket,Principal={AWS:'arn:aws:iam:::user/'+uid}
  const actions=['s3:ListBucket','s3:GetBucketVersioning']
  if(removeBucket) actions.push('s3:DeleteBucket')
  return [
    {Effect:'Allow',Principal,Action:actions,Resource:arn},
    {Effect:'Allow',Principal,Action:'s3:GetObject',Resource:arn+'/dementia/v1/claim'},
    {Effect:'Allow',Principal,Action:'s3:DeleteObject',Resource:['claim','access','records/*','media/*'].map(k=>arn+'/dementia/v1/'+k)}
  ]
}

export function applicationRules(bucket,uid) {
  const arn='arn:aws:s3:::'+bucket,Principal={AWS:'arn:aws:iam:::user/'+uid}
  return [
    {Effect:'Allow',Principal,Action:'s3:ListBucket',Resource:arn},
    {Effect:'Allow',Principal,Action:['s3:GetObject','s3:PutObject'],Resource:arn+'/dementia/v1/*'}
  ]
}

export const placement='<CreateBucketConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><LocationConstraint>default:dementia</LocationConstraint></CreateBucketConfiguration>'
export const cors='<CORSConfiguration xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><CORSRule>'+
  [...origins].map(s=>'<AllowedOrigin>'+s+'</AllowedOrigin>').join('')+
  '<AllowedMethod>GET</AllowedMethod><AllowedMethod>PUT</AllowedMethod><AllowedHeader>*</AllowedHeader><ExposeHeader>ETag</ExposeHeader><MaxAgeSeconds>600</MaxAgeSeconds></CORSRule></CORSConfiguration>'

export async function put(client,bucket,query,body) {
  const response=await client.fetch(endpoint+bucket+query,{method:'PUT',body,redirect:'error',
    headers:{'Content-MD5':createHash('md5').update(body).digest('base64'),
      'X-Amz-Content-Sha256':createHash('sha256').update(body).digest('hex')},
    signal:AbortSignal.timeout(12000)})
  check(response.ok,'put'+query+'-'+response.status)
}

export async function createBucket(client,bucket,applicationUid,workerUid) {
  const state=await bucketState(client,bucket)
  if(state==='absent') await put(client,bucket,'',placement)
  else check(state==='empty','occupied')
  await put(client,bucket,'?cors',cors)
  const policy={Version:'2012-10-17',Statement:[
    ...applicationRules(bucket,applicationUid),...pruneRules(bucket,workerUid,true)
  ]}
  await put(client,bucket,'?policy',JSON.stringify(policy))
  const res=await client.fetch(endpoint+bucket+'?policy',{method:'GET',redirect:'error',signal:AbortSignal.timeout(10000)})
  check(res.ok && isDeepStrictEqual(await res.json(),policy),'policy')
}
