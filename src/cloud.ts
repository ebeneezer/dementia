import type { CloudAccess } from './rgw'

export const endpoint = 'https://dementia.mraus.de'
export async function hash(value:string) {
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
}
// A high-entropy device code has two separate uses. Only a scoped proof is
// sent to the issuer. The public grant document contains its verifier.
export const proofFor = (code:string) => hash('dementia/storage/v1/'+code)

type Operation = 'reserve'|'claim'|'open'|'sign'|'publish'|'active'|'release'|'delegate'|'qr'|'share'
export async function issue(op:Operation, proof:string, fields:object={}) {
  const response = await fetch(endpoint+'/.dementia/v1/storage',{
    method:'POST',headers:{'Content-Type':'application/json'},
    credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
    signal:AbortSignal.timeout(15000),body:JSON.stringify({...fields,op,proof}),
  })
  if(op==='share' && response.status===404) throw new Error('share-missing')
  if(response.status===409) throw new Error(op==='claim'||op==='reserve'?'cloud-busy':'access-conflict')
  if(response.status===410) throw new Error('qr-expired')
  if(response.status===403) throw new Error('no-grant')
  if(response.status===429) throw new Error('cloud-busy')
  if(!response.ok) throw new Error('cloud-offline')
  return response.json()
}
export async function allocate(code:string,create:boolean):Promise<CloudAccess> {
  const proof=await proofFor(code)
  const {bucket}=await issue(create?'claim':'open',proof)
  if(typeof bucket!=='string' || !/^dementia-auto-[a-f0-9]{24}$/.test(bucket)) throw new Error('cloud-invalid')
  return {endpoint,bucket,region:'us-east-1',proof}
}
