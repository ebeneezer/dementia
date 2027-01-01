import {invoke,isTauri} from '@tauri-apps/api/core'
import {base64} from './binary'
import {safeName} from './media'
import {android,iosApp,windowsApp} from './platform'

let saving=false
async function sendToAndroid(blob:Blob,name:string,op:'share'|'save') {
  const channel=android
  if(!channel || saving) throw Error('busy')
  saving=true
  await new Promise<void>((resolve,reject)=>{
    const listener=async(event:Event)=>{
      const state=(event as CustomEvent).detail
      if(state==='next') {
        try {
          const next=blob.slice(offset,offset+393216)
          offset+=next.size
          channel.postMessage(JSON.stringify({op:'write',data:base64(new Uint8Array(await next.arrayBuffer()))}))
        } catch {channel.postMessage(JSON.stringify({op:'abort'}))}
        return
      }
      window.removeEventListener('export-state',listener)
      if(state==='error') reject(Error('storage'))
      else resolve()
    }
    let offset=0
    window.addEventListener('export-state',listener)
    try {channel.postMessage(JSON.stringify({op,name,mime:blob.type,size:blob.size}))}
    catch(error) {window.removeEventListener('export-state',listener);reject(error)}
  }).finally(()=>{saving=false})
}

// Keep at most one 384 KiB slice in flight, even for long videos and backups.
async function sendToIOS(blob:Blob,name:string,share:boolean) {
  if(saving) throw Error('busy')
  saving=true
  try {
    await invoke('export_begin',{name,size:blob.size})
    try {
      const step=393216
      for(let offset=0;offset<blob.size;offset+=step) {
        const part=await blob.slice(offset,offset+step).arrayBuffer()
        await invoke('export_append',{data:base64(new Uint8Array(part))})
      }
      await invoke('export_finish',{share})
    } catch(e) {
      await invoke('export_abort').catch(()=>{})
      throw e
    }
  } finally {saving=false}
}

export async function shareFile(file:File) {
  if(iosApp) return sendToIOS(file,safeName(file.name),true)
  if(android) return sendToAndroid(file,safeName(file.name),'share')
  await navigator.share({files:[file]})
}

// Sanitize only the suggested Windows filename. Preserve titles and originals.
function windowsName(name:string) {
  const clean=name.replace(/[<>:"|?*]/g,'_').replace(/[. ]+$/,'') || 'Dementia'
  return /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:[.]|$)/i.test(clean)?'_'+clean:clean
}

export async function saveFile(blob:Blob,filename:string) {
  const name=windowsApp?windowsName(safeName(filename)):safeName(filename)
  if(iosApp) return sendToIOS(blob,name,false)
  if(android) return sendToAndroid(blob,name,'save')
  if(isTauri()) {
    await invoke('save_export',{name,data:base64(new Uint8Array(await blob.arrayBuffer()))})
  } else {
    const link=document.createElement('a')
    link.download=name
    link.href=URL.createObjectURL(blob)
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  }
}
