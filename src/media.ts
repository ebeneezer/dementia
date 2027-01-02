import {v4 as uuid,validate} from 'uuid'
import {base64} from './binary'
import {attachments,type Attachment,type Entry,type ProtectedFile} from './model'
import type {Gateway} from './rgw'
import type {Store} from './storage'

export const blockSize=1_048_576
type TransferFile=Attachment|ProtectedFile
export const parts=(file:TransferFile)=>Math.max(1,Math.ceil(file.size/blockSize))
export function partLength(file:TransferFile,index:number) {
  return Math.min(blockSize,file.size-index*blockSize)+28
}
export const safeName=(s:string)=>s.replace(/[\\/\u0000-\u001f\u007f]/g,'_').trim().slice(0,240).replace(/^\.{1,2}$/,'_') || 'Datei'
export function fileMap(entries:Iterable<Entry>) {
  const files=new Map<string,Attachment>()
  for(const entry of entries) for(const f of attachments(entry)) {
    const prior=files.get(f.id)
    if(!validate(f.id) || !/^[0-9a-f]{64}$/.test(f.key) || !Number.isSafeInteger(f.size) ||
      f.size<0 || f.size>2**40 || (prior && (prior.key!==f.key || prior.size!==f.size))) throw Error('invalid-attachment')
    files.set(f.id,f)
  }
  return files
}

// Opaque files can be backed up and transferred before unlocking. Only
// hashes of the encrypted blocks leave the inner password envelope.
const digests=new Map<string,string[]>()
async function digest(bytes:Uint8Array<ArrayBuffer>) {
  return base64(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)))
}
export function rememberFiles(files:ProtectedFile[]) {
  for(const file of files) digests.set(file.id,file.hashes)
}
export async function prepareFiles(store:Store,entry:Entry) {
  for(const file of attachments(entry)) {
    if(digests.has(file.id)) continue
    const hashes:string[]=[]
    for(let i=0;i<parts(file);i++) {
      const bytes=await store.readPart(file.id,i)
      if(!bytes) throw Error('missing-part')
      await decryptPart(file,i,bytes)
      hashes.push(await digest(bytes))
    }
    digests.set(file.id,hashes)
  }
}
export function protectedFiles(entry:Entry) {
  if(entry.kind!=='document') return []
  if(entry.protection) return entry.protection.files
  return [...fileMap([entry]).values()].map(({id,size})=>{
    const hashes=digests.get(id)
    if(!hashes) throw Error('missing-part')
    return {id,size,hashes}
  })
}
export function transferFiles(entries:Iterable<Entry>) {
  const snapshot=[...entries]
  const files=new Map<string,TransferFile>(fileMap(snapshot))
  for(const entry of snapshot) {
    if(entry.kind!=='document') continue
    for(const f of entry.protection?.files??[]) {
      const previous=files.get(f.id)
      if(!validate(f.id) || !Number.isSafeInteger(f.size) || f.size<0 || f.size>2**40 ||
          f.hashes.length!==parts(f) || (previous && previous.size!==f.size)) throw Error('invalid-attachment')
      if(!previous) files.set(f.id,f)
    }
  }
  return files
}
export async function verifyPart(f:TransferFile,i:number,bytes:Uint8Array<ArrayBuffer>) {
  if('key' in f) await decryptPart(f,i,bytes)
  else if(bytes.length!==partLength(f,i) || await digest(bytes)!==f.hashes[i]) throw Error('invalid-part')
}

function keyOf(file:Attachment) {
  return crypto.subtle.importKey('raw',Uint8Array.from(file.key.match(/../g)!,x=>parseInt(x,16)),
    'AES-GCM',false,['encrypt','decrypt'])
}
const aad=(f:Attachment,i:number)=>new TextEncoder().encode('dementia/media/1/'+f.id+'/'+f.size+'/'+i)
export async function decryptPart(f:Attachment,i:number,bytes:Uint8Array<ArrayBuffer>) {
  if(bytes.length!==partLength(f,i)) throw Error('invalid-part')
  const key=await keyOf(f)
  return crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.subarray(0,12),additionalData:aad(f,i)},key,bytes.subarray(12))
}

export class AttachmentReadError extends Error {}
export class AttachmentWriteError extends Error {}

// Only probe extensionless, untyped legacy cards when they enter the view.
// New attachments are identified during ingestion regardless of their name.
export function needsImageCheck(file:Attachment) {
  return (!file.mime || file.mime==='application/octet-stream') && !file.name.includes('.') && file.size>=12
}

// Inspect the first block before encryption. Never infer active content.
function imageMime(block:ArrayBuffer) {
  if(block.byteLength<12) return
  const header=String.fromCharCode(...new Uint8Array(block,0,12))
  if(header.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png'
  if(header.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if(header.startsWith('GIF87a') || header.startsWith('GIF89a')) return 'image/gif'
  if(header.startsWith('RIFF') && header.endsWith('WEBP')) return 'image/webp'
  if(header.startsWith('BM') && header.slice(6,10)==='\0\0\0\0') return 'image/bmp'
  if(header.startsWith('II\x2a\0') || header.startsWith('MM\0\x2a')) return 'image/tiff'
  if(header.slice(4,8)==='ftyp') {
    const brand=header.slice(8)
    if(brand==='avif' || brand==='avis') return 'image/avif'
    if(/^he(ic|ix|vc|vx|im|is|vm|vs)$/.test(brand)) return 'image/heic'
    if(brand==='mif1' || brand==='msf1') return 'image/heif'
  }
}

export function imageExtension(mime:string) {
  return /^image\/(png|jpe?g|gif|webp|bmp|tiff|avif|heic|heif)$/i.exec(mime)?.[1].toLowerCase()
}

// A provider may expose a selection before its bytes are readable. Only
// repeat the affected read, never the write or the editor transaction.
async function readBlock(source:File,offset:number,length:number) {
  for(let attempt=0;attempt<2;attempt++) {
    try {
      const data=await source.slice(offset,offset+length).arrayBuffer()
      if(data.byteLength===length) return data
    } catch(e) {
      if(!(e instanceof DOMException) || !['NotReadableError','NotFoundError','AbortError'].includes(e.name)) break
    }
    if(!attempt) await new Promise(resolve=>setTimeout(resolve,300))
  }
  throw new AttachmentReadError('unreadable')
}

// Only the encrypted note contains the file key, metadata and display preference.
// An insertion is committed to the editor only after the last durable chunk.
export async function ingest(store:Store,source:File):Promise<Attachment> {
  if(source.size>2**40) throw new AttachmentReadError('file-size')
  if(!source.size && /^(image|video)\//.test(source.type)) throw new AttachmentReadError('empty-media')
  const key=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('')
  const file={id:uuid(),key,name:safeName(source.name),size:source.size,small:false,
    mime:source.type.split(';')[0].replace(/[^\x21-\x7e]/g,'').slice(0,255) || 'application/octet-stream'}
  const secret=await keyOf(file)
  const hashes:string[]=[]
  for(let i=0;i<parts(file);i++) {
    const length=partLength(file,i)
    const raw=await readBlock(source,i*blockSize,length-28)
    if(i===0) file.mime=imageMime(raw) ?? file.mime
    const bytes=new Uint8Array(length)
    const iv=crypto.getRandomValues(bytes.subarray(0,12))
    bytes.set(new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(file,i)},secret,raw)),12)
    hashes.push(await digest(bytes))
    try {await store.writePart(file.id,i,bytes)}
    catch(e) {throw new AttachmentWriteError(e instanceof DOMException && e.name==='QuotaExceededError'?'quota':'write')}
  }
  digests.set(file.id,hashes)
  return file
}

export async function original(store:Store,f:Attachment,mode:'full'|'preview'|'webShare'='full') {
  const chunks:ArrayBuffer[]=[]
  let type=f.mime,name=f.name
  for(let i=0;i<parts(f);i++) {
    const bytes=await store.readPart(f.id,i)
    if(!bytes) throw Error('missing-part')
    const raw=await decryptPart(f,i,bytes)
    if(i===0 && (mode==='webShare' || needsImageCheck(f))) {
      // Older imports keep their original metadata. Stop here for non-image
      // thumbnails instead of reading a potentially large binary file.
      const detected=imageMime(raw)
      if(!detected && mode==='preview') throw Error('not-image')
      type=detected ?? type
      // Some imported photos have a generic MIME type or no suffix. Supply
      // the browser with matching metadata for this copy only.
      if(mode==='webShare' && detected && !/\.[^./]+$/.test(name)) {
        const ext=imageExtension(detected)
        if(ext) name=name.replace(/\.+$/,'')+'.'+ext
      }
    }
    chunks.push(raw)
  }
  return new File(chunks,name,{type})
}

type Progress = {next:number; active:number; failed:number[]; retryAt:number; downloaded:boolean}

// Transfers run outside the foreground text round. The note itself is the
// durable queue. On restart compare already uploaded parts, then resume.
export class MediaQueue {
  private verified=new Set<string>()
  private remote=new Set<string>()
  private pending=new Map<string,TransferFile>()
  private running=new Set<Promise<void>>()
  private uploaded=new Set<string>()
  private progress=new Map<string,Progress>()
  private stopped=false
  constructor(private store:Store,private gateway:Gateway,private changed:()=>void) {}
  get busy() {return !!this.pending.size}
  get failed() {return [...this.progress.values()].some(p=>p.retryAt>0)}
  ready=(f:TransferFile)=>this.verified.has(f.id) || this.remote.has(f.id)
  observe(entry:Entry) {
    for(const id of transferFiles([entry]).keys()) this.remote.add(id)
  }
  update(entries:Iterable<Entry>,uploaded:Set<string>) {
    if(this.stopped) return
    const needed=transferFiles(entries)
    for(const id of this.verified) needed.delete(id)
    this.pending=needed
    this.uploaded=uploaded
    for(const id of this.progress.keys()) if(!needed.has(id)) this.progress.delete(id)
    this.pump()
  }
  // Four slots across all files. A file can fill unused slots on its own.
  // Keep the failed indices separately: later blocks may already be durable.
  private pump() {
    while(!this.stopped && this.running.size<4) {
      const before=this.running.size
      for(const [id,file] of this.pending) {
        const p:Progress=this.progress.get(id) ?? {next:0,active:0,failed:[],retryAt:0,downloaded:false}
        if(p.retryAt>Date.now() || (!p.failed.length && p.next>=parts(file))) continue
        this.progress.set(id,p)
        const index=p.failed.pop() ?? p.next++
        p.active++
        const task=this.transfer(file,index).then(downloaded=>{
          if(downloaded) p.downloaded=true
        },()=>{
          p.failed.push(index)
          p.retryAt=Date.now()+2500
        }).finally(()=>{
          this.running.delete(task)
          p.active--
          if(this.progress.get(id)===p && !p.active && !p.failed.length && p.next===parts(file)) {
            this.verified.add(id)
            this.pending.delete(id)
            this.progress.delete(id)
            if(p.downloaded && !this.stopped) window.dispatchEvent(new CustomEvent('media-ready',{detail:id}))
          }
          this.pump()
          if(!this.stopped && !this.running.size) this.changed()
        })
        this.running.add(task)
        if(this.running.size===4) return
      }
      if(this.running.size===before) break
    }
  }
  private async transfer(file:TransferFile,i:number) {
    const id=file.id
    const local=await this.store.readPart(id,i)
    if(local) await verifyPart(file,i,local)
    const listed=this.uploaded.has(id+'/'+i)
    if(local && listed && this.remote.has(id)) return false
    if(local && !listed && await this.gateway.createPart(id,i,local)) return false
    const bytes=await this.gateway.getPart(id,i,partLength(file,i))
    await verifyPart(file,i,bytes)
    if(!local) {
      await this.store.writePart(id,i,bytes)
      return true
    }
    if(!local.every((b,j)=>bytes[j]===b)) throw Error('part-conflict')
    return false
  }
  async pause() {this.stopped=true;await Promise.all(this.running)}
  resume() {this.stopped=false}
}
