import {invoke,isTauri} from '@tauri-apps/api/core'
import {base64} from './binary'
import {safeName} from './media'
import {android,windowsApp} from './platform'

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

export async function shareFile(file:File) {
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
