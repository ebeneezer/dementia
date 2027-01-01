import { invoke, isTauri } from '@tauri-apps/api/core'
import { v4 as uuid, validate as isUuid } from 'uuid'
import { iosApp, macApp, windowsApp } from './platform'
import { Gateway, type Codec, type Access } from './rgw'
import { hash, issue, proofFor } from './cloud'
import {lockKeys} from './lockKeys'
import type { Stored } from './model'

// Each device opens its own envelope. Only the owner may replace the
// recipient list and rotate keys. A linked device can sponsor a new one.
export interface Connection {
  access: Access
  code: string
  account: string
  generation: number
  placeholder?: string
  release?: string
  imports?: {id:string;from:string;to:string}[]
}
interface Device { id: string; name: string; secret: string }
interface Keys { account: string; generation: number; keys: string[] }
interface Owner extends Keys { devices: Device[] }
export type Grant = Keys & { devices?: Device[] }
const encode = (data: Uint8Array) => {
  let s = ''
  for (const b of data) s += String.fromCharCode(b)
  return btoa(s).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}
function decode(s: string) {
  return Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')), c => c.charCodeAt(0))
}
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)))
const format = (id: string, secret: string) => 'D1.' + id + '.' + secret
export const recovery = () => format('owner', random())
export function parse(code: string) {
  const [version,id,secret,...tail] = code.split('.')
  if (version !== 'D1' || tail.length || (id !== 'owner' && !isUuid(id)) ||
      !/^[\w-]{43}$/.test(secret) || encode(decode(secret)) !== secret) throw new Error('invalid-code')
  return {id, secret}
}
const utf8 = new TextEncoder()
async function wrapKey(secret: string) {
  const raw = decode(secret)
  try {
    return await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt'])
  } finally { raw.fill(0) }
}
function algorithm(scope: string, id: string, iv: Uint8Array<ArrayBuffer>) {
  return {name:'AES-GCM',iv,additionalData:utf8.encode(scope + '/dementia/v1/access/' + id)}
}
async function seal(scope: string, id: string, secret: string, grant: unknown) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await wrapKey(secret)
  const data = utf8.encode(JSON.stringify(grant))
  try {
    const encrypted = new Uint8Array(await crypto.subtle.encrypt(algorithm(scope,id,iv),key,data))
    return encode(iv) + '.' + encode(encrypted)
  } finally { data.fill(0) }
}

async function openBox(scope:string,id:string,secret:string,box:string) {
  const [iv,ciphertext] = box.split('.')
  const key = await wrapKey(secret)
  const raw = await crypto.subtle.decrypt(algorithm(scope,id,decode(iv)),key,decode(ciphertext))
    .catch(() => { throw new Error('no-grant') })
  try { return JSON.parse(new TextDecoder().decode(raw)) }
  finally { new Uint8Array(raw).fill(0) }
}

export async function unlock(gateway: Gateway, code: string, previous?: Connection) {
  const {id,secret} = parse(code)
  const {data,etag} = await gateway.access()
  if (data?.version !== 1 || typeof data?.envelopes?.[id] !== 'string') throw new Error('no-grant')
  const grant: Grant = await openBox(gateway.scope,id,secret,data.envelopes[id])
  if (!isUuid(grant.account) || !Number.isSafeInteger(grant.generation) || grant.generation < 1 ||
      !grant.keys.length || grant.keys.some(k => decode(k).length !== 32) ||
      (id === 'owner') !== Array.isArray(grant.devices) ||
      (previous && (previous.account !== grant.account || previous.generation > grant.generation))) {
    throw new Error('invalid-grant')
  }
  // The issuer appends sponsors in creation order. Fold valid devices into
  // the next owner publish. Invalid additions must not lock out the owner.
  if (gateway.cloud && grant.devices && data.sponsors) {
    for (const child of Object.keys(data.sponsors)) {
      try {
        const {parent,box}=data.sponsors[child]
        const sponsor=grant.devices.find(d=>d.id===parent)
        if(!sponsor || !isUuid(child) || grant.devices.some(d=>d.id===child)) continue
        const device=await openBox(gateway.scope,'sponsor/'+parent+'/'+child,sponsor.secret,box)
        const code=format(child,device.secret)
        parse(code)
        if(device.id===child && typeof device.name==='string' && device.name.length<=80 &&
            data.storage[child]===await hash(await proofFor(code))) {
          grant.devices.push({id:child,name:device.name,secret:device.secret})
        }
      } catch { continue }
    }
  }
  return {grant,etag}
}

async function publish(gateway: Gateway, code: string, grant: Owner, base: string | null) {
  const {id,secret} = parse(code)
  if (id !== 'owner') throw new Error('no-grant')
  const {devices,...keys} = grant
  const envelopes: Record<string,string> = {owner:await seal(gateway.scope,id,secret,grant)}
  const storage = gateway.cloud ? {owner:await hash(await proofFor(code))} as Record<string,string> : undefined
  for (const device of devices) {
    envelopes[device.id] = await seal(gateway.scope,device.id,device.secret,keys)
    if(storage) storage[device.id]=await hash(await proofFor(format(device.id,device.secret)))
  }
  return gateway.publish({version:1,envelopes,storage},base)
}

export async function createAccount(gateway: Gateway, code: string) {
  for await (const item of gateway.list(gateway.cloud ? 1000 : 1,true)) {
    if (item.id==='claim') continue
    // The first publish may have succeeded immediately before a lost reply.
    if (gateway.cloud && item.id==='account') return (await unlock(gateway,code)).grant
    throw new Error('bucket-in-use')
  }
  const grant: Owner = {account:uuid(),generation:1,keys:[random()],devices:[]}
  await publish(gateway,code,grant,null)
  return grant
}

// A lost owner device knew the old device secrets as well. Invalidate all
// grants together and require fresh pairing after owner recovery.
export async function resetOwner(connection: Connection, nextCode: string) {
  const gateway = new Gateway(connection.access)
  const {grant,etag} = await unlock(gateway,connection.code,connection)
  if (!grant.devices) throw new Error('no-grant')
  const generation = grant.generation + 1
  await publish(gateway,nextCode,{account:grant.account,generation,keys:[random(),...grant.keys],devices:[]},etag)
  const access=gateway.cloud ? {...gateway.cloud,proof:await proofFor(nextCode)} : connection.access
  return {...connection,access,code:nextCode,generation}
}

export async function changeDevice(connection: Connection, operation: {add:string} | {remove:string}) {
  const gateway = new Gateway(connection.access)
  const {grant,etag} = await unlock(gateway,connection.code,connection)
  if ('add' in operation && !grant.devices && gateway.cloud) {
    const parent=parse(connection.code)
    const child={id:uuid(),name:operation.add.trim(),secret:random()}
    if (!child.name || child.name.length>80) throw new Error('invalid-name')
    const code=format(child.id,child.secret)
    const envelope=await seal(gateway.scope,child.id,child.secret,grant)
    const box=await seal(gateway.scope,'sponsor/'+parent.id+'/'+child.id,parent.secret,child)
    await issue('delegate',gateway.cloud.proof,{bucket:gateway.cloud.bucket,base:etag,
      id:child.id,parent:parent.id,box,envelope,recipient:await hash(await proofFor(code))})
    return code
  }
  if (!grant.devices) throw new Error('no-grant')
  let devices = grant.devices
  let invitation = ''
  if ('add' in operation) {
    const device = {id:uuid(),name:operation.add.trim(),secret:random()}
    if (!device.name || device.name.length > 80) throw new Error('invalid-name')
    devices.push(device)
    invitation = format(device.id,device.secret)
  } else {
    devices = devices.filter(d => d.id !== operation.remove)
    if (devices.length === grant.devices.length) throw new Error('no-grant')
    grant.keys.unshift(random())
  }
  grant.generation++
  await publish(gateway,connection.code,{...grant,devices},etag)
  return invitation
}

// QR pixels carry a fresh encryption key, never a reusable device code.
// A browser requesting access keeps a separate, undisplayed collection proof.
export async function pairingQR(value:string) {
  if (!/^D2\.[AIW]\.[\w-]{43}$/.test(value)) throw new Error('invalid-qr')
  const [,kind,secret]=value.split('.')
  if (encode(decode(secret))!==secret) throw new Error('invalid-qr')
  const proof=await hash('dementia/qr/v1/'+value)
  const ticket=await hash(proof)
  const send=(action:string,credential:string,box?:string)=>issue('qr',credential,{ticket,action,box})
  const collect=async (credential:string) => {
    const {box}=await send('collect',credential)
    if(!box) return
    const code=await openBox('dementia/qr/'+kind,ticket,secret,box)
    if(typeof code!=='string' || parse(code).id==='owner') throw new Error('invalid-qr')
    return code as string
  }
  const deliver=async (credential:string,code:string) => {
    if(parse(code).id==='owner') throw new Error('invalid-qr')
    await send('deliver',credential,await seal('dementia/qr/'+kind,ticket,secret,code))
  }
  function session(auth:string) {
    return {value,collect:()=>collect(auth),pending:()=>send('pending',auth),cancel:()=>send('cancel',auth).catch(()=>{})}
  }
  return {value,kind,deliver,collect:()=>collect(proof),inspect:(auth:string)=>send('inspect',auth),
    async scan() {
      // Only the first scanner can collect the grant, even if a second
      // device subsequently photographs the same screen.
      const auth=await hash(random())
      const device=navigator.userAgent.match(/Android|iPhone|iPad/)?.[0] ??
        (windowsApp?'Windows':iosApp?'iPad':macApp?'Mac':'Browser')
      await issue('qr',proof,{ticket,action:'scan',device,recipient:await hash(auth)})
      return session(auth)
    },
    async display(auth:string) {
      await send('offer',auth)
      return session(auth)
    }}
}

export async function displayQR(owner:string) {
  return (await pairingQR('D2.A.'+random())).display(owner)
}

// The current key is used for every new write. Historical keys are only
// needed to open records last written before a device was revoked.
export async function createCodec(keys: string[],account:string): Promise<Codec & {locks:ReturnType<typeof lockKeys>;close():void}> {
  const raw = keys.map(decode)
  const native = isTauri()
  const wasm = native ? undefined : await import('./wasm/dementia_core')
  const vaults = wasm ? raw.map(k => new wasm.Vault(k)) : []
  return {
    locks:lockKeys('account/'+account,raw),
    async seal(json) {
      if (!native) return vaults[0].seal(json)
      const bytes = await invoke<ArrayBuffer>('seal_remote',{key:Array.from(raw[0]),record:JSON.parse(json)})
      return new Uint8Array(bytes)
    },
    async open(id, bytes) {
      for (let i=0; i<raw.length; i++) {
        try {
          if (!native) return vaults[i].open(id,bytes)
          return JSON.stringify(await invoke<Stored>('open_remote',{key:Array.from(raw[i]),id,bytes:Array.from(bytes)}))
        } catch (error) {
          if (!String(error).includes('decryption')) throw error
        }
      }
      throw new Error('decryption')
    },
    close() {
      for (const k of raw) k.fill(0)
      for (const v of vaults) v.free()
    },
  }
}
