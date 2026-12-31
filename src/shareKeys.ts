import {base64,unbase64} from './binary'
import {hash} from './cloud'
import {validate} from 'uuid'

export type RequestShare = <T>(action:string, fields?:object)=>Promise<T>
type Identity = {person:string;publicKey:string;privateBox:string}
type Link = {id:string;owner:string;recipient:string;root:string;kind:'note'|'folder'}
const bytes=new TextEncoder()
const curve={name:'ECDH',namedCurve:'P-256'}
const cipher={name:'AES-GCM',length:256}
export const encode=(raw:Uint8Array)=>base64(raw).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
export const decode=(s:string)=>unbase64(s.replaceAll('-','+').replaceAll('_','/'))
const context=(name:string)=>bytes.encode('dementia/sharing/v1/'+name)

async function derive(secret:Uint8Array<ArrayBuffer>,label:string) {
  try {
    const key=await crypto.subtle.importKey('raw',secret,'HKDF',false,['deriveKey'])
    return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:context('keys'),info:context(label)},
      key,cipher,false,['encrypt','decrypt'])
  } finally {secret.fill(0)}
}

export async function sealBox(key:CryptoKey,label:string,data:unknown) {
  const iv=crypto.getRandomValues(new Uint8Array(12))
  const raw=bytes.encode(JSON.stringify(data))
  try {
    const body=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context(label)},key,raw)
    return encode(iv)+'.'+encode(new Uint8Array(body))
  } finally {raw.fill(0)}
}
export async function openBox<T>(key:CryptoKey,label:string,box:string):Promise<T> {
  const [iv,body,...extra]=box.split('.')
  if(!body || iv.length!==16 || extra.length) throw Error('invalid-box')
  const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(iv),additionalData:context(label)},key,decode(body))
  try {return JSON.parse(new TextDecoder().decode(raw))}
  finally {new Uint8Array(raw).fill(0)}
}

const linkName=(g:Link)=>[g.id,g.owner,g.recipient,g.root,g.kind].join('/')
const contact=async(person:string,key:string)=>'D3.'+person+'.'+(await hash(key)).slice(0,32)

// The contact code pins a public key. Unlike pairing, it contains no secret
// and cannot unlock any part of the sender's collection.
export async function shareIdentity(call:RequestShare,keys:string[]) {
  let profile=await call<Identity>('identity')
  const name='identity/'+profile.person
  if(!profile.privateBox) {
    const pair=await crypto.subtle.generateKey(curve,true,['deriveBits'])
    const publicKey=encode(new Uint8Array(await crypto.subtle.exportKey('spki',pair.publicKey)))
    const raw=new Uint8Array(await crypto.subtle.exportKey('pkcs8',pair.privateKey))
    try {
      const wrapping=await derive(decode(keys[0]),name)
      const privateBox=await sealBox(wrapping,name+'/'+publicKey,encode(raw))
      profile=await call<Identity>('identity',{publicKey,privateBox})
    } finally {raw.fill(0)}
  }
  const {person,publicKey,privateBox}=profile
  if(!validate(person) || name!=='identity/'+person) throw Error('invalid-identity')
  // An existing identity survives a device-key rotation. Only an authenticated
  // account can fetch this box, and no account key goes to the sharing service.
  for(const secret of keys) {
    const wrapping=await derive(decode(secret),name)
    const encoded=await openBox<string>(wrapping,name+'/'+publicKey,privateBox).catch(()=>null)
    if(!encoded) continue
    const raw=decode(encoded)
    let privateKey:CryptoKey
    try {privateKey=await crypto.subtle.importKey('pkcs8',raw,curve,false,['deriveBits'])}
    finally {raw.fill(0)}
    async function peer(g:Link,code?:string) {
      const other=g.owner===person ? g.recipient : g.owner
      const result=await call<Pick<Identity,'publicKey'|'person'>>('lookup',{person:other})
      if(result.person!==other || (code && code!==await contact(other,result.publicKey))) throw Error('invalid-contact')
      const pub=await crypto.subtle.importKey('spki',decode(result.publicKey),curve,false,[])
      const shared=await crypto.subtle.deriveBits({name:'ECDH',public:pub},privateKey,256)
      return derive(new Uint8Array(shared),'recipient/'+linkName(g))
    }
    return {
      person,code:await contact(person,publicKey),
      async invite(g:Link,code:string) {
        const name=linkName(g)
        const random=crypto.getRandomValues(new Uint8Array(32))
        const data=encode(random)
        const key=await derive(random,'content/'+name)
        const ownerBox=await sealBox(wrapping,'owner/'+name,data)
        const recipientBox=await sealBox(await peer(g,code),'recipient/'+name,data)
        return {key,ownerBox,recipientBox}
      },
      async open(g:Link,envelope:string) {
        const name=linkName(g)
        const owner=person===g.owner
        const data=await openBox<string>(owner?wrapping:await peer(g),(owner?'owner/':'recipient/')+name,envelope)
        return derive(decode(data),'content/'+name)
      },
    }
  }
  throw Error('invalid-identity')
}
