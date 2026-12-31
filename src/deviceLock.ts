import {isTauri} from '@tauri-apps/api/core'
import {v4 as uuid,validate} from 'uuid'
import {unbase64} from './binary'
import {biometric} from './biometry'
import {t} from './language'
import {macApp} from './platform'
import {derivePassword} from './protection'

// Only slot identifiers live in WebView storage. A device's default secret is
// kept behind the native prompt. Individual locks keep unique salts and still
// use the v4 password format, including on a second device and in archives.
const defaultSlot='dementia.locks.default'
const binding=(salt:string)=>'dementia.locks.binding.'+salt
function slot(name:string) {
  if(!isTauri()) return
  try {
    const id=localStorage.getItem(name)
    if(id && validate(id)) return id
  } catch { /* Passwords remain available without WebView storage. */ }
}

export function hasDeviceCode(salt?:string) {
  return !!salt && !!slot(binding(salt))
}

export function forgetDevice(salt:string) {
  if(slot(binding(salt))) {
    localStorage.removeItem(binding(salt))
    return Promise.resolve('ok')
  }
  // The shared device slot must survive removal of one lock.
  return biometric('delete',salt)
}

export function deviceFor(salt:string,create:boolean) {
  const name=create?defaultSlot:binding(salt)
  let shared=slot(name)
  let id=shared??(create?uuid():salt)
  return {
    get id() {return id},
    get shared() {return !!shared},
    async status() {
      const state=await biometric('status',id)
      if(!shared || state!=='available') return state
      // The WebView data can outlive a removed keychain item. Never
      // overwrite an existing shared key while setting up a replacement.
      if(slot(name)===shared) localStorage.removeItem(name)
      shared=undefined
      id=create?uuid():salt
      return biometric('status',id)
    },
    async reveal() {
      if(!shared) throw Error('missing-slot')
      const bytes=unbase64(await biometric('read',id,undefined,t('Sperrcode anzeigen')))
      try {
        if(bytes.length!==32) throw Error('cancel')
        return code(bytes)
      } finally {bytes.fill(0)}
    },
    async read(reason?:string) {
      const bytes=unbase64(await biometric('read',id,undefined,reason))
      if(bytes.length!==32) throw Error('cancel')
      if(!shared) return bytes
      try {return await derivePassword(code(bytes),salt)}
      finally {bytes.fill(0)}
    },
    async setup() {
      const secret=crypto.getRandomValues(new Uint8Array(32))
      try {
        const reason=t('Neue Sperren in Dementia einrichten')
        if(await biometric('save',id,secret,reason)!=='ok') throw Error('cancel')
        // SecItemAdd installs the ACL without asking for Touch ID. Verify
        // access before ever relying on this key for a lock.
        if(macApp) {
          try {
            const check=unbase64(await biometric('read',id,undefined,reason))
            try {
              if(check.length!==32 || !secret.every((v,i)=>check[i]===v)) throw Error('cancel')
            } finally {check.fill(0)}
          } catch(e) {void biometric('delete',id).catch(()=>{});throw e}
        }
        return code(secret)
      } finally {secret.fill(0)}
    },
    remember(first:boolean) {
      // Write the binding before committing the lock. Never create an
      // inaccessible entry if the WebView cannot persist the reference.
      localStorage.setItem(binding(salt),id)
      if(first) localStorage.setItem(defaultSlot,id)
    },
  }
}

// 128 random bits. The printed, grouped string is the actual portable password.
function code(secret:Uint8Array) {
  return Array.from(secret.subarray(0,16),v=>v.toString(16).padStart(2,'0'))
    .join('').toUpperCase().match(/.{4}/g)!.join('-')
}
