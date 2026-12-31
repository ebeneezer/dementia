// The scale is relative to the fully fitted page. Preserve the viewed centre
// when the available area changes, including while rotating a phone.
export function previewZoom(stage:HTMLElement,canvas:HTMLCanvasElement,changed:(zoomed:boolean)=>void) {
  const pointers=new Map<number,PointerEvent>()
  let width=0,height=0,x=0,y=0,zoom=1
  const clamp=(offset:number,extent:number)=>{
    const limit=Math.max(0,extent/2)
    return Math.max(-limit,Math.min(offset,limit))
  }
  function draw() {
    x=clamp(x,width*zoom-stage.clientWidth)
    y=clamp(y,height*zoom-stage.clientHeight)
    canvas.style.transform='translate(-50%,-50%) translate('+x+'px,'+y+'px) scale('+zoom+')'
  }
  function fit() {
    const factor=Math.min(stage.clientWidth/canvas.width,stage.clientHeight/canvas.height)
    if(!factor) return
    const ratio=width ? canvas.width*factor/width : 1
    x*=ratio
    y*=ratio
    width=canvas.width*factor
    height=canvas.height*factor
    canvas.style.width=width+'px'
    canvas.style.height=height+'px'
    draw()
  }
  function transform(factor:number,fromX:number,fromY:number,toX=fromX,toY=fromY) {
    const next=Math.min(8,Math.max(1,zoom*factor))
    const ratio=next/zoom
    x=toX+(x-fromX)*ratio
    y=toY+(y-fromY)*ratio
    if((next>1)!==(zoom>1)) changed(next>1)
    zoom=next
    draw()
  }
  function reset() {transform(1/zoom,0,0)}
  function down(e:PointerEvent) {
    if(e.button!==0 || pointers.size>=2) return
    stage.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId,e)
  }
  function up(e:PointerEvent) {pointers.delete(e.pointerId)}
  function move(e:PointerEvent) {
    const prev=pointers.get(e.pointerId)
    if(!prev) return
    pointers.set(e.pointerId,e)
    const other=Array.from(pointers.values()).find(p=>p.pointerId!==e.pointerId)
    if(!other) {
      if(zoom>1) transform(1,0,0,e.clientX-prev.clientX,e.clientY-prev.clientY)
      return
    }
    const distance=(p:PointerEvent)=>Math.hypot(p.clientX-other.clientX,p.clientY-other.clientY)
    const rect=stage.getBoundingClientRect()
    const midX=(p:PointerEvent)=>(p.clientX+other.clientX-rect.width)/2-rect.left
    const midY=(p:PointerEvent)=>(p.clientY+other.clientY-rect.height)/2-rect.top
    transform(distance(e)/Math.max(1,distance(prev)),midX(prev),midY(prev),midX(e),midY(e))
  }
  function doubleClick(e:MouseEvent) {
    if(zoom>1) return reset()
    const rect=stage.getBoundingClientRect()
    transform(2,e.clientX-rect.left-rect.width/2,e.clientY-rect.top-rect.height/2)
  }
  function keys(e:KeyboardEvent) {
    if(e.ctrlKey || e.metaKey || e.altKey) return
    if(e.key==='+' || e.key==='=') transform(1.5,0,0)
    else if(e.key==='-') transform(1/1.5,0,0)
    else if(e.key==='0') reset()
    else return
    e.preventDefault()
  }
  const events=new AbortController()
  const options={signal:events.signal}
  stage.addEventListener('pointerdown',down,options)
  stage.addEventListener('pointermove',move,options)
  for(const name of ['pointerup','pointercancel','lostpointercapture'] as const) stage.addEventListener(name,up,options)
  stage.addEventListener('dblclick',doubleClick,options)
  stage.addEventListener('keydown',keys,options)
  const observer=new ResizeObserver(fit)
  observer.observe(stage)
  fit()
  return {reset,dispose(){observer.disconnect();events.abort()}}
}
