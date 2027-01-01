import {fileSource,type Book} from './source'

export async function portable(files:File[],signal:AbortSignal,progress:(name:string)=>void) {
  signal.throwIfAborted()
  const worker=new Worker(new URL('./reader.worker.ts',import.meta.url),{type:'module'})
  let pending:((reason:Error)=>void)|undefined
  const close=()=>{
    worker.terminate()
    pending?.(Error('cancelled'))
  }
  // The importer reads one original at a time, in page order.
  function read<T>(file:number,index?:number) {
    const source=files[file]
    if(source.size>256_000_000) throw Error(/\.onepkg$/i.test(source.name)?'large-package':'large-file')
    return new Promise<T>((resolve,reject)=>{
      pending=reject
      worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.value)
      worker.onerror=worker.onmessageerror=()=>reject(Error('invalid-file'))
      worker.postMessage({file,source,index})
    }).finally(()=>{pending=undefined})
  }
  signal.addEventListener('abort',close,{once:true})
  try {
    return await fileSource(files.map(f=>f.name),signal,progress,
      file=>read<Book>(file),(file,index)=>read<ArrayBuffer>(file,index),close)
  } catch(e) {close();throw e}
  finally {signal.removeEventListener('abort',close)}
}
