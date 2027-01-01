import {invoke,isTauri} from '@tauri-apps/api/core'
import {base64,unbase64} from './binary'
import {android,iosApp,macApp,windowsApp} from './platform'
import {german,t} from './language'

// iPadOS can advertise a desktop Mac user agent in Safari.
const macBrowser=!isTauri() && navigator.maxTouchPoints<=1 &&
  (/^Mac/.test(navigator.platform) || /Macintosh/.test(navigator.userAgent))
const iosMethod=iosApp ? await invoke<string>('biometry_kind').catch(()=>'') : ''
const method=iosApp?(iosMethod||t('Biometrie')):windowsApp?'Windows Hello':macApp || macBrowser?'Touch ID':android?t('Biometrie'):t('Passkey')
export const unlockLabel=german?method+' auf diesem Gerät':'Use '+method+' on this device'
export const unlockSetting='dementia.locks.systemUnlock'
const passkeyPrefix='dementia.passkey.'

// The choice belongs to the installation, never to a synced note or folder.
// Existing web profiles with a passkey keep automatic unlock after upgrading.
export function systemUnlockEnabled() {
  const saved=localStorage.getItem(unlockSetting)
  if(saved!==null) return saved==='on'
  if(isTauri() || macBrowser && hasWebAuthn()) return true
  for(let i=0;i<localStorage.length;i++) {
    if(localStorage.key(i)?.startsWith(passkeyPrefix)) return true
  }
  return false
}

function hasWebAuthn() {
  return window.isSecureContext && !!window.PublicKeyCredential &&
    typeof navigator.credentials?.create==='function' && typeof navigator.credentials?.get==='function'
}

type Operation='status'|'save'|'read'|'delete'
// The system supplies the app name and authentication instructions.
const prompts={
  unlock:t('Entsperren'),
  lock:t('Sperren'),
  remove:t('Sperre entfernen'),
  delete:t('In den Papierkorb'),
  restore:t('Wiederherstellen'),
  purge:t('Endgültig löschen'),
  code:t('Sperrcode anzeigen'),
}
export type Purpose=keyof typeof prompts
type Port={postMessage:(s:string)=>void;onmessage:(e:MessageEvent<string>)=>void}
const port=(window as Window & {DementiaBiometry?:Port}).DementiaBiometry
const random=()=>crypto.getRandomValues(new Uint8Array(32))
const slot=(salt:string)=>passkeyPrefix+salt

// A passkey alone must never suffice on the web. Require a PRF output
// following user verification to unwrap the password-derived key locally.
async function web(action:Operation,salt:string,key?:Uint8Array<ArrayBuffer>) {
  const name=slot(salt)
  if(action==='delete') { localStorage.removeItem(name); return 'ok' }
  const saved=localStorage.getItem(name)
  if(action==='status') {
    // A capabilities report can omit PRF even on a working platform.
    // Keep the click's user activation and require actual PRF output below.
    if(!hasWebAuthn()) return ''
    return saved?'saved':'available'
  }
  const input=new TextEncoder().encode(name)
  const extensions={prf:{eval:{first:input}}}
  let id:string
  let result:AuthenticationExtensionsPRFOutputs|undefined
  if(action==='save') {
    const credential=await navigator.credentials.create({publicKey:{
      challenge:random(),rp:{name:'Dementia'},user:{id:random(),name:'Dementia',displayName:'Dementia'},
      pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
      authenticatorSelection:{authenticatorAttachment:'platform',userVerification:'required',
        residentKey:'required'},extensions,
    }}) as PublicKeyCredential
    id=base64(new Uint8Array(credential.rawId))
    result=credential.getClientExtensionResults().prf
    if(!result?.enabled && !result?.results) throw Error('prf')
  } else id=JSON.parse(saved!).id
  if(!result?.results) {
    const credential=await navigator.credentials.get({publicKey:{
      challenge:random(),userVerification:'required',extensions,
      allowCredentials:[{type:'public-key',id:unbase64(id),transports:['internal']}],
    }}) as PublicKeyCredential
    result=credential.getClientExtensionResults().prf
  }
  if(result?.results?.first?.byteLength!==32) throw Error('prf')
  const wrapping=await crypto.subtle.importKey('raw',result.results.first,'AES-GCM',false,['encrypt','decrypt'])
  if(action==='save') {
    const iv=crypto.getRandomValues(new Uint8Array(12))
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:input},wrapping,key!)
    localStorage.setItem(name,JSON.stringify({id,iv:base64(iv),body:base64(new Uint8Array(data))}))
    return 'ok'
  }
  const {iv,body}=JSON.parse(saved!)
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:unbase64(iv),additionalData:input},wrapping,unbase64(body))
  return base64(new Uint8Array(data))
}

// A delayed Android response (for example after cancellation) must never
// consume the callback of a later operation or expose its key.
const waiting=new Map<string,(result:string)=>void>()
if(port) port.onmessage=e=>{
  try {
    const {token,result}=JSON.parse(e.data)
    if(typeof result==='string') waiting.get(token)?.(result)
  } catch { /* Ignore malformed replies. */ }
}

export async function biometric(action:Operation,salt:string,key?:Uint8Array<ArrayBuffer>,purpose:keyof typeof prompts='unlock'):Promise<string> {
  if(!isTauri()) return web(action,salt,key)
  const args={action,salt,data:key?base64(key):'',reason:prompts[purpose]}
  if(port) return new Promise((resolve,reject)=>{
    const token=crypto.randomUUID()
    const timer=setTimeout(()=>{waiting.delete(token);reject(Error('timeout'))},action==='status'?2000:90000)
    waiting.set(token,result=>{
      clearTimeout(timer)
      waiting.delete(token)
      resolve(result)
    })
    try {port.postMessage(JSON.stringify({...args,token,
      fallback:t('Abbrechen')}))}
    catch(e) {clearTimeout(timer);waiting.delete(token);reject(e)}
  })
  if(iosApp) return invoke('biometric',{...args,caption:''})
  if(macApp) return invoke('biometric',{...args,
    caption:purpose==='unlock'?t('Touch ID um zu entsperren'):args.reason})
  if(windowsApp) return invoke('biometric',args)
  return ''
}
