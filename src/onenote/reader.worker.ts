import init,{Notebook} from '../wasm/dementia_onenote'

// Hold only one decoded notebook. File snapshots remain available for
// attachment reads, even when two sections both use resource number zero.
let active:number|undefined
let book:Notebook|undefined
type Request={file:number;source:File;index?:number}
self.onmessage=async({data:{file,source,index}}:MessageEvent<Request>)=>{
  try {
    if(!book || active!==file) {
      book?.free()
      book=undefined
      await init()
      book=new Notebook(source.name,new Uint8Array(await source.arrayBuffer()))
      active=file
    }
    if(index===undefined) self.postMessage({value:JSON.parse(book.metadata())})
    else {
      const bytes=book.resource(index)
      self.postMessage({value:bytes.buffer},{transfer:[bytes.buffer]})
    }
  } catch(e) {self.postMessage({error:typeof e==='string'?e:'invalid-file'})}
}
