import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {once} from 'node:events'

// Bind the same IPC calls as the installed app to a private Rust process.
// The renderer remains Playwright. No OS keychain or real camera is used.
export async function native(p,{localOnly=false,save,biometric,biometryKind,exportCommand,observe,languages=['de-DE'],region}={}) {
  const child=spawn((process.env.CARGO_TARGET_DIR||'target')+'/debug/examples/device',[],{stdio:['pipe','pipe','inherit']})
  const pending=[]
  createInterface({input:child.stdout}).on('line',line=>{
    const {resolve,reject}=pending.shift()
    const result=JSON.parse(line)
    if(result.Err) reject(Error(result.Err))
    else resolve(result.Ok)
  })
  let interrupted=false,arm=false,receive=false
  const exit=once(child,'exit')
  child.on('exit',()=>pending.splice(0).forEach(({reject})=>reject(Error('device stopped'))))
  p.on('close',()=>child.stdin.end())
  await p.exposeFunction('nativeInvoke',async(cmd,args)=>{
    observe?.(cmd,args)
    if(cmd==='biometry_kind') return biometryKind??''
    if(cmd.startsWith('export_') && exportCommand) return exportCommand(cmd,args)
    if(cmd==='biometric') return biometric?.(args)??''
    if(cmd==='regional_locale') return region || languages[0]
    if(cmd==='languages') return languages
    if(cmd==='camera_open') throw Error('camera-missing')
    if(cmd==='local_only' && localOnly) return true
    if(cmd==='save_export' && save) return save(args.name,Buffer.from(args.data,'base64'))
    if(cmd==='write_part') args.data=Array.from(Buffer.from(args.data,'base64'))
    const result=await new Promise((resolve,reject)=>{
      pending.push({resolve,reject})
      child.stdin.write(JSON.stringify({cmd,...args})+'\n')
    })
    // Tauri returns a binary response. Sending a million individually
    // serialized numbers per block through Playwright stalls every profile.
    if(cmd==='read_part') return Buffer.from(result).toString('base64')
    if(cmd==='write_state' && arm && JSON.parse(args.json).applying) receive=true
    if(receive && cmd==='save_record') {
      interrupted=true
      receive=arm=false
      // The record is durable, but no success reaches the replica. Reload
      // while the preceding journal is still the only receipt.
      throw Error('interrupted-save')
    }
    return result
  })
  await p.addInitScript(()=>{
    window.isTauri=true
    window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
      const result=await window.nativeInvoke(cmd,args)
      if(cmd!=='read_part') return result
      return Uint8Array.from(atob(result),c=>c.charCodeAt(0)).buffer
    }}
  })
  return {arm:()=>{arm=true},interrupted:()=>interrupted,exit}
}
