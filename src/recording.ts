// Some Android MediaRecorders introduce a large offset in the second WebM
// cluster, immediately after a single Opus packet at zero. Keep the packets,
// their relative timing and all byte offsets intact, including the seek index.
const cluster=0x1f43b675, cues=0x1c53bb6b

type Field={id:number,start:number,end:number}

function uint(data:DataView,start:number,end:number) {
  let n=0
  for(let i=start;i<end;i++) n=n*256+data.getUint8(i)
  if(!Number.isSafeInteger(n)) throw Error('webm-integer')
  return n
}

// Read a finite EBML element. The view may contain only its header.
function field(data:DataView,at:number,limit:number):Field {
  const width=1+Math.clz32(data.getUint8(at))-24
  if(width>4) throw Error('webm-id')
  const id=uint(data,at,at+width)
  at+=width
  const first=data.getUint8(at)
  const size=1+Math.clz32(first)-24
  if(size>8) throw Error('webm-size')
  const start=at+size
  const length=(first & (255>>size))*256**(size-1)+uint(data,at+1,start)
  const end=start+length
  if(length===2**(7*size)-1 || end>limit) throw Error('webm-length')
  return {id,start,end}
}

function* children(data:DataView,parent:Field) {
  for(let at=parent.start;at<parent.end;) {
    const item=field(data,at,parent.end)
    if(item.id===0xbf) throw Error('webm-checksum')
    yield item
    at=item.end
  }
}

function child(data:DataView,parent:Field,id:number) {
  for(const item of children(data,parent)) if(item.id===id) return item
  throw Error('webm-missing')
}

function value(data:DataView,item:Field) {
  if(item.end-item.start>6 || item.start===item.end) throw Error('webm-timestamp')
  return uint(data,item.start,item.end)
}

function matches(data:DataView,item:Field,text:string) {
  return item.end-item.start===text.length && new TextDecoder().decode(
    new Uint8Array(data.buffer,item.start,text.length))===text
}

// An unlaced SimpleBlock contains one Opus packet. Its TOC byte specifies
// the frame duration and whether the next byte carries an explicit count.
function packetMs(data:DataView,block:Field) {
  const p=block.start
  if(block.id!==0xa3 || block.end-p<5 || data.getUint8(p)!==0x81 || (data.getUint8(p+3)&6))
    throw Error('webm-block')
  const toc=data.getUint8(p+4),config=toc>>3
  const ms=config>=16 ? 2.5*2**(config&3) : config>=12 ? 10*2**(config&1) : [10,20,40,60][config&3]
  const count=[1,2,2,block.end-p>=6 ? data.getUint8(p+5)&63 : 0][toc&3]
  if(!count || count*ms>120) throw Error('webm-opus')
  return count*ms
}

async function read(file:File,start:number,end:number) {
  return new DataView(await file.slice(start,end).arrayBuffer())
}

async function repair(file:File,signal?:AbortSignal) {
  const head=await read(file,0,4096)
  const ebml=field(head,0,file.size)
  const segment=field(head,ebml.end,file.size)
  if(ebml.id!==0x1a45dfa3 || segment.id!==0x18538067 || segment.end!==file.size) return file
  const first=child(head,segment,cluster)
  if(first.end+24>head.byteLength) return file
  const stamp=field(head,first.start,first.end)
  const packet=field(head,stamp.end,first.end)
  if(stamp.id!==0xe7 || value(head,stamp)!==0 || packet.end!==first.end ||
    head.getInt16(packet.start+1)!==0) return file
  const next=field(head,first.end,segment.end)
  if(next.id!==cluster) return file
  const second=field(head,next.start,next.end)
  if(second.id!==0xe7 || value(head,second)<30_000) return file

  // Only repair Chrome's single-track, millisecond-scale Opus recordings.
  const info=child(head,segment,0x1549a966)
  const tracks=child(head,segment,0x1654ae6b)
  const track=child(head,tracks,0xae)
  if(track.end!==tracks.end || value(head,child(head,track,0x83))!==2 ||
    !matches(head,child(head,track,0x86),'A_OPUS') ||
    !matches(head,child(head,info,0x4d80),'Chrome') || value(head,child(head,info,0x2ad7b1))!==1_000_000) return file
  const duration=child(head,info,0x4489)
  if(duration.end-duration.start!==4) return file
  const shift=value(head,second)-packetMs(head,packet)
  const declared=head.getFloat32(duration.start)
  if(!Number.isInteger(shift) || !Number.isFinite(declared) || declared<=shift) return file

  // Read only cluster headers, the final cluster and Cues. Blob slices reuse
  // the compressed payload even for long recordings.
  const parts:BlobPart[]=[file.slice(0,duration.start)]
  const time=new DataView(new ArrayBuffer(4))
  parts.push(time)
  let offset=duration.end
  function adjust(view:DataView,item:Field) {
    let n=value(view,item)-shift
    if(n<0) throw Error('webm-offset')
    for(let i=item.end-1;i>=item.start;i--) {view.setUint8(i,n%256);n=Math.floor(n/256)}
  }
  let at=first.end,last=0,base=0
  while(at<file.size) {
    signal?.throwIfAborted()
    const view=await read(file,at,at+32)
    const group=field(view,0,file.size-at)
    if(group.id===cues) break
    if(group.id!==cluster || parts.length>32_768) return file
    const timestamp=field(view,group.start,group.end)
    if(timestamp.id!==0xe7) return file
    adjust(view,timestamp)
    const start=value(view,timestamp)
    if(start<=base) return file
    base=start
    parts.push(file.slice(offset,at+timestamp.start),new Uint8Array(view.buffer,timestamp.start,timestamp.end-timestamp.start))
    offset=at+timestamp.end
    last=at
    at+=group.end
  }
  if(!last || at-last>2_097_152 || file.size-at>1_048_576) return file
  const tail=await read(file,last,at)
  let final:Field|undefined
  for(const item of children(tail,field(tail,0,tail.byteLength))) final=item
  if(!final) return file
  // Chrome can report the start of the final packet as the duration.
  const end=base+tail.getInt16(final.start+1)+packetMs(tail,final)
  if(end<=base || Math.abs(declared-shift-end)>125) return file
  time.setFloat32(0,end)
  parts.push(file.slice(offset,at))
  if(at<file.size) {
    const index=await read(file,at,file.size)
    const table=field(index,0,index.byteLength)
    if(table.end!==index.byteLength) return file
    for(const point of children(index,table)) {
      if(point.id!==0xbb) return file
      const position=child(index,point,0xb3)
      if(value(index,position)) adjust(index,position)
    }
    parts.push(index)
  }
  return new File(parts,file.name,{type:file.type,lastModified:file.lastModified})
}

export async function recordingTimeline(file:File,signal?:AbortSignal) {
  if(!/^audio\/webm(?:;|$)/i.test(file.type)) return file
  try {return await repair(file,signal)}
  catch {return file} // Unknown or incomplete layout. Preserve the original.
}
