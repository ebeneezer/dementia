import { invoke, isTauri } from '@tauri-apps/api/core'
import { v4 as uuid, validate as isUuid } from 'uuid'
import { Gateway, type Codec, type Access } from './rgw'
import { hash, proofFor } from './cloud'
import type { Stored } from './model'

// Only the owner can issue grants. Bucket credentials are provisioned separately.
// Each device opens its own envelope. Key rotation excludes removed recipients.
export interface Connection {
  access: Access
  code: string
  account: string
  generation: number
  placeholder?: string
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
async function seal(scope: string, id: string, secret: string, grant: Grant) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await wrapKey(secret)
  const data = utf8.encode(JSON.stringify(grant))
  try {
    const encrypted = new Uint8Array(await crypto.subtle.encrypt(algorithm(scope,id,iv),key,data))
    return encode(iv) + '.' + encode(encrypted)
  } finally { data.fill(0) }
}

export async function unlock(gateway: Gateway, code: string, previous?: Connection) {
  const {id,secret} = parse(code)
  const {data,etag} = await gateway.access()
  if (data?.version !== 1 || typeof data?.envelopes?.[id] !== 'string') throw new Error('no-grant')
  const [iv,ciphertext] = data.envelopes[id].split('.')
  const key = await wrapKey(secret)
  const raw = await crypto.subtle.decrypt(algorithm(gateway.scope,id,decode(iv)),key,decode(ciphertext))
    .catch(() => { throw new Error('no-grant') })
  const grant: Grant = JSON.parse(new TextDecoder().decode(raw))
  new Uint8Array(raw).fill(0)
  if (!isUuid(grant.account) || !Number.isSafeInteger(grant.generation) || grant.generation < 1 ||
      !grant.keys.length || grant.keys.some(k => decode(k).length !== 32) ||
      (id === 'owner') !== Array.isArray(grant.devices) ||
      (previous && (previous.account !== grant.account || previous.generation > grant.generation))) {
    throw new Error('invalid-grant')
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

// The current key is used for every new write. Historical keys are only
// needed to open records last written before a device was revoked.
export async function createCodec(keys: string[]): Promise<Codec & {close():void}> {
  const raw = keys.map(decode)
  const native = isTauri()
  const wasm = native ? undefined : await import('./wasm/dementia_core')
  const vaults = wasm ? raw.map(k => new wasm.Vault(k)) : []
  return {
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
