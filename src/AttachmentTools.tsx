import {useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react'
import {isTauri} from '@tauri-apps/api/core'
import {NodeSelection,TextSelection} from '@tiptap/pm/state'
import {closeHistory} from '@tiptap/pm/history'
import {Check,Download,Eye,Maximize2,Minimize2,Pencil,Play,RotateCw,Share,Share2,Trash2,X} from 'lucide-react'
import type {SelectedFile} from './Attachments'
import type {Store} from './storage'
import type {Attachment} from './model'
import {saveFile,shareFile} from './files'
import {blockSize,original,safeName} from './media'
import {android,iosApp} from './platform'
import {dialogType} from './preview'
import {t} from './language'

const browser=!isTauri() && !android

// Use the same defaults as the editor, including older per-file sizes.
function inlineSize(dom:HTMLElement) {
  if(!dom.classList.contains('preview')) return
  const size=dom.dataset.inlineSize ?? dom.closest<HTMLElement>('.workspace')?.dataset.previews
  return (size ? size==='small' : dom.classList.contains('small')) ? 'small' : 'large'
}

// The controls are a sibling of the editable paper. They scroll with the
// attachment, outside ProseMirror's document and any clipped table cell.
function anchorTools(bar:HTMLElement,object:HTMLElement,hint:HTMLElement|null) {
  const page=bar.parentElement!
  const table=object.closest('.tableWrapper')
  function place() {
    const rect=object.getBoundingClientRect(),area=page.getBoundingClientRect()
    const cell=table?.getBoundingClientRect()
    const left=rect.left-area.left,right=rect.right-area.left,top=rect.top-area.top
    const offscreen=!rect.width || rect.bottom<=area.top || rect.top>=area.bottom ||
      (cell && (rect.left>=cell.right || rect.right<=cell.left))
    bar.style.visibility=offscreen?'hidden':''
    if(hint) hint.style.visibility=bar.style.visibility
    if(offscreen) return
    const width=bar.offsetWidth,height=bar.offsetHeight
    const gap=8,space=page.clientWidth-width
    // Prefer the outside edge. Full-width photos keep the rail just inside.
    const x=right+gap<=space ? right+gap : left-gap>=width ? left-gap-width : right-gap-width
    const y=rect.height>height+2*gap
      ? Math.min(top+rect.height-height-gap,Math.max(gap,top+gap))
      : Math.max(4,Math.min(top+(rect.height-height)/2,page.clientHeight-height-4))
    const edge=Math.max(4,Math.min(x,space-4))
    bar.style.left=Math.round(edge+page.scrollLeft)+'px'
    bar.style.top=Math.round(y+page.scrollTop)+'px'
    // Messages must never participate in the toolbar's size or position.
    if(hint) {
      const before=edge>space/2
      hint.style.maxWidth=Math.max(0,Math.max(edge,space-edge)-2*gap)+'px'
      hint.style.left=before?'':Math.round(edge+page.scrollLeft+width+gap)+'px'
      hint.style.right=before?Math.round(page.clientWidth-edge-page.scrollLeft+gap)+'px':''
      hint.style.top=Math.round(page.scrollTop+Math.max(4,Math.min(y+width,page.clientHeight-hint.offsetHeight-4)))+'px'
    }
  }
  const observer=new ResizeObserver(place)
  for(const element of [object,bar,page,object.closest('.paper'),hint]) if(element) observer.observe(element)
  page.addEventListener('scroll',place,{passive:true,capture:true})
  place()
  return ()=>{
    observer.disconnect()
    page.removeEventListener('scroll',place,true)
  }
}

type Props={
  selected:SelectedFile
  store:Store
  readonly?:boolean
  preview:(selection:SelectedFile)=>void
}

export function AttachmentTools({selected,store,readonly=false,preview}:Props) {
  const {editor,file,dom}=selected
  const bar=useRef<HTMLDivElement>(null)
  const hint=useRef<HTMLSpanElement>(null)
  const field=useRef<HTMLInputElement>(null)
  const [mode,setMode]=useState<'tools'|'rename'|'remove'>('tools')
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState<'retry'|'unavailable'|'missing'|'share'|'save'>()
  const prepared=useRef<File>(undefined)
  const pending=useRef<Promise<File|undefined>>(undefined)
  const expiry=useRef<number>(undefined)
  const [size,setSize]=useState(()=>inlineSize(dom))
  const kind=dialogType(file)
  const canShare=useMemo(()=>{
    if(readonly) return false
    if(android || iosApp) return true
    if(typeof navigator.share!=='function' || typeof navigator.canShare!=='function') return false
    return browser || navigator.canShare({files:[new File([],file.name,{type:file.mime})]})
  },[readonly,file.name,file.mime])

  function position() {
    if(editor.isDestroyed || !dom.isConnected) return
    const selection=editor.state.selection
    if(selection instanceof NodeSelection && selection.node.attrs.file?.id===file.id &&
       editor.view.nodeDOM(selection.from)===dom) return selection.from
  }
  function deselect() {
    const pos=position()
    if(pos!==undefined) editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc,pos+1)))
  }
  function toggleSize() {
    if(!size || position()===undefined) return
    // This is a local view of the existing canvas, not an edit to the note.
    dom.dataset.inlineSize=size==='small'?'large':'small'
    dom.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'})
  }
  function change(next?:Attachment) {
    const pos=position()
    if(readonly || !editor.isEditable || pos===undefined) return
    const tr=closeHistory(editor.state.tr)
    if(next) {
      tr.setNodeMarkup(pos,undefined,{file:next})
      tr.setSelection(NodeSelection.create(tr.doc,pos))
    } else tr.delete(pos,pos+1)
    setMode('tools')
    editor.view.dispatch(tr)
  }
  function turn() {
    const next:Attachment={...file,rotation:((file.rotation??0)+90)%360}
    if(!next.rotation) delete next.rotation
    change(next)
  }
  function rename() {
    const name=field.current!.value.trim()
    if(!name) return
    if(name===file.name) setMode('tools')
    else change({...file,name:safeName(name)})
  }
  function discard() {
    window.clearTimeout(expiry.current)
    pending.current=undefined
    prepared.current=undefined
  }
  // Start only on a press of Share. When possible the click can now open
  // the browser's share sheet synchronously, with a fresh user gesture.
  function prepare() {
    if(!browser || busy || readonly || pending.current || prepared.current || position()===undefined) return
    const read=original(store,file,'webShare').catch(()=>undefined)
    pending.current=read
    void read.then(data=>{if(pending.current===read) prepared.current=data})
    expiry.current=window.setTimeout(discard,20000)
  }
  useLayoutEffect(()=>{
    setMessage(undefined)
    return discard
  },[dom,file,mode])
  useLayoutEffect(()=>{
    if(!message) return
    const timer=window.setTimeout(()=>{
      discard()
      setMessage(undefined)
    },message==='retry'?20000:6000)
    return ()=>window.clearTimeout(timer)
  },[message])

  async function send(share:boolean) {
    if(busy || position()===undefined || (readonly && share)) return
    const webShare=browser && share
    if(webShare) prepare()
    setBusy(true)
    setMessage(undefined)
    let data:File|undefined,retry=false
    try {
      data=webShare ? prepared.current ?? await pending.current : await original(store,file)
      if(position()===undefined) return
      if(!data) return setMessage('missing')
      if(webShare) {
        if(!navigator.canShare({files:[data]})) return setMessage('unavailable')
        if(navigator.userActivation?.isActive===false && message!=='retry') {
          retry=true
          return
        }
      }
      if(share) await shareFile(data)
      else await saveFile(data,file.name)
    } catch(error) {
      if(error instanceof DOMException && error.name==='AbortError') return
      if(webShare && data && message!=='retry' && error instanceof DOMException && error.name==='NotAllowedError')
        retry=true
      else setMessage(!data?'missing':webShare?'unavailable':share?'share':'save')
    } finally {
      discard()
      if(retry && position()!==undefined) {
        prepared.current=data
        setMessage('retry')
      }
      setBusy(false)
    }
  }

  useLayoutEffect(()=>{
    const update=()=>setSize(inlineSize(dom))
    update()
    const observer=new MutationObserver(update)
    observer.observe(dom,{attributes:true,attributeFilter:['class','data-inline-size']})
    return ()=>observer.disconnect()
  },[dom])
  useLayoutEffect(()=>anchorTools(bar.current!,dom,hint.current),[dom,mode,message])
  useLayoutEffect(()=>{
    const controls=bar.current!
    const input=field.current
    if(input) {
      input.focus({preventScroll:true})
      const dot=file.name.lastIndexOf('.')
      input.setSelectionRange(0,dot>0?dot:file.name.length)
    }
    function outside(event:PointerEvent) {
      const target=event.target as Element
      if(!controls.contains(target) && !dom.contains(target)) deselect()
    }
    function key(event:KeyboardEvent) {
      if(event.isComposing || event.defaultPrevented || editor.isDestroyed) return
      const target=event.target as Element
      if(event.key==='Escape') {
        event.preventDefault()
        event.stopPropagation()
        if(mode==='tools') deselect()
        else setMode('tools')
      } else if(target===editor.view.dom && event.key==='Tab' && !event.shiftKey) {
        event.preventDefault()
        controls.querySelector('button')?.focus()
      } else if(target===editor.view.dom && event.key==='Enter') {
        event.preventDefault()
        event.stopPropagation()
        preview(selected)
      } else if(controls.contains(target) && target!==input && ['ArrowDown','ArrowUp'].includes(event.key)) {
        event.preventDefault()
        const buttons=Array.from(controls.querySelectorAll<HTMLButtonElement>('button:enabled'))
        buttons[(buttons.indexOf(target as HTMLButtonElement)+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus()
      }
    }
    document.addEventListener('pointerdown',outside,true)
    document.addEventListener('keydown',key,true)
    return ()=>{
      document.removeEventListener('pointerdown',outside,true)
      document.removeEventListener('keydown',key,true)
    }
  },[selected,mode,preview])

  function action(label:string,icon:ReactNode,run:()=>void,style?:'danger'|'share') {
    return <button type="button" aria-label={label} title={label} disabled={busy}
      className={style==='danger'?'danger':undefined} onClick={run} onMouseDown={e=>e.preventDefault()}
      onPointerDown={style==='share' && browser && file.size<=blockSize ?
        e=>{if(e.isPrimary && e.button===0) prepare()} : undefined}>{icon}</button>
  }
  const cancel=action(t('Abbrechen'),<X/>,()=>setMode('tools'))
  return <><div ref={bar} className="attachmentTools" role="toolbar" aria-busy={busy}
    aria-label={mode==='remove'?t('Anhang entfernen?'):t('Anhang')} aria-orientation={mode==='rename'?'horizontal':'vertical'} data-mode={mode}>
    {mode==='rename' ? <>
      <input ref={field} aria-label={t('Anhang umbenennen')} defaultValue={file.name} autoCapitalize="off" spellCheck={false}
        onKeyDown={e=>{if(e.key==='Enter' && !e.nativeEvent.isComposing) {e.preventDefault();rename()}}}/>
      {action(t('Fertig'),<Check/>,rename)}{cancel}
    </> : mode==='remove' ? <>
      {cancel}{action(t('Entfernen'),<Check/>,()=>change(),'danger')}
    </> : <>
      {size && (size==='small' ? action(t('Vergrößern'),<Maximize2/>,toggleSize)
        : action(t('Verkleinern'),<Minimize2/>,toggleSize))}
      {action(t('Vorschau'),kind==='audio'||kind==='video'?<Play/>:<Eye/>,()=>preview(selected))}
      {canShare && action(t('Teilen'),android?<Share2/>:<Share/>,()=>void send(true),'share')}
      {action(t('Original sichern'),<Download/>,()=>void send(false))}
      {!readonly && size && dom.matches('.photo,.pdf') && action(t('Drehen'),<RotateCw/>,turn)}
      {!readonly && action(t('Anhang umbenennen'),<Pencil/>,()=>setMode('rename'))}
      {!readonly && action(t('Entfernen'),<Trash2/>,()=>setMode('remove'),'danger')}
    </>}
  </div>
  {message && <span ref={hint} className="attachmentHint" role={message==='retry'?'status':'alert'}>
    {message==='retry'?t('Erneut „Teilen“ wählen.'):
      message==='unavailable'?t('Teilen nicht möglich. „Original sichern“ verwenden.'):
      message==='missing'?t('Original noch nicht verfügbar oder beschädigt.'):
      message==='share'?t('Teilen fehlgeschlagen.'):t('Speichern fehlgeschlagen.')}
  </span>}</>
}
