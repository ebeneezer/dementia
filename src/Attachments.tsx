import {t,locale} from './language'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Node,type Editor} from '@tiptap/core'
import {Plugin,PluginKey,NodeSelection,TextSelection} from '@tiptap/pm/state'
import {Decoration,DecorationSet} from '@tiptap/pm/view'
import {closeHistory} from '@tiptap/pm/history'
import {Camera,Video,ScanLine,ScanText,Paperclip,ImagePlus,FilePlus2,Mic,Square,ChevronLeft,ChevronRight,Download,Share,Share2,Trash2,Pencil,X,Check,FileText,Scan} from 'lucide-react'
import type {Store} from './storage'
import type {Attachment} from './model'
import {AttachmentReadError,AttachmentWriteError,ingest,original,safeName} from './media'
import {drawPreview,previewType} from './preview'
import {saveFile,shareFile} from './files'
import {android,macApp,windowsApp} from './platform'
import {pickMedia} from './AndroidShare'
import type {CaptureMode} from './Capture'
import {previewZoom} from './previewZoom'

const pending=new PluginKey<DecorationSet>('inserting')
export type SelectedFile={editor:Editor;file:Attachment;position:()=>number|undefined}
export interface FileActions {
  store:Store
  open:(value:SelectedFile)=>void
  error:(text:string)=>void
  busy:(delta:number)=>void
}
const sizeOf=(file:Attachment)=>new Intl.NumberFormat(locale,{maximumFractionDigits:1})
  .format(file.size<1000 ? file.size : file.size<1e6 ? file.size/1000 : file.size/1e6)+
  (file.size<1000?' B':file.size<1e6?' kB':' MB')

export async function insertFiles(editor:Editor,actions:FileActions,files:File[],pos?:number) {
  if(!files.length || editor.isDestroyed || !editor.isEditable) return
  const {state,view}=editor
  const start=pos ?? state.selection.from
  const token=crypto.randomUUID()
  const spinner=document.createElement('span')
  spinner.className='fileWait'
  spinner.textContent=files[0].name
  const decoration=Decoration.widget(start,spinner,{side:-1,token})
  view.dispatch(state.tr.setMeta(pending,{decoration}))
  actions.error('')
  actions.busy(1)
  try {
    const nodes=[]
    for(const source of files) {
      const file=await ingest(actions.store,source)
      nodes.push(state.schema.nodes.attachment.create({file}))
    }
    const current=editor.state
    const anchor=pending.getState(current)?.find(undefined,undefined,s=>s.token===token)[0]
    if(editor.isDestroyed || !anchor || !current.doc.resolve(anchor.from).parent.inlineContent) throw Error('moved')
    const at=anchor.from
    const tr=closeHistory(current.tr).insert(at,nodes)
    if(current.selection.from===at || pos!==undefined) tr.setSelection(TextSelection.create(tr.doc,at+nodes.length))
    view.dispatch(tr.setMeta(pending,{token}).scrollIntoView())
    view.focus()
  } catch(e) {
    actions.error(e instanceof Error && e.message==='moved' ? t('Einfügestelle nicht mehr vorhanden. Bitte erneut anhängen.') :
      e instanceof AttachmentReadError ? t('Datei konnte nicht gelesen werden. Bitte lokal verfügbar machen und erneut auswählen.') :
      e instanceof AttachmentWriteError ? e.message==='quota' ? t('Nicht genügend Speicherplatz für diesen Anhang.') :
        t('Der Anhang konnte nicht im lokalen Speicher abgelegt werden.') :
      t('Anhang konnte nicht eingefügt werden. Bitte erneut versuchen.'))
    if(!editor.isDestroyed) view.dispatch(editor.state.tr.setMeta(pending,{token}))
  } finally {actions.busy(-1)}
}

const hasMouse=()=>matchMedia('(any-pointer: fine)').matches || !navigator.maxTouchPoints

// Capture file drags before ProseMirror paints a drop cursor or moves the
// selection. Text and internal drags still belong to the editor.
export function watchFileDrops(page:HTMLElement,editor:Editor|null,actions:FileActions) {
  const clear=()=>page.classList.remove('fileDrop')
  const canDrop=()=>!page.closest('[inert]') && hasMouse()
  // Switching to Finder or Explorer can blur the editor before the browser
  // delivers the last selectionchange. Preserve that last visible caret.
  const rememberCaret=()=>{
    if(!editor || editor.isDestroyed || !editor.isEditable || !canDrop()) return
    const {view,state}=editor
    const selection=document.getSelection()
    if(view.composing || !state.selection.empty || !selection?.isCollapsed ||
      !selection.anchorNode || !view.dom.contains(selection.anchorNode)) return
    const pos=view.posAtDOM(selection.anchorNode,selection.anchorOffset)
    if(pos!==state.selection.from && state.doc.resolve(pos).parent.inlineContent)
      view.dispatch(state.tr.setSelection(TextSelection.create(state.doc,pos)))
  }
  const handle=(event:DragEvent)=>{
    const data=event.dataTransfer
    if(!data || !(data.types.includes('Files') || data.files.length)) return
    event.preventDefault()
    event.stopPropagation()
    const allowed=editor?.isEditable && !editor.isDestroyed && canDrop()
    if(event.type==='drop') {
      clear()
      if(allowed) void insertFiles(editor,actions,Array.from(data.files))
    } else {
      data.dropEffect=allowed?'copy':'none'
      page.classList.toggle('fileDrop',!!allowed)
    }
  }
  const leave=(event:DragEvent)=>{
    if(!(event.relatedTarget instanceof Element && page.contains(event.relatedTarget))) clear()
  }
  const listeners=new AbortController()
  const options={capture:true,signal:listeners.signal}
  editor?.view.dom.addEventListener('blur',rememberCaret,options)
  page.addEventListener('dragenter',handle,options)
  page.addEventListener('dragover',handle,options)
  page.addEventListener('drop',handle,options)
  page.addEventListener('dragleave',leave,options)
  window.addEventListener('dragend',clear,options)
  window.addEventListener('blur',clear,{signal:listeners.signal})
  return ()=>{listeners.abort();clear()}
}

export function fileNode(actions:FileActions) {
  return Node.create({
    name:'attachment',inline:true,group:'inline',atom:true,selectable:true,
    addAttributes:()=>({file:{rendered:false}}),
    // The clipboard must never receive the confidential file descriptor.
    renderHTML:({node})=>['span',{},node.attrs.file.name],
    renderText:({node})=>node.attrs.file.name,
    addNodeView() {
      return ({node,editor,getPos})=>{
        const file:Attachment=node.attrs.file
        const dom=document.createElement('span')
        dom.className='attachment'+(file.small?' small':'')
        dom.contentEditable='false'
        dom.setAttribute('role','button')
        dom.setAttribute('aria-label',file.name)
        dom.title=file.name
        const caption=document.createElement('span')
        const type=previewType(file)
        const badge=document.createElement('b')
        badge.textContent=(file.name.includes('.')?file.name.split('.').at(-1)!:'FILE').toUpperCase().slice(0,5)
        const name=document.createElement('strong')
        name.textContent=file.name
        const size=document.createElement('small')
        size.textContent=sizeOf(file)
        caption.append(name,size)
        dom.append(badge,caption)
        let active=true
        async function render() {
          if(!type || !active) return
          dom.classList.add('loading')
          try {
            const {canvas,pages}=await drawPreview(actions.store,file,1080)
            if(!active) return
            dom.classList.add('preview',type)
            dom.style.setProperty('--file-ratio',String(canvas.width/canvas.height))
            dom.replaceChildren(canvas)
            if(type==='pdf') {
              size.textContent=pages+' '+(pages===1?t('Seite'):t('Seiten'))+' · '+sizeOf(file)
              dom.append(caption)
            }
          } catch { /* Keep a file card for invalid or not yet available previews. */ }
          finally {dom.classList.remove('loading')}
        }
        const ready=(e:Event)=>{if((e as CustomEvent).detail===file.id) void render()}
        window.addEventListener('media-ready',ready)
        void render()
        const open=(event:Event)=>{
          event.preventDefault()
          const pos=getPos()
          if(pos===undefined || !editor.isEditable) return
          editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc,pos)))
          actions.open({editor,file,position:getPos})
        }
        // WebKit can scroll back to the old selection on mousedown. Let the
        // completed click select the attachment and open it in one step.
        dom.onmousedown=event=>{
          if(event.button===0 && !event.shiftKey && hasMouse()) event.preventDefault()
        }
        dom.oncontextmenu=open
        dom.onclick=open
        return {dom,ignoreMutation:()=>true,destroy(){active=false;window.removeEventListener('media-ready',ready)}}
      }
    },
    addProseMirrorPlugins() {
      const editor=this.editor
      return [new Plugin<DecorationSet>({
        key:pending,
        state:{
          init:()=>DecorationSet.empty,
          apply(tr,set) {
            const event=tr.getMeta(pending)
            set=set.map(tr.mapping,tr.doc)
            if(event?.decoration) return set.add(tr.doc,[event.decoration])
            if(event?.token) return set.remove(set.find(undefined,undefined,s=>s.token===event.token))
            return set
          },
        },
        props:{
          decorations:state=>pending.getState(state),
          handleScrollToSelection(view) {
            if(!macApp || view.composing) return false
            const {selection}=view.state
            const {$from}=selection
            if(!(selection instanceof TextSelection) || !selection.empty || $from.parent.content.size ||
              !$from.depth || !$from.index(-1) ||
              $from.node(-1).child($from.index(-1)-1).lastChild?.type.name!=='attachment') return false
            // WKWebView can paint the previous inline object's caret in the
            // empty line. Refresh only the native range after layout, keeping
            // the editor selection, document and undo history intact.
            queueMicrotask(()=>{
              if(view.isDestroyed || view.composing || !view.hasFocus() || !view.state.selection.eq(selection)) return
              const native=view.dom.ownerDocument.getSelection()
              if(!native?.isCollapsed || !native.rangeCount || !view.dom.contains(native.anchorNode)) return
              const page=view.dom.closest('.page')
              if(page) {
                const gap=page.getBoundingClientRect().bottom-view.coordsAtPos(selection.head).bottom
                if(gap<24) page.scrollTop+=24-gap
              }
              const range=native.getRangeAt(0).cloneRange()
              native.removeAllRanges()
              native.addRange(range)
            })
            return false
          },
          handlePaste(view,event) {
            const files=Array.from(event.clipboardData?.files ?? [])
            if(!files.length || !view.editable) return false
            void insertFiles(editor,actions,files)
            return true
          },
        },
      })]
    },
  })
}

export function Attach({editor,actions,disabled,capture}:{capture:(mode:CaptureMode)=>void;editor:()=>Editor|null;actions:FileActions;disabled:boolean}) {
  const [menu,setMenu]=useState(false)
  const input=useRef<HTMLInputElement>(null)
  const [recorder,setRecorder]=useState<MediaRecorder>()
  const target=useRef<Editor|null>(null)
  const recording=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{if(recorder) recording.current?.showModal()},[recorder])
  useEffect(()=>()=>{
    if(recorder) {
      recorder.onstop=null
      recorder.stream.getTracks().forEach(t=>t.stop())
    }
  },[recorder])
  useEffect(()=>{
    if(!menu) return
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')setMenu(false)}
    window.addEventListener('keydown',escape)
    return ()=>window.removeEventListener('keydown',escape)
  },[menu])
  function refocus(ed:Editor|null) {
    if(windowsApp && ed) requestAnimationFrame(()=>{
      if(ed===editor() && !ed.isDestroyed) ed.view.focus()
    })
  }
  useEffect(()=>{
    const picker=input.current
    if(!windowsApp || !picker) return
    const cancel=()=>refocus(target.current)
    picker.addEventListener('cancel',cancel)
    return ()=>picker.removeEventListener('cancel',cancel)
  },[editor])
  function cancelRecording() {
    setRecorder(undefined)
    refocus(editor())
  }
  async function choose(accept:string) {
    setMenu(false)
    target.current=editor()
    const ed=target.current
    if(android && accept && ed) {
      const pos=ed.state.selection.from
      actions.busy(1)
      try {
        const files=await pickMedia()
        if(!files) actions.error(t('Datei konnte nicht gelesen werden. Bitte lokal verfügbar machen und erneut auswählen.'))
        else if(files.length) await insertFiles(ed,actions,files,pos)
      } finally {actions.busy(-1)}
      return
    }
    input.current!.accept=accept
    input.current!.click()
  }
  function start(mode:CaptureMode) {
    setMenu(false)
    capture(mode)
  }
  async function record() {
    setMenu(false)
    const ed=editor()
    if(!ed) return
    let stream:MediaStream|undefined
    try {
      stream=await navigator.mediaDevices.getUserMedia({audio:true})
      if(ed.isDestroyed) {stream.getTracks().forEach(t=>t.stop());return}
      const mic=new MediaRecorder(stream)
      const chunks:Blob[]=[]
      mic.ondataavailable=event=>chunks.push(event.data)
      mic.onstop=()=>{
        mic.stream.getTracks().forEach(t=>t.stop())
        setRecorder(undefined)
        if(!ed.isDestroyed && chunks.some(chunk=>chunk.size)) void insertFiles(ed,actions,[new File(chunks,
          'Audio.'+(mic.mimeType.includes('mp4')?'m4a':'webm'),{type:mic.mimeType})])
        else actions.error(t('Aufnahme nicht möglich. Bitte Mikrofonzugriff prüfen.'))
      }
      mic.start()
      setRecorder(mic)
    } catch {stream?.getTracks().forEach(t=>t.stop());refocus(ed);actions.error(t('Aufnahme nicht möglich. Bitte Mikrofonzugriff prüfen.'))}
  }
  return <div className="attachTool">
    <input ref={input} hidden type="file" multiple onChange={async event=>{
      const picker=event.currentTarget
      const files=Array.from(picker.files ?? [])
      // Retain the selection while the WebView reads the provider's data.
      // A newer selection may already be in progress when this one finishes.
      try {
        if(target.current) await insertFiles(target.current,actions,files)
      } finally {
        if(picker.files?.[0]===files[0]) picker.value=''
      }
    }}/>
    {recorder ? <dialog ref={recording} className="fileDialog" aria-label={t('Audio aufnehmen')}
      onCancel={cancelRecording}>
      <h2><Mic/> {t('Audio aufnehmen')}</h2>
      <div className="viewerActions">
        <button onClick={()=>{if(recorder.state!=='inactive') recorder.stop()}}><Square/>{t('Aufnahme beenden')}</button>
        <button onClick={cancelRecording}><X/>{t('Abbrechen')}</button>
      </div>
    </dialog> :
      <button className="action" disabled={disabled} aria-label={t('Anhängen')} title={t('Anhängen')} aria-expanded={menu}
        onMouseDown={e=>e.preventDefault()} onClick={()=>setMenu(!menu)}><Paperclip/></button>}
    {menu && <><div className="scrim" onClick={()=>setMenu(false)}/>
      <div className="menu" role="menu" onMouseDown={e=>e.preventDefault()}>
        <button role="menuitem" onClick={()=>choose('image/*,video/*')}><ImagePlus/>{t('Foto oder Video auswählen')}</button>
        <button role="menuitem" onClick={()=>start('photo')}><Camera/>{t('Foto aufnehmen')}</button>
        {typeof MediaRecorder!=='undefined' && <button role="menuitem" onClick={()=>start('video')}><Video/>{t('Video aufnehmen')}</button>}
        <button role="menuitem" onClick={()=>start('document')}><ScanLine/>{t('Dokument scannen')}</button>
        <button role="menuitem" onClick={()=>start('text')}><ScanText/>{t('Text scannen')}</button>
        <hr/>
        {typeof MediaRecorder!=='undefined' && <button role="menuitem" onClick={()=>void record()}><Mic/>{t('Audio aufnehmen')}</button>}
        <button role="menuitem" onClick={()=>choose('')}><FilePlus2/>{t('Datei anhängen')}</button>
      </div></>}
  </div>
}

export function Thumbnail({file,store}:{file:Attachment;store:Store}) {
  const ref=useRef<HTMLSpanElement>(null)
  useEffect(()=>{
    if(!previewType(file)) return
    let active=true
    const draw=()=>void drawPreview(store,file,118).then(({canvas})=>{
      if(active) ref.current?.replaceChildren(canvas)
    }).catch(()=>{})
    const ready=(e:Event)=>{if((e as CustomEvent).detail===file.id) draw()}
    const observer=new IntersectionObserver(events=>{if(events.some(e=>e.isIntersecting)){observer.disconnect();draw()}})
    observer.observe(ref.current!)
    window.addEventListener('media-ready',ready)
    return ()=>{active=false;observer.disconnect();window.removeEventListener('media-ready',ready)}
  },[store,file.id,file.mime,file.name])
  return <span className={previewType(file)==='video'?'thumbnail video':'thumbnail'} ref={ref} aria-hidden="true"><Paperclip/></span>
}

export function FileDialog({selected,store,close}:{selected:SelectedFile;store:Store;close:()=>void}) {
  const {editor,file,position}=selected
  const ref=useRef<HTMLDialogElement>(null)
  const display=useRef<HTMLDivElement>(null)
  const [name,setName]=useState(file.name)
  const [problem,setProblem]=useState('')
  const [page,setPage]=useState(1)
  const [pages,setPages]=useState(1)
  const [data,setData]=useState<File>()
  const [mode,setMode]=useState<'view'|'rename'|'share'|'remove'>('view')
  const [busy,setBusy]=useState(false)
  const [zoomed,setZoomed]=useState(false)
  const zoom=useRef<ReturnType<typeof previewZoom>>(undefined)
  const rename=useRef<HTMLInputElement>(null)
  const kind=previewType(file)
  const zoomable=kind==='photo'||kind==='pdf'
  const canShare=!!android || !!(data && navigator.canShare?.({files:[data]}))
  const extension=file.name.lastIndexOf('.')
  const split=extension>0 && file.name.length-extension<=12 ? extension : file.name.length
  useLayoutEffect(()=>{
    editor.view.dom.blur()
    ref.current!.showModal()
    if(history.state?.pane==='editor' && !history.state.attachment) {
      history.pushState({...history.state,attachment:true},'')
    }
  },[])
  useLayoutEffect(()=>{
    if(mode==='rename') {
      rename.current?.focus()
      rename.current?.setSelectionRange(0,split)
    }
  },[mode,split])
  useEffect(()=>{
    let active=true
    const load=()=>void original(store,file).then(blob=>{
      if(active) {setProblem('');setData(blob)}
    }).catch(()=>{if(active)setProblem(t('Original noch nicht verfügbar oder beschädigt.'))})
    const ready=(e:Event)=>{if((e as CustomEvent).detail===file.id) load()}
    window.addEventListener('media-ready',ready)
    load()
    return ()=>{active=false;window.removeEventListener('media-ready',ready)}
  },[store,file])
  useEffect(()=>{
    if(!data) return
    const stage=display.current!
    let active=true,url=''
    setProblem('')
    setZoomed(false)
    if(zoomable) void drawPreview(store,file,2048,page,data).then(result=>{
      if(!active) return
      stage.replaceChildren(result.canvas)
      setPages(result.pages)
      zoom.current=previewZoom(stage,result.canvas,setZoomed)
    }).catch(()=>{if(active)setProblem(t('Keine Vorschau verfügbar.'))})
    else if(kind==='video' || /^(audio|video)\//.test(data.type)) {
      const media=document.createElement(data.type.startsWith('audio')?'audio':'video')
      media.controls=true
      if(media instanceof HTMLVideoElement) media.playsInline=true
      media.src=url=URL.createObjectURL(data)
      stage.replaceChildren(media)
    }
    return ()=>{
      active=false
      zoom.current?.dispose()
      zoom.current=undefined
      stage.replaceChildren()
      if(url) URL.revokeObjectURL(url)
    }
  },[page,store,file,data,kind,zoomable])

  function change(remove=false) {
    if(!editor.isDestroyed && (remove || safeName(name)!==file.name)) {
      const pos=position()
      if(pos!==undefined && editor.state.doc.nodeAt(pos)?.attrs.file?.id===file.id) {
        const tr=editor.state.tr
        editor.view.dispatch(remove?tr.delete(pos,pos+1):tr.setNodeMarkup(pos,undefined,{
          file:{...file,name:safeName(name)}}))
      }
    }
    close()
  }
  function cancel() {
    if(mode==='view') return close()
    setMode('view')
    setName(file.name)
  }
  async function send(share:boolean) {
    if(!data || busy) return
    setBusy(true)
    setMode('view')
    setProblem('')
    try {
      if(share) await shareFile(data)
      else await saveFile(data,file.name)
    } catch(error) {
      if(!(error instanceof DOMException && error.name==='AbortError'))
        setProblem(share?t('Teilen fehlgeschlagen.'):t('Speichern fehlgeschlagen.'))
    } finally {setBusy(false)}
  }
  const editing=mode==='rename'
  const overlay=mode==='share' || mode==='remove'
  const nameBreak=Math.min(split,Math.max(1,file.name.length-12))
  return <dialog ref={ref} className="fileDialog attachmentViewer" aria-label={t('Anhang')}
    onCancel={e=>{e.preventDefault();cancel()}}>
    <form className="viewerTitle" inert={overlay} onSubmit={e=>{e.preventDefault();if(editing && name.trim()) change()}}>
      <button type="button" aria-label={editing?t('Abbrechen'):t('Fertig')} title={editing?t('Abbrechen'):t('Schließen')}
        onClick={cancel}><X/></button>
      {editing ? <>
        <input ref={rename} aria-label={t('Anhang umbenennen')} value={name} onChange={e=>setName(e.target.value)}
          autoCapitalize="off" spellCheck={false} enterKeyHint="done"/>
        <button key="confirm" type="submit" disabled={!name.trim()} aria-label={t('Fertig')} title={t('Fertig')}><Check/></button>
      </> : <>
        <h2 title={file.name}>
          <span className="viewerName"><span>{file.name.slice(0,nameBreak)}</span>{file.name.slice(nameBreak)}</span>
          <small>{sizeOf(file)}</small>
        </h2>
        <button key="rename" type="button" aria-label={t('Anhang umbenennen')} title={t('Anhang umbenennen')}
          onClick={()=>setMode('rename')}><Pencil/></button>
      </>}
    </form>
    <div className="viewerBody" inert={overlay}>
      <div ref={display} className="fileDisplay" data-zoomable={zoomable} tabIndex={zoomable?0:undefined} aria-label={file.name}/>
      {data && !kind && !/^(audio|video)\//.test(data.type) && <span className="filePlaceholder"><FileText/>{file.name}</span>}
      {zoomed && <button className="resetZoom" aria-label={t('Ansicht zurücksetzen')} title={t('Ansicht zurücksetzen')}
        onPointerUp={e=>{
          // A pinch can suppress the following synthetic mouse click in WebView.
          if(e.pointerType==='touch' && e.currentTarget.contains(document.elementFromPoint(e.clientX,e.clientY)))
            zoom.current?.reset()
        }}
        onClick={()=>zoom.current?.reset()}><Scan/></button>}
    </div>
    {problem && <p role="alert">{problem}</p>}
    {busy && <p role="status">{t('Bitte warten …')}</p>}
    {!editing && <footer className="viewerTools" inert={overlay}>
      {canShare ? <button aria-expanded={mode==='share'} aria-label={t('Teilen')} title={t('Teilen')}
        disabled={!data || busy} onClick={()=>setMode('share')}>{android?<Share2/>:<Share/>}</button> :
        <button disabled={!data || busy} aria-label={t('Original sichern')} title={t('Original sichern')}
          onClick={()=>void send(false)}><Download/></button>}
      {pages>1 && <span className="viewerPages">
        <button aria-label={t('Vorherige Seite')} disabled={page<=1} onClick={()=>setPage(page-1)}><ChevronLeft/></button>
        {page} / {pages}
        <button aria-label={t('Nächste Seite')} disabled={page>=pages} onClick={()=>setPage(page+1)}><ChevronRight/></button>
      </span>}
      <button disabled={busy} aria-label={t('Entfernen')} title={t('Entfernen')} onClick={()=>setMode('remove')}><Trash2/></button>
    </footer>}
    {overlay && <div className="viewerOverlay" onClick={cancel}>
      <div className="viewerActions" role="group" aria-label={mode==='share'?t('Teilen'):t('Anhang entfernen?')}
        onClick={e=>e.stopPropagation()}>
        {mode==='share' ? <>
          <button autoFocus onClick={()=>void send(true)}><Share2/>{t('Mit anderer App teilen')}</button>
          <button onClick={()=>void send(false)}><Download/>{t('Auf Gerät sichern')}</button>
        </> : <>
          <p>{t('Anhang entfernen?')}</p>
          <button className="danger" onClick={()=>change(true)}><Trash2/>{t('Entfernen')}</button>
        </>}
        <button autoFocus={mode==='remove'} onClick={cancel}><X/>{t('Abbrechen')}</button>
      </div>
    </div>}
  </dialog>
}
