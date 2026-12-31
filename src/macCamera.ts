import {invoke,isTauri} from '@tauri-apps/api/core'
import {android} from './platform'

// The two native clients share the same bundle. Browsers (including Safari on
// macOS) keep using the browser's own capture and permission controls.
export const macCamera=isTauri() && !android && (/^Mac/.test(navigator.platform) || /Macintosh/.test(navigator.userAgent))

export async function openBuiltInCamera(canvas:HTMLCanvasElement,signal:AbortSignal,
  failed:(error:unknown)=>void,film=false) {
  const token=await invoke<number>('camera_open')
  let timer:ReturnType<typeof setTimeout>
  function stop() {
    clearTimeout(timer)
    window.removeEventListener('pagehide',stop)
    void invoke('camera_close',{token}).catch(()=>{})
  }
  if(signal.aborted) {stop();throw signal.reason}
  signal.addEventListener('abort',stop,{once:true})
  window.addEventListener('pagehide',stop,{once:true})

  async function frame(width:number) {
    signal.throwIfAborted()
    const bytes=await invoke<ArrayBuffer>('camera_frame',{token,width})
    signal.throwIfAborted()
    return new Blob([bytes],{type:'image/jpeg'})
  }
  const ctx=canvas.getContext('2d',{alpha:false})!
  // Pull just one frame at a time. Neither native buffers nor pending IPC
  // messages accumulate when the WebView is slow.
  async function paint() {
    const start=performance.now()
    const image=await frame(film?1280:800)
    if(!image.size) return false
    const bitmap=await createImageBitmap(image)
    try {
      signal.throwIfAborted()
      if(canvas.width!==bitmap.width || canvas.height!==bitmap.height) {
        canvas.width=bitmap.width
        canvas.height=bitmap.height
      }
      ctx.drawImage(bitmap,0,0)
    } finally {bitmap.close()}
    timer=setTimeout(()=>void paint().catch(failed),(film?40:67)-(performance.now()-start))
    return true
  }
  while(!await paint()) await new Promise(resolve=>setTimeout(resolve,80))
  return {
    photo:()=>frame(0),
    async recordStream() {
      // Only ask WebKit for sound. A video request could open the system's
      // preferred USB or Continuity camera, even just for the permission prompt.
      const stream=await navigator.mediaDevices.getUserMedia({video:false,audio:true})
      try {
        signal.throwIfAborted()
        stream.addTrack(canvas.captureStream(25).getVideoTracks()[0])
        return stream
      } catch(error) {
        stream.getTracks().forEach(track=>track.stop())
        throw error
      }
    },
  }
}
