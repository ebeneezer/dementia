import {Dialog} from './Dialog'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Paperclip,SquarePen} from 'lucide-react'
import {t} from './language'
import {android} from './platform'
import {unbase64} from './binary'

let selection:((files?:File[])=>void)|undefined
export function pickMedia() {
  return new Promise<File[]|undefined>(resolve=>{
    if(!android || selection) return resolve(undefined)
    selection=resolve
    android.postMessage(JSON.stringify({op:'pickMedia'}))
  })
}

export function AndroidShare({attach,current}:{attach:(files:File[],newNote:boolean)=>void;current:boolean}) {
  const [offer,setOffer]=useState(0)
  const [busy,setBusy]=useState(false)
  const [failed,setFailed]=useState(false)
  const ref=useRef<HTMLDialogElement>(null)
  const useNew=useRef(false)
  const action=useRef(attach)
  action.current=attach
  useEffect(()=>{
    if(!android) return
    const channel=android
    let chunks:BlobPart[]=[],files:File[]=[]
    let meta:{name:string;mime:string}
    channel.onmessage=event=>{
      const data=JSON.parse(event.data)
      if(data.export) window.dispatchEvent(new CustomEvent('export-state',{detail:data.export}))
      if(data.offer) {setOffer(data.offer);setFailed(false)}
      if(data.metadata) meta=JSON.parse(data.metadata)
      if(data.chunk) chunks.push(new Blob([unbase64(data.chunk)]))
      if(data.incoming==='file') {
        files.push(new File(chunks,meta.name,{type:meta.mime}))
        chunks=[]
      }
      if(data.chunk || data.incoming==='file') channel.postMessage(JSON.stringify({op:'more'}))
      if(data.incoming==='picked' || data.incoming==='pickError') {
        selection?.(data.incoming==='picked'?files:undefined)
        selection=undefined
        files=[]
        chunks=[]
      } else if(data.incoming==='done' || data.incoming==='error') {
        if(data.incoming==='done') {
          setOffer(0)
          action.current(files,useNew.current)
        } else setFailed(true)
        setBusy(false)
        files=[]
        chunks=[]
      }
    }
    channel.postMessage(JSON.stringify({op:'ready'}))
  },[])
  useLayoutEffect(()=>{if(offer)ref.current?.showModal()},[offer])
  function choose(newNote:boolean) {
    useNew.current=newNote
    setBusy(true)
    android?.postMessage(JSON.stringify({op:'accept'}))
  }
  function skip() {
    android?.postMessage(JSON.stringify({op:'skip'}))
    setOffer(0)
  }
  if(!offer) return null
  return <Dialog ref={ref} className="fileDialog" onCancel={e=>busy?e.preventDefault():skip()}>
    <h2>{t('Geteilte Dateien')} ({offer})</h2>
    {failed && <p role="alert">{t('Die geteilten Dateien konnten nicht gelesen werden.')}</p>}
    {busy && <p>{t('Bitte warten …')}</p>}
    <div className="viewerActions">
      {current && !failed && <button disabled={busy} onClick={()=>choose(false)}><Paperclip/>{t('In geöffnete Notiz')}</button>}
      {!failed && <button disabled={busy} onClick={()=>choose(true)}><SquarePen/>{t('Neue Notiz')}</button>}
      <button disabled={busy} onClick={skip}>{t('Abbrechen')}</button>
    </div>
  </Dialog>
}
