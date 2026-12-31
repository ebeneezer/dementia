export type Point={x:number;y:number}
export type Corners=[Point,Point,Point,Point]
export const fullPage=():Corners=>[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}]
export function convex(points:Corners) {
  return points.every((p,i)=>{
    const a=points[(i+1)%4], b=points[(i+2)%4]
    return (a.x-p.x)*(b.y-p.y)-(a.y-p.y)*(b.x-p.x)>.005
  })
}

function canvas(width:number,height:number) {
  const c=document.createElement('canvas')
  c.width=Math.max(1,Math.round(width))
  c.height=Math.max(1,Math.round(height))
  return c
}

export function pixels(source:HTMLImageElement|HTMLVideoElement|HTMLCanvasElement,rotate=false) {
  if(source instanceof HTMLCanvasElement && !rotate) return source
  const w=source instanceof HTMLImageElement ? source.naturalWidth : source instanceof HTMLVideoElement ? source.videoWidth : source.width
  const h=source instanceof HTMLImageElement ? source.naturalHeight : source instanceof HTMLVideoElement ? source.videoHeight : source.height
  if(!w || !h) throw Error('image')
  const scale=Math.min(1,2200/Math.max(w,h))
  const c=rotate ? canvas(h*scale,w*scale) : canvas(w*scale,h*scale)
  const ctx=c.getContext('2d')!
  ctx.fillStyle='white'
  ctx.fillRect(0,0,c.width,c.height)
  if(rotate) {ctx.translate(c.width,0);ctx.rotate(Math.PI/2)}
  ctx.drawImage(source,0,0,w*scale,h*scale)
  return c
}
export function jpeg(c:HTMLCanvasElement) {
  return new Promise<Blob>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('image')),15000)
    c.toBlob(blob=>{
      clearTimeout(timer)
      if(blob?.size) resolve(blob)
      else reject(Error('image'))
    },'image/jpeg',.92)
  })
}

// Find the largest connected light surface on a small luminance image.
// Use the entire photo if it does not look like paper against a darker desk.
export function detectPage(image:HTMLCanvasElement):Corners {
  const factor=300/Math.max(image.width,image.height)
  const c=canvas(image.width*factor,image.height*factor)
  const {width:w,height:h}=c
  const ctx=c.getContext('2d')!
  ctx.drawImage(image,0,0,w,h)
  const rgba=ctx.getImageData(0,0,w,h).data
  const level=new Uint8Array(w*h)
  const histogram=new Uint32Array(256)
  for(let i=0;i<level.length;i++) {
    level[i]=(rgba[4*i]+2*rgba[4*i+1]+rgba[4*i+2])/4
    histogram[level[i]]++
  }
  function percentile(f:number) {
    let count=0
    return histogram.findIndex(n=>(count+=n)>=level.length*f)
  }
  const dark=percentile(.07),light=percentile(.92)
  if(light-dark<42 || light<100) return fullPage()
  const threshold=(dark+light)/2
  const queue=new Int32Array(level.length)
  let largest=level.length*.14, result=fullPage()
  for(let start=0;start<level.length;start++) {
    if(level[start]<threshold) continue
    let size=0
    function add(i:number) {
      if(level[i]>=threshold) {level[i]=0;queue[size++]=i}
    }
    add(start)
    const points=fullPage()
    const best=[Infinity,Infinity,Infinity,Infinity]
    for(let i=0;i<size;i++) {
      const index=queue[i], x=index%w, y=Math.floor(index/w)
      if(x) add(index-1)
      if(x+1<w) add(index+1)
      add(index-w)
      add(index+w)
      const u=(x+.5)/w,v=(y+.5)/h
      const distances=[u+v,v-u,-u-v,u-v]
      for(let j=0;j<4;j++) if(distances[j]<best[j]) {
        best[j]=distances[j]
        points[j]={x:u,y:v}
      }
    }
    if(size>largest && size<level.length*.95 && convex(points)) {
      result=points
      largest=size
    }
  }
  return result
}

// Inverse projective mapping from the unit square to the four page corners.
// Bilinear sampling preserves fine strokes without any external image service.
export function straighten(image:HTMLCanvasElement,points:Corners) {
  if(!convex(points)) throw Error('corners')
  const w=image.width,h=image.height
  const [a,b,c,d]=points.map(({x,y})=>({x:x*(w-1),y:y*(h-1)}))
  const distance=(p:Point,q:Point)=>Math.hypot(p.x-q.x,p.y-q.y)
  const page=canvas(Math.max(distance(a,b),distance(c,d)),Math.max(distance(a,d),distance(b,c)))
  if(page.width<16 || page.height<16) throw Error('size')
  const src=image.getContext('2d')!.getImageData(0,0,w,h).data
  const ctx=page.getContext('2d')!
  const dest=ctx.createImageData(page.width,page.height)
  const dx=b.x-c.x,dy=b.y-c.y,ex=d.x-c.x,ey=d.y-c.y
  const sx=a.x-b.x+c.x-d.x,sy=a.y-b.y+c.y-d.y
  const det=dx*ey-dy*ex
  const g=(sx*ey-sy*ex)/det,k=(dx*sy-dy*sx)/det
  const ax=b.x*(1+g)-a.x,ay=b.y*(1+g)-a.y
  const bx=d.x*(1+k)-a.x,by=d.y*(1+k)-a.y
  let offset=0
  for(let y=0;y<page.height;y++) {
    const v=y/(page.height-1)
    for(let x=0;x<page.width;x++) {
      const u=x/(page.width-1),z=1+u*g+v*k
      const px=Math.max(0,Math.min(w-1,(a.x+u*ax+v*bx)/z))
      const py=Math.max(0,Math.min(h-1,(a.y+u*ay+v*by)/z))
      const i=Math.min(w-2,Math.floor(px)),j=Math.min(h-2,Math.floor(py))
      const fx=px-i,fy=py-j
      for(let channel=0;channel<3;channel++) {
        const top=(j*w+i)*4+channel,bottom=top+w*4
        dest.data[offset++]=(1-fy)*((1-fx)*src[top]+fx*src[top+4])+fy*((1-fx)*src[bottom]+fx*src[bottom+4])
      }
      dest.data[offset++]=255
    }
  }
  ctx.putImageData(dest,0,0)
  return page
}

export async function scanPdf(pages:string[]) {
  const {default:make}=await import('pdfmake/build/pdfmake')
  const doc=make.createPdf({
    pageSize:'A4',pageMargins:20,
    content:pages.map((image,index)=>({image,fit:[555,801],alignment:'center',pageBreak:index?'before':undefined})),
  })
  return new Promise<File>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('pdf')),30000)
    doc.getBlob(blob=>{clearTimeout(timer);resolve(new File([blob],'Scan.pdf',{type:'application/pdf'}))})
  })
}
