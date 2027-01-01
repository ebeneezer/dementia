import init,{Notebook} from '../wasm/dementia_onenote'

// Keep the parsed notebook here until the dialog closes. Only the metadata
// and explicitly requested originals cross the worker boundary.
let book:Notebook|undefined
self.onmessage=async({data}:MessageEvent<File|number>)=>{
  try {
    if(typeof data==='number') {
      const bytes=book!.resource(data)
      self.postMessage({value:bytes.buffer},{transfer:[bytes.buffer]})
    } else {
      await init()
      book=new Notebook(data.name,new Uint8Array(await data.arrayBuffer()))
      self.postMessage({value:JSON.parse(book.metadata())})
    }
  } catch(e) {self.postMessage({error:typeof e==='string'?e:'invalid-file'})}
}
