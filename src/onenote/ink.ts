async function encode(canvas:HTMLCanvasElement) {
  if(typeof OffscreenCanvas!=='undefined' && typeof createImageBitmap==='function') {
    let worker:Worker|undefined,bitmap:ImageBitmap|undefined
    try {
      worker=new Worker(new URL('./ink.worker.ts',import.meta.url),{type:'module'})
      const output=new Promise<Blob|null>(resolve=>{
        worker!.onmessage=({data})=>resolve(data)
        worker!.onerror=worker!.onmessageerror=()=>resolve(null)
      })
      bitmap=await createImageBitmap(canvas)
      worker.postMessage(bitmap,[bitmap])
      const blob=await output
      if(blob) return blob
    } catch {
      // Some WebViews expose OffscreenCanvas without transferable bitmaps.
    } finally {bitmap?.close();worker?.terminate()}
  }
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('ink'))))
}

// Render coordinates only. Do not mount XML, load images or evaluate styling
// from the source. Keep the original Graph InkML even for unsupported traces.
export function inkImage(root:DocumentFragment,ink:string) {
  const traces=Array.from(root.querySelectorAll('[data-ink]'),el=>el.getAttribute('data-ink')!)
  if(ink && !/<!DOCTYPE/i.test(ink)) {
    const xml=new DOMParser().parseFromString(ink,'application/xml')
    for(const trace of xml.getElementsByTagNameNS('*','trace')) traces.push(trace.textContent??'')
  }
  if(!traces.length) return
  const path=new Path2D()
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
  let points=0
  for(const trace of traces) {
    let start=true
    for(const pair of trace.split(',')) {
      if(!pair.trim()) continue
      const [x,y]=pair.trim().split(/\s+/,2).map(Number)
      if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>1e8||Math.abs(y)>1e8||++points>1_000_000) return
      left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y)
      if(start) path.moveTo(x,y)
      path.lineTo(x,y)
      start=false
    }
  }
  if(!points) return
  return async()=>{
    const canvas=document.createElement('canvas')
    const width=right-left,height=bottom-top
    const scale=2000/Math.max(8000,width,height)
    canvas.width=Math.ceil(width*scale)+32
    canvas.height=Math.ceil(height*scale)+32
    const ctx=canvas.getContext('2d')!
    ctx.fillStyle='white'
    ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.translate(16-left*scale,16-top*scale)
    ctx.scale(scale,scale)
    ctx.lineWidth=Math.max(2/scale,48)
    ctx.lineJoin=ctx.lineCap='round'
    ctx.stroke(path)
    return encode(canvas)
  }
}
