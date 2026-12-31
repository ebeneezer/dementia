import type {Attachment} from './model'
import type {Store} from './storage'
import {blockSize,decryptPart,original} from './media'

export function previewType(file:Attachment) {
  if(file.mime==='application/pdf' || /\.pdf$/i.test(file.name)) return 'pdf'
  if(/^image\/(png|jpe?g|gif|webp|avif|bmp|heic|heif)$/i.test(file.mime) ||
    /\.(png|jpe?g|gif|webp|avif|bmp|heic|heif)$/i.test(file.name)) return 'photo'
  if(/^video\/(webm|mp4|quicktime|x-m4v|ogg|x-matroska|3gpp)$/i.test(file.mime) ||
    (file.mime==='application/octet-stream' && /\.(webm|mp4|mov|m4v|ogv|mkv|3gp)$/i.test(file.name))) return 'video'
}

function scaled(source:HTMLVideoElement|HTMLImageElement|HTMLCanvasElement,w:number,h:number,width:number) {
  if(!w || !h) throw Error('empty-preview')
  const scale=Math.min(1,width/w,width*2/h)
  const canvas=document.createElement('canvas')
  canvas.width=Math.max(1,Math.round(w*scale))
  canvas.height=Math.max(1,Math.round(h*scale))
  canvas.getContext('2d')!.drawImage(source,0,0,canvas.width,canvas.height)
  return canvas
}

async function firstFrame(blob:Blob) {
  const video=document.createElement('video')
  const url=URL.createObjectURL(blob)
  video.muted=true
  video.playsInline=true
  // Use the browser's default for a single frame. Forcing 'auto' can
  // stall Chromium at HAVE_METADATA on recordings of unknown duration.
  let timer:ReturnType<typeof setTimeout>|undefined
  try {
    await new Promise<void>((resolve,reject)=>{
      const failed=()=>reject(Error('video-preview'))
      timer=setTimeout(failed,8000)
      video.onloadeddata=()=>resolve()
      video.onerror=failed
      video.src=url
    })
    return scaled(video,video.videoWidth,video.videoHeight,1080)
  } finally {
    clearTimeout(timer)
    video.onloadeddata=video.onerror=null
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

async function videoFrame(store:Store,file:Attachment) {
  // WebM recordings usually have a complete key frame in the first chunk.
  // Avoid decrypting an entire film just to display a small thumbnail.
  if(file.size>blockSize && (file.mime==='video/webm' || /\.webm$/i.test(file.name))) {
    const bytes=await store.readPart(file.id,0)
    if(!bytes) throw Error('missing-part')
    const first=await decryptPart(file,0,bytes)
    try {return await firstFrame(new Blob([first],{type:'video/webm'}))}
    catch { /* A large first frame may span multiple chunks. */ }
  }
  return firstFrame(await original(store,file))
}

// The list and the editor often request the same movie together. Share only
// the pending decode. Each view needs its own canvas, never a shared DOM node.
const decoding=new WeakMap<Store,Map<string,Promise<HTMLCanvasElement>>>()
async function videoPoster(store:Store,file:Attachment,width:number) {
  let tasks=decoding.get(store)
  if(!tasks) {tasks=new Map();decoding.set(store,tasks)}
  let task=tasks.get(file.id)
  if(!task) {
    task=videoFrame(store,file).finally(()=>tasks.delete(file.id))
    tasks.set(file.id,task)
  }
  const frame=await task
  return scaled(frame,frame.width,frame.height,width)
}

// Render untrusted files as pixels only. Never navigate the webview to a blob.
export async function drawPreview(store:Store,file:Attachment,width:number,page=1,source?:File) {
  const type=previewType(file)
  if(type==='video') return {canvas:await videoPoster(store,file,width),pages:1}
  const blob=source ?? await original(store,file)
  if(type==='pdf') {
    const canvas=document.createElement('canvas')
    const pdf=await import('pdfjs-dist')
    pdf.GlobalWorkerOptions.workerSrc=(await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
    // JPEG scans can crash WebKit's offscreen PDF decoder. Use PDF.js sampling.
    const task=pdf.getDocument({data:await blob.arrayBuffer(),isEvalSupported:false,useSystemFonts:true,
      enableXfa:false,isImageDecoderSupported:false,isOffscreenCanvasSupported:false,maxImageSize:16_777_216})
    try {
      const doc=await task.promise
      const sheet=await doc.getPage(page)
      const bounds=sheet.getViewport({scale:1})
      const viewport=sheet.getViewport({scale:Math.min(width/bounds.width,width*2/bounds.height)})
      canvas.width=Math.ceil(viewport.width)
      canvas.height=Math.ceil(viewport.height)
      await sheet.render({canvas,viewport}).promise
      return {canvas,pages:doc.numPages}
    } finally {await task.destroy()}
  }
  const image=new Image()
  image.src=URL.createObjectURL(blob)
  try {
    await image.decode()
    return {canvas:scaled(image,image.naturalWidth,image.naturalHeight,width),pages:1}
  } finally {URL.revokeObjectURL(image.src)}
}
