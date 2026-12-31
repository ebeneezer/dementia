import type {Attachment} from './model'
import type {Store} from './storage'
import {original} from './media'

export function previewType(file:Attachment) {
  if(file.mime==='application/pdf' || /\.pdf$/i.test(file.name)) return 'pdf'
  if(/^image\/(png|jpe?g|gif|webp|avif|bmp|heic|heif)$/i.test(file.mime) ||
    /\.(png|jpe?g|gif|webp|avif|bmp|heic|heif)$/i.test(file.name)) return 'photo'
}

// Render untrusted files as pixels only. Never navigate the webview to a blob.
export async function drawPreview(store:Store,file:Attachment,width:number,page=1,source?:File) {
  const blob=source ?? await original(store,file)
  const canvas=document.createElement('canvas')
  const context=canvas.getContext('2d')!
  if(previewType(file)==='pdf') {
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
    const scale=Math.min(1,width/image.naturalWidth,width*2/image.naturalHeight)
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale))
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale))
    context.drawImage(image,0,0,canvas.width,canvas.height)
    return {canvas,pages:1}
  } finally {URL.revokeObjectURL(image.src)}
}
