import {invoke,isTauri} from '@tauri-apps/api/core'
import {base64,unbase64} from './binary'
import {android,macApp,windowsApp} from './platform'
import {t} from './language'

export const method=windowsApp?'Windows Hello':macApp?'Touch ID':android?t('Biometrie'):t('Passkey')
type Operation='status'|'save'|'read'|'delete'
type Port={postMessage:(s:string)=>void;onmessage:(e:MessageEvent<string>)=>void}
const port=(window as Window & {DementiaBiometry?:Port}).DementiaBiometry
const random=()=>crypto.getRandomValues(new Uint8Array(32))
const slot=(salt:string)=>'dementia.passkey.'+salt

// A passkey alone must never suffice on the web. Require a PRF output
// following user verification to unwrap the password-derived key locally.
async function web(action:Operation,salt:string,key?:Uint8Array<ArrayBuffer>) {
  const name=slot(salt)
  if(action==='delete') { localStorage.removeItem(name); return 'ok' }
  const saved=localStorage.getItem(name)
  if(action==='status') {
    if(!window.PublicKeyCredential || !await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable() ||
       !(await PublicKeyCredential.getClientCapabilities?.())?.['extension:prf']) return ''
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
      authenticatorSelection:{authenticatorAttachment:'platform',userVerification:'required'},extensions,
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
  if(!result?.results) throw Error('prf')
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

export async function biometric(action:Operation,salt:string,key?:Uint8Array<ArrayBuffer>):Promise<string> {
  if(!isTauri()) return web(action,salt,key)
  const args={action,salt,data:key?base64(key):'',reason:t('Geschützten Inhalt in Dementia öffnen')}
  if(port) return new Promise((resolve,reject)=>{
    const token=crypto.randomUUID()
    const timer=setTimeout(()=>reject(Error('timeout')),90000)
    port.onmessage=e=>{
      const response=JSON.parse(e.data)
      if(response.token!==token) return
      clearTimeout(timer)
      resolve(response.result)
    }
    port.postMessage(JSON.stringify({...args,token}))
  })
  if(macApp || windowsApp) return invoke('biometric',args)
  return ''
}
