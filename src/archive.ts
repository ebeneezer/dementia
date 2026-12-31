import {validate} from 'uuid'
import {hierarchy,type Entry} from './model'
import {verifyPart,transferFiles,partLength,parts} from './media'
import type {Store} from './storage'

// DMNT0001 | salt (16) | IV (12) | manifest length (u32 BE) | sealed
// manifest | original authenticated chunks in order of first reference.
// Version 1 fixes the KDF parameters. No account credentials are exported.
const utf8=new TextEncoder()
const magic='DMNT0001'
const headerSize=40
const maxManifest=128*1024*1024
async function cipher(password:string,header:Uint8Array<ArrayBuffer>) {
  const subtle=crypto.subtle
  const secret=await subtle.importKey('raw',utf8.encode(password),'PBKDF2',false,['deriveKey'])
  const key=await subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:header.slice(8,24),iterations:600000},
    secret,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  return {key,algorithm:{name:'AES-GCM',iv:header.slice(24,36),additionalData:header}}
}

function check(entries:Entry[]) {
  if(!Array.isArray(entries) || !entries.length || new Set(entries.map(e=>e.id)).size!==entries.length ||
    entries.some(e=>!validate(e.id) || !Number.isSafeInteger(e.modified) || e.modified<0 ||
      !['document','directory'].includes(e.kind))) throw Error('invalid-archive')
  const tree=hierarchy(entries.filter(e=>e.kind==='directory'))
  if(!tree.live.length || entries.some(e=>e.kind==='document' && !tree.byId.has(e.folder))) throw Error('invalid-tree')
  return transferFiles(entries)
}

export async function archive(store:Store,snapshot:Entry[],password:string) {
  const entries=snapshot.filter(e=>e.kind!=='deleted').map(e=>({...e,revision:1}))
  const files=check(entries)
  const data=utf8.encode(JSON.stringify(entries))
  if(data.length+16>maxManifest) throw Error('archive-size')
  const header=crypto.getRandomValues(new Uint8Array(headerSize))
  header.set(utf8.encode(magic))
  new DataView(header.buffer).setUint32(36,data.length+16)
  const {key,algorithm}=await cipher(password,header)
  const manifest=await crypto.subtle.encrypt(algorithm,key,data)
  const output:BlobPart[]=[header,manifest]
  for(const file of files.values()) {
    for(let i=0;i<parts(file);i++) {
      const part=await store.readPart(file.id,i)
      if(!part) throw Error('missing-part')
      await verifyPart(file,i,part)
      output.push(new Blob([part]))
    }
  }
  return new Blob(output,{type:'application/octet-stream'})
}

export async function inspectArchive(source:File,password:string) {
  const header=new Uint8Array(await source.slice(0,headerSize).arrayBuffer())
  if(header.length!==headerSize || new TextDecoder().decode(header.slice(0,8))!==magic) throw Error('invalid-archive')
  const length=new DataView(header.buffer).getUint32(36)
  const begin=headerSize+length
  if(length>maxManifest || begin>source.size) throw Error('archive-size')
  const {key,algorithm}=await cipher(password,header)
  const clear=await crypto.subtle.decrypt(algorithm,key,await source.slice(headerSize,begin).arrayBuffer())
  const entries:Entry[]=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(clear))
  const files=check(entries)
  let expected=begin
  for(const file of files.values()) expected+=file.size+28*parts(file)
  if(expected!==source.size) throw Error('archive-size')
  async function visit(store?:Store) {
    let offset=begin
    for(const f of files.values()) for(let i=0;i<parts(f);i++) {
      const end=offset+partLength(f,i)
      const bytes=new Uint8Array(await source.slice(offset,end).arrayBuffer())
      await verifyPart(f,i,bytes)
      if(store) await store.writePart(f.id,i,bytes)
      offset=end
    }
  }
  await visit()
  return {
    notes:entries.filter(e=>e.kind==='document').length,
    folders:entries.filter(e=>e.kind==='directory').length,files:files.size,
    async install(store:Store,empty:string) {
      await visit(store)
      await store.restore(empty,entries)
    },
  }
}
