import {createCipheriv,createHash,randomBytes,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {http,storage} from '../server/issuer.mjs'

const hash=value=>createHash('sha256').update(value).digest('hex')

// The issuer, authentication, durable grants and HTTP interface are real.
// Only its S3 transport is replaced. No requests leave this process.
export async function sharingFixture(dir,count=3) {
  if(!Number.isInteger(count) || count<0 || count>3) throw RangeError('sharing-fixture-count')
  const path=mkdtempSync(join(dir ?? tmpdir(),'dementia-sharing-'))
  const buckets=Array.from({length:3},()=> 'dementia-auto-'+randomBytes(12).toString('hex'))
  const config={buckets,activityPath:join(path,'activity.json')}
  const files=new Map()
  const signer={
    async fetch(url,{method,headers,body}) {
      const current=files.get(url)
      if(method==='GET') return current ? new Response(current.bytes,{headers:{etag:current.etag}}) : new Response('<Code>NoSuchKey</Code>',{status:404})
      if(method!=='PUT') throw Error('unexpected-transport')
      if(current ? headers['If-Match']!==current.etag : headers['If-None-Match']!=='*')
        return new Response(null,{status:412})
      const etag='"'+randomBytes(16).toString('hex')+'"'
      files.set(url,{bytes:Buffer.from(body),etag})
      return new Response(null,{headers:{etag}})
    },
    sign:(url,init)=>new Request(url,{...init,headers:{
      authorization:'fixture-only','x-amz-date':'20261231T000000Z','x-amz-content-sha256':hash(''),
      ...init.headers,
    }}),
  }
  let service=storage(config,signer)
  const execute=(...args)=>service.execute(...args)
  const accounts=[]
  const endpoint='https://dementia.mraus.de'
  for(const bucket of buckets.slice(0,count)) {
    const secret=randomBytes(32)
    const code='D1.owner.'+secret.toString('base64url')
    const proof=hash('dementia/storage/v1/'+code)
    const access={endpoint,region:'us-east-1',proof,bucket}
    const grant={account:randomUUID(),generation:1,keys:[randomBytes(32).toString('base64url')],devices:[]}
    const iv=randomBytes(12)
    const cipher=createCipheriv('aes-256-gcm',secret,iv)
    cipher.setAAD(Buffer.from(endpoint+'/'+bucket+'/dementia/v1/access/owner'))
    const box=Buffer.concat([cipher.update(JSON.stringify(grant)),cipher.final(),cipher.getAuthTag()])
    const owner=iv.toString('base64url')+'.'+box.toString('base64url')
    await execute({op:'claim',proof})
    const data={version:1,storage:{owner:hash(proof)},envelopes:{owner}}
    const {etag}=await execute({op:'publish',proof,bucket,base:null,data})
    accounts.push({...grant,code,bucket,proof,access,etag})
  }
  const server=http({execute}).listen(0,'127.0.0.1')
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port+'/v1/storage'
  return {accounts,config,execute,server,url,files,
    maintain:()=>service.maintain(),
    async restart() {
      service=storage(config,signer)
      await service.load()
    },
    async close() {
      await new Promise(resolve=>server.close(resolve))
      rmSync(path,{recursive:true})
    },
  }
}
