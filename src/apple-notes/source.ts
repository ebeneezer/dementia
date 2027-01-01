import {invoke} from '@tauri-apps/api/core'
import type {Book,Source} from '../onenote/source'

export async function appleNotes(dialog:string,signal:AbortSignal):Promise<Source|undefined> {
  signal.throwIfAborted()
  // Going back and reopening uses the same dialog. A late close must only
  // release its own snapshot.
  const session=dialog+'/'+crypto.randomUUID()
  let closed=false
  const close=()=>{
    if(closed) return
    closed=true
    void invoke('apple_notes_close',{session}).catch(()=>{})
  }
  signal.addEventListener('abort',close,{once:true})
  try {
    const book=await invoke<Book|null>('apple_notes_open',{session})
    signal.throwIfAborted()
    if(!book) return
    return {...book,close,
      async pages(section,signal) {
        signal.throwIfAborted()
        return section.pages!
      },
      async content(page,signal) {
        signal.throwIfAborted()
        const html=await invoke<string>('apple_notes_content',{session,id:page.id})
        signal.throwIfAborted()
        return html
      },
      async resource(url,signal) {
        signal.throwIfAborted()
        if(!/^local:\d+$/.test(url)) throw Error('missing')
        const bytes=await invoke<ArrayBuffer>('apple_notes_resource',{session,index:Number(url.slice(6))})
        signal.throwIfAborted()
        return new Blob([bytes])
      }}
  } catch(e) {
    close()
    throw e
  } finally {signal.removeEventListener('abort',close)}
}
