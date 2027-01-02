import type {Attachment} from './model'
import type {Store} from './storage'
import type {PDFPageProxy} from 'pdfjs-dist'
import {blockSize,decryptPart,imageExtension,needsImageCheck,original} from './media'

const textName=/\.(txt|text|log|md|markdown|csv|tsv|jsonl?|xml|ya?ml|toml|ini|conf|html?|css|js|ts|jsx|tsx|py|rb|sh|rs|c|cpp|h|java|swift|kt|sql)$/i

function knownPreviewType(file:Attachment) {
  if(imageExtension(file.mime)) return 'photo'
  if(/\.txt$/i.test(file.name)) return
  if(file.mime==='application/pdf' || /\.pdf$/i.test(file.name)) return 'pdf'
  if(/\.(png|jpe?g|gif|webp|avif|bmp|heic|heif|tiff?)$/i.test(file.name)) return 'photo'
  if(/^video\/(webm|mp4|quicktime|x-m4v|ogg|x-matroska|3gpp)$/i.test(file.mime) ||
    (file.mime==='application/octet-stream' && /\.(webm|mp4|mov|m4v|ogv|mkv|3gp)$/i.test(file.name))) return 'video'
}

// A card becomes a photo only once the signature check and decoding succeed.
export function previewType(file:Attachment) {
  return needsImageCheck(file) ? 'photo' : knownPreviewType(file)
}

// Text is only opened in the dialog. Never turn markup into a document,
// navigate to a blob URL, or put large reports into the editor or note list.
export function dialogType(file:Attachment) {
  const preview=knownPreviewType(file)
  if(preview) return preview
  if(/\.txt$/i.test(file.name)) return 'text'
  if(/^audio\//i.test(file.mime)) return 'audio'
  if(/^video\//i.test(file.mime)) return 'video'
  if(/\.(mp3|wav|m4a|aac|flac|oga|opus)$/i.test(file.name)) return 'audio'
  return 'text' // Try undeclared UTF-8 files, including extensionless logs.
}

export async function readTextPreview(file:File,signal:AbortSignal) {
  const declared=textName.test(file.name) || /^(text\/|application\/(.*\+)?(json|xml|javascript)$)/i.test(file.type)
  const first=new Uint8Array(await file.slice(0,65536).arrayBuffer())
  const bom=first[0]===255 && first[1]===254 ? 'utf-16le' : first[0]===254 && first[1]===255 ? 'utf-16be' : ''
  if(!bom && first.includes(0)) throw Error('binary')
  if(!declared) new TextDecoder(bom || 'utf-8',{fatal:true}).decode(first,{stream:true})
  signal.throwIfAborted()
  const bytes=file.size===first.length ? first : await file.arrayBuffer()
  signal.throwIfAborted()
  let text:string
  try {text=new TextDecoder(bom || 'utf-8',{fatal:true}).decode(bytes)}
  catch(error) {
    if(!declared || bom) throw error
    // Older reports exported by Windows applications can still use ANSI.
    text=new TextDecoder('windows-1252').decode(bytes)
  }
  if(/[\x00-\x07\x0e-\x1a\x1c-\x1f]/.test(text)) throw Error('binary')
  return text
}

function scaled(source:HTMLVideoElement|HTMLImageElement|HTMLCanvasElement,w:number,h:number,width:number,rotation=0) {
  if(!w || !h) throw Error('empty-preview')
  const sideways=rotation===90 || rotation===270
  if(sideways) [w,h]=[h,w]
  const scale=Math.min(1,width/w,width*2/h)
  const canvas=document.createElement('canvas')
  canvas.width=Math.max(1,Math.round(w*scale))
  canvas.height=Math.max(1,Math.round(h*scale))
  const ctx=canvas.getContext('2d')!
  ctx.translate(canvas.width/2,canvas.height/2)
  ctx.rotate(rotation*Math.PI/180)
  const x=sideways?canvas.height:canvas.width,y=sideways?canvas.width:canvas.height
  ctx.drawImage(source,-x/2,-y/2,x,y)
  return canvas
}

// Rotate the visible pixels at their original resolution. The editor and
// the list can both do this without reading or retaining decrypted files.
export function turnPreview(host:HTMLElement,before:Attachment,after:Attachment) {
  const source=host.firstElementChild
  if(!(source instanceof HTMLCanvasElement) || before.id!==after.id || before.key!==after.key ||
     before.mime!==after.mime || before.size!==after.size || before.name!==after.name || before.small!==after.small) return false
  const angle=((after.rotation??0)-(before.rotation??0)+360)%360
  if(angle) {
    const canvas=scaled(source,source.width,source.height,Math.max(source.width,source.height),angle)
    source.replaceWith(canvas)
    host.style.setProperty('--file-ratio',String(canvas.width/canvas.height))
  }
  return true
}

export function mediaPlayer<K extends 'audio'|'video'>(kind:K,mime:string) {
  const player=document.createElement(kind)
  // WebKit without a media backend can crash even on assigning src. Allow
  // sniffing mislabeled files whenever a decoder is actually available.
  const formats=kind==='video'?['video/mp4','video/webm','video/ogg']:['audio/mpeg','audio/mp4','audio/wav','audio/ogg']
  if(![mime,...formats].some(type=>player.canPlayType(type))) throw Error('media-unavailable')
  return player
}

async function firstFrame(blob:Blob) {
  const video=mediaPlayer('video',blob.type)
  const url=URL.createObjectURL(blob)
  video.muted=true
  video.playsInline=true
  video.preload='auto'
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

export async function pdfTask(blob:Blob,signal?:AbortSignal) {
  const pdf=await import('pdfjs-dist')
  pdf.GlobalWorkerOptions.workerSrc=(await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  signal?.throwIfAborted()
  const data=await blob.arrayBuffer()
  signal?.throwIfAborted()
  // JPEG scans can crash WebKit's offscreen PDF decoder. Use PDF.js sampling.
  return pdf.getDocument({data,isEvalSupported:false,useSystemFonts:true,
    enableXfa:false,isImageDecoderSupported:false,isOffscreenCanvasSupported:false,maxImageSize:16_777_216})
}

export function renderPage(sheet:PDFPageProxy,canvas:HTMLCanvasElement,width:number,turn=0) {
  const rotation=sheet.rotate+turn
  const bounds=sheet.getViewport({scale:1,rotation})
  const viewport=sheet.getViewport({scale:Math.min(width/bounds.width,width*2/bounds.height),rotation})
  canvas.width=Math.ceil(viewport.width)
  canvas.height=Math.ceil(viewport.height)
  return sheet.render({canvas,viewport})
}

// Render untrusted files as pixels only. Never navigate the webview to a blob.
export async function drawPreview(store:Store,file:Attachment,width:number,page=1,source?:File) {
  const type=previewType(file)
  if(type==='video') return {canvas:await videoPoster(store,file,width),pages:1}
  const blob=source ?? await original(store,file,'preview')
  if(type==='pdf') {
    const canvas=document.createElement('canvas')
    const task=await pdfTask(blob)
    try {
      const doc=await task.promise
      const sheet=await doc.getPage(page)
      await renderPage(sheet,canvas,width,file.rotation).promise
      return {canvas,pages:doc.numPages}
    } finally {await task.destroy()}
  }
  const image=new Image()
  image.src=URL.createObjectURL(blob)
  try {
    await image.decode()
    return {canvas:scaled(image,image.naturalWidth,image.naturalHeight,width,file.rotation),pages:1}
  } finally {URL.revokeObjectURL(image.src)}
}
