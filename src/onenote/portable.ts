import {fileSource,type Book} from './source'

export async function portable(file:File,signal:AbortSignal) {
  signal.throwIfAborted()
  if(!/\.one(pkg)?$/i.test(file.name)) throw Error('invalid-file')
  if(file.size>256_000_000) throw Error(/\.onepkg$/i.test(file.name)?'large-package':'large-file')
  const worker=new Worker(new URL('./reader.worker.ts',import.meta.url),{type:'module'})
  let pending:((reason:Error)=>void)|undefined
  const close=()=>{
    worker.terminate()
    pending?.(Error('cancelled'))
  }
  // The importer reads one original at a time, in page order.
  function read<T>(request:File|number) {
    return new Promise<T>((resolve,reject)=>{
      pending=reject
      worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.value)
      worker.onerror=worker.onmessageerror=()=>reject(Error('invalid-file'))
      worker.postMessage(request)
    }).finally(()=>{pending=undefined})
  }
  signal.addEventListener('abort',close,{once:true})
  try {
    const book=await read<Book>(file)
    return fileSource(book,index=>read<ArrayBuffer>(index),close)
  } catch(e) {close();throw e}
  finally {signal.removeEventListener('abort',close)}
}
