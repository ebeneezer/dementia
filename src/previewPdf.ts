import type {PDFPageProxy,RenderTask} from 'pdfjs-dist'
import {t} from './language'
import {pdfTask,renderPage} from './preview'

// Keep a single PDF.js document for the dialog. Empty page boxes preserve
// the scroll range without retaining a full-size canvas for every sheet.
export async function previewPdf(stage:HTMLElement,file:File,signal:AbortSignal,
  position:(page:number,total:number)=>void,changed:(zoomed:boolean)=>void,turn=0) {
  const task=await pdfTask(file,signal)
  const destroy=()=>void task.destroy().catch(()=>{})
  if(signal.aborted) {destroy();signal.throwIfAborted()}
  signal.addEventListener('abort',destroy,{once:true})
  const doc=await task.promise
  const firstPage=await doc.getPage(1)
  const first=firstPage.getViewport({scale:1,rotation:firstPage.rotate+turn})
  signal.throwIfAborted()
  const book=document.createElement('div')
  book.className='pdfDocument'
  book.style.setProperty('--page-ratio',String(first.width/first.height))
  const pages=Array.from({length:doc.numPages},(_,i)=>{
    const box=document.createElement('div')
    box.className='pdfPage'
    box.dataset.page=String(i+1)
    box.setAttribute('role','img')
    box.setAttribute('aria-label',t('Seite')+' '+(i+1))
    book.append(box)
    return box
  })
  stage.replaceChildren(book)
  const active=new Map<number,()=>void>()
  async function paint(i:number) {
    const box=pages[i]
    const canvas=document.createElement('canvas')
    let sheet:PDFPageProxy|undefined,render:RenderTask|undefined,disposed=false
    active.set(i,()=>{
      disposed=true
      render?.cancel()
      sheet?.cleanup()
      box.replaceChildren()
      canvas.width=canvas.height=0
    })
    box.textContent=t('Bitte warten …')
    try {
      sheet=await doc.getPage(i+1)
      if(disposed) return
      const bounds=sheet.getViewport({scale:1,rotation:sheet.rotate+turn})
      const above=box.offsetTop+box.offsetHeight<=stage.scrollTop
      const old=box.offsetHeight
      box.style.aspectRatio=String(bounds.width/bounds.height)
      // A nearby landscape page may be shorter than its initial placeholder.
      if(above) stage.scrollTop+=box.offsetHeight-old
      render=renderPage(sheet,canvas,1800,turn)
      await render.promise
      if(!disposed) box.replaceChildren(canvas)
    } catch {
      if(!disposed) box.textContent=t('Keine Vorschau verfügbar.')
    }
  }
  function indexAt(y:number) {
    let lo=0,hi=pages.length
    while(lo+1<hi) {
      const mid=Math.floor((lo+hi)/2)
      if(pages[mid].offsetTop<=y) lo=mid
      else hi=mid
    }
    return lo
  }
  let current=-1,selectedTop=-1
  function update() {
    if(signal.aborted) return
    const top=stage.scrollTop,height=stage.clientHeight
    const start=indexAt(top-160),end=indexAt(top+height+160)
    for(const [i,release] of active) {
      if(i<start || i>end) {release();active.delete(i)}
    }
    for(let i=start;i<=end;i++) if(!active.has(i)) void paint(i)
    if(top===selectedTop) return
    selectedTop=-1
    const index=top<=0 ? 0 : top+height>=stage.scrollHeight-1 ? pages.length-1 : indexAt(top+height/2)
    if(current!==index) {current=index;position(index+1,pages.length)}
  }
  function goTo(page:number) {
    current=page-1
    stage.scrollTop=pages[current].offsetTop-pages[0].offsetTop
    selectedTop=stage.scrollTop
    position(page,pages.length)
    update()
  }

  // Use native scrolling and momentum for one finger. Resize the page stack
  // around the same point on the same page while zooming or rotating.
  let width=stage.clientWidth,height=stage.clientHeight,zoom=1
  book.style.width=(width-16)+'px'
  function scale(factor:number,x=width/2,y=height/2,toX=x,toY=y) {
    const next=Math.max(1,Math.min(8,zoom*factor))
    const anchor=pages[indexAt(stage.scrollTop+y)]
    const offset=stage.scrollTop+y-anchor.offsetTop
    const left=stage.scrollLeft+x
    const ratio=(stage.clientWidth-16)*next/((width-16)*zoom)
    width=stage.clientWidth
    height=stage.clientHeight
    zoom=next
    book.style.width=(width-16)*zoom+'px'
    stage.scrollLeft=left*ratio-toX
    stage.scrollTop=anchor.offsetTop+offset*ratio-toY
    changed(zoom>1)
    update()
  }
  const reset=()=>scale(1/zoom)
  const resize=new ResizeObserver(()=>{
    if(width!==stage.clientWidth || height!==stage.clientHeight)
      scale(1,width/2,height/2,stage.clientWidth/2,stage.clientHeight/2)
    else update()
  })
  resize.observe(stage)
  resize.observe(book)
  stage.addEventListener('scroll',update,{signal})
  stage.addEventListener('keydown',e=>{
    if(e.ctrlKey || e.metaKey || e.altKey) return
    if(e.key==='+' || e.key==='=') scale(1.5)
    else if(e.key==='-') scale(1/1.5)
    else if(e.key==='0') reset()
    else return
    e.preventDefault()
  },{signal})
  stage.addEventListener('dblclick',e=>{
    const rect=stage.getBoundingClientRect()
    scale(zoom>1?1/zoom:2,e.clientX-rect.left,e.clientY-rect.top)
  },{signal})
  stage.addEventListener('wheel',e=>{
    if(!e.ctrlKey) return
    e.preventDefault()
    const rect=stage.getBoundingClientRect()
    scale(Math.exp(-e.deltaY/200),e.clientX-rect.left,e.clientY-rect.top)
  },{signal,passive:false})
  let drag:PointerEvent|undefined
  stage.addEventListener('pointerdown',e=>{
    if(zoom===1 || e.pointerType==='touch' || e.button!==0 || e.target===stage) return
    stage.setPointerCapture(e.pointerId)
    drag=e
  },{signal})
  stage.addEventListener('pointermove',e=>{
    if(drag?.pointerId!==e.pointerId) return
    stage.scrollBy(drag.clientX-e.clientX,drag.clientY-e.clientY)
    drag=e
  },{signal})
  stage.addEventListener('lostpointercapture',()=>{drag=undefined},{signal})
  let pinch:{x:number;y:number;distance:number}|undefined
  const touch=(e:TouchEvent)=>{
    if(e.touches.length!==2) {pinch=undefined;return}
    e.preventDefault()
    const [a,b]=e.touches
    const rect=stage.getBoundingClientRect()
    const x=(a.clientX+b.clientX)/2-rect.left,y=(a.clientY+b.clientY)/2-rect.top
    const distance=Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)
    if(pinch) scale(distance/Math.max(1,pinch.distance),pinch.x,pinch.y,x,y)
    pinch={x,y,distance}
  }
  for(const name of ['touchstart','touchmove','touchend','touchcancel'] as const)
    stage.addEventListener(name,touch,{signal,passive:false})
  signal.addEventListener('abort',()=>{
    resize.disconnect()
    for(const release of active.values()) release()
    active.clear()
  },{once:true})
  update()
  return {reset,scale,goTo}
}
