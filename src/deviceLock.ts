import {v4 as uuid,validate} from 'uuid'
import {unbase64} from './binary'
import {biometric,type Purpose} from './biometry'
import {macApp} from './platform'
import {derivePassword} from './protection'
import {lockKeys} from './lockKeys'

// Neither the device credential nor a usable note key goes into WebView
// storage. An imported key is sealed specifically to this authenticator.
const defaultSlot='dementia.locks.default'
const binding=(salt:string)=>'dementia.locks.binding.'+salt
const imported=(salt:string)=>'dementia.locks.import.'+salt
function slot(name:string) {
  try {
    const id=localStorage.getItem(name)
    if(id && validate(id)) return id
  } catch { /* Passwords remain available without WebView storage. */ }
}

export function hasDeviceCode(salt?:string) {
  return !!salt && !!slot(binding(salt)) && !localStorage.getItem(imported(salt))
}

export function forgetDevice(salt:string) {
  if(slot(binding(salt))) {
    localStorage.removeItem(binding(salt))
    localStorage.removeItem(imported(salt))
    return Promise.resolve('ok')
  }
  // The shared device slot must survive removal of one lock.
  return biometric('delete',salt)
}

// Creating a Secure Enclave key doesn't prove that Touch ID can use it.
// Check both first-time setup and enrollment of a password-protected item.
export async function saveDevice(id:string,secret:Uint8Array<ArrayBuffer>,purpose:Purpose='enroll') {
  const result=await biometric('save',id,secret,purpose)
  if(result!=='ok' || !macApp) return result
  try {
    const check=unbase64(await biometric('read',id,undefined,purpose))
    try {
      if(check.length!==32 || !secret.every((v,i)=>check[i]===v)) throw Error('cancel')
    } finally {check.fill(0)}
    return result
  } catch(e) {
    await biometric('delete',id).catch(()=>{})
    throw e
  }
}

async function read(id:string,purpose:Purpose) {
  const bytes=unbase64(await biometric('read',id,undefined,purpose))
  if(bytes.length===32) return bytes
  bytes.fill(0)
  throw Error('cancel')
}

// One system approval for creation, first use on a paired device, or
// management of an opaque record. No unrelated note key is required.
export async function authenticate(purpose:Purpose) {
  const shared=slot(defaultSlot)
  const id=shared??uuid()
  const state=await biometric('status',id)
  if(shared && state==='saved') return {id,secret:await read(id,purpose)}
  if(state!=='available') throw Error('unavailable')
  const next=shared?uuid():id
  const secret=crypto.getRandomValues(new Uint8Array(32))
  let saved=false
  try {
    if(await saveDevice(next,secret,purpose)!=='ok') throw Error('cancel')
    saved=true
    localStorage.setItem(defaultSlot,next)
    return {id:next,secret}
  } catch(e) {
    secret.fill(0)
    if(saved) void biometric('delete',next).catch(()=>{})
    throw e
  }
}

export async function createDeviceLock(salt:string) {
  const {id,secret}=await authenticate('lock')
  try {
    localStorage.setItem(binding(salt),id)
    return await derivePassword(code(secret),salt)
  } finally {secret.fill(0)}
}

export async function importDeviceLock(root:string,salt:string,receive:()=>Promise<Uint8Array<ArrayBuffer>>) {
  const {id,secret}=await authenticate('unlock')
  try {
    const key=await receive()
    try {
      const wrapped=await lockKeys('device/'+id,[secret]).seal(root,salt,key)
      localStorage.setItem(imported(salt),wrapped)
      localStorage.setItem(binding(salt),id)
      return key
    } catch(e) {key.fill(0);throw e}
  } finally {secret.fill(0)}
}

export function deviceFor(root:string,salt:string) {
  const name=binding(salt)
  let shared=slot(name)
  return {
    async status() {
      const state=await biometric('status',shared??salt)
      if(!shared || state!=='available') return state
      // The WebView data can outlive a removed keychain item.
      if(slot(name)===shared) await forgetDevice(salt)
      shared=undefined
      return biometric('status',salt)
    },
    async reveal() {
      if(!shared || !hasDeviceCode(salt)) throw Error('missing-slot')
      const bytes=await read(shared,'code')
      try {return code(bytes)} finally {bytes.fill(0)}
    },
    async read(purpose:Purpose) {
      const bytes=await read(shared??salt,purpose)
      if(!shared) return bytes
      try {
        const box=localStorage.getItem(imported(salt))
        if(box) return await lockKeys('device/'+shared,[bytes]).open(root,salt,box)
        return await derivePassword(code(bytes),salt)
      } finally {bytes.fill(0)}
    },
  }
}

// 128 random bits. The printed, grouped string is the actual portable password.
function code(secret:Uint8Array) {
  return Array.from(secret.subarray(0,16),v=>v.toString(16).padStart(2,'0'))
    .join('').toUpperCase().match(/.{4}/g)!.join('-')
}
