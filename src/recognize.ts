import {openDB} from 'idb'
import workerCode from './recognize.worker.js?raw'
import {t} from './language'

const models={
  deu:'19d219bbb6672c869d20a9636c6816a81eb9a71796cb93ebe0cb1530e2cdb22d',
  eng:'7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2',
  fra:'ced037562e8c80c13122dece28dd477d399af80911a28791a66a63ac1e3445ca',
  spa:'6f2e04d02774a18f01bed44b1111f2cd7f3ba7ac9dc4373cd3f898a40ea6b464',
}
async function valid(bytes:ArrayBuffer,hash:string) {
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  return Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')===hash
}

// Cache public language data separately from the encrypted library. Never
// cache the scan, intermediate images or text, or load executable code remotely.
async function languages(signal:AbortSignal,status:(msg:string)=>void) {
  const db=await openDB('dementia-ocr',1,{upgrade(db){db.createObjectStore('languages')}})
  const data:Record<string,ArrayBuffer>={}
  try {
    for(const [name,hash] of Object.entries(models)) {
      signal.throwIfAborted()
      let bytes=await db.get('languages',name)
      if(!(bytes instanceof ArrayBuffer) || !await valid(bytes,hash)) {
        status(t('Sprachdaten werden geladen …'))
        const url='https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/4.1.0/'+name+'.traineddata'
        const response=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'})
        if(!response.ok) throw Error('models')
        bytes=await response.arrayBuffer()
        if(!await valid(bytes,hash)) throw Error('models')
        await db.put('languages',bytes,name)
      }
      data[name]=bytes
    }
    return data
  } finally {db.close()}
}

export async function recognize(file:Blob,signal:AbortSignal,status:(msg:string)=>void) {
  const data=await languages(signal,status).catch(()=>{throw Error('models')})
  signal.throwIfAborted()
  status(t('Text wird erkannt …'))
  const {default:core}=await import('tesseract.js-core/tesseract-core-simd-lstm.wasm.js?raw')
  const image=await file.arrayBuffer()
  signal.throwIfAborted()
  const url=URL.createObjectURL(new Blob([core,'\n',workerCode],{type:'text/javascript'}))
  let worker:Worker|undefined
  let abort:()=>void
  try {
    return await new Promise<string>((resolve,reject)=>{
      abort=()=>reject(Error('ocr'))
      signal.addEventListener('abort',abort,{once:true})
      worker=new Worker(url)
      worker.onmessage=e=>typeof e.data==='string' ? resolve(e.data.trim()) : abort()
      worker.onerror=abort
      worker.postMessage({languages:data,image},[...Object.values(data),image])
    })
  } finally {
    worker?.terminate()
    URL.revokeObjectURL(url)
    signal.removeEventListener('abort',abort!)
  }
}
