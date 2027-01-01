import {Dialog} from './Dialog'
import {t,locale} from './language'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {Node,type Editor} from '@tiptap/core'
import {Plugin,PluginKey,NodeSelection,TextSelection} from '@tiptap/pm/state'
import {Decoration,DecorationSet} from '@tiptap/pm/view'
import {closeHistory} from '@tiptap/pm/history'
import {Camera,Video,ScanLine,ScanText,Paperclip,ImagePlus,FilePlus2,Mic,Square,ChevronLeft,ChevronRight,Download,Share,Share2,Trash2,Pencil,Check,FileText,Scan,ZoomIn,ZoomOut} from 'lucide-react'
import type {Store} from './storage'
import type {Attachment} from './model'
import {AttachmentReadError,AttachmentWriteError,ingest,original,safeName} from './media'
import {dialogType,drawPreview,mediaPlayer,previewType,readTextPreview} from './preview'
import {recordingTimeline} from './recording'
import {previewPdf} from './previewPdf'
import {saveFile,shareFile} from './files'
import {android,iosApp,windowsApp} from './platform'
import {pickMedia} from './AndroidShare'
import type {CaptureMode} from './Capture'
import {previewZoom} from './previewZoom'

const pending=new PluginKey<DecorationSet>('inserting')
export type SelectedFile={editor:Editor;file:Attachment;position:()=>number|undefined}
export interface FileActions {
  store:Store
  shared?:'view'|'edit'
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
        const audio=dialogType(file)==='audio'
        const badge=document.createElement(audio?'span':'b')
        if(audio) badge.className='audioPlay'
        else badge.textContent=(file.name.includes('.')?file.name.split('.').at(-1)!:'FILE').toUpperCase().slice(0,5)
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
          if(pos===undefined || (!editor.isEditable && !actions.shared)) return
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
        filterTransaction(tr,state) {
          if(!actions.shared || !tr.docChanged || tr.getMeta('preventUpdate')) return true
          if(actions.shared==='view') return false
          // A guest can edit the text around an original but cannot change
          // the set of file references by deleting, dropping or pasting.
          const files=(doc:typeof state.doc)=>{
            const ids:string[]=[]
            doc.descendants(node=>{if(node.type.name==='attachment') ids.push(node.attrs.file.id)})
            return ids.sort().join(',')
          }
          return files(tr.doc)===files(state.doc)
        },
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
          handlePaste(view,event) {
            const files=Array.from(event.clipboardData?.files ?? [])
            if(!files.length || !view.editable) return false
            if(actions.shared) return true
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
      mic.onstop=async()=>{
        mic.stream.getTracks().forEach(t=>t.stop())
        const type=mic.mimeType || chunks[0]?.type || 'audio/webm'
        const file=await recordingTimeline(new File(chunks,type.includes('mp4')?'Audio.m4a':'Audio.webm',{type}))
        if(!mic.onstop) return
        setRecorder(undefined)
        if(!ed.isDestroyed && file.size) void insertFiles(ed,actions,[file])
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
    {recorder ? <Dialog ref={recording} className="fileDialog" aria-label={t('Audio aufnehmen')}
      onCancel={cancelRecording}>
      <h2><Mic/> {t('Audio aufnehmen')}</h2>
      <div className="viewerActions">
        <button onClick={()=>{if(recorder.state!=='inactive') recorder.stop()}}><Square/>{t('Aufnahme beenden')}</button>
        <button onClick={cancelRecording}>{t('Abbrechen')}</button>
      </div>
    </Dialog> :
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
  if(dialogType(file)==='audio')
    return <span key="audio" className="thumbnail" aria-hidden="true"><span className="audioPlay"/></span>
  return <span className={previewType(file)==='video'?'thumbnail video':'thumbnail'} ref={ref} aria-hidden="true"><Paperclip/></span>
}

export function FileDialog({selected,store,close,readonly=false}:{selected:SelectedFile;store:Store;close:()=>void;readonly?:boolean}) {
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
  const [loading,setLoading]=useState(true)
  const [unavailable,setUnavailable]=useState(false)
  const [zoomed,setZoomed]=useState(false)
  const zoom=useRef<{reset:()=>void;goTo?:(page:number)=>void;scale?:(factor:number)=>void}>(undefined)
  const rename=useRef<HTMLInputElement>(null)
  const kind=dialogType(data ? {...file,mime:data.type} : file)
  const zoomable=kind==='photo'||kind==='pdf'
  const canShare=!readonly && (!!android || iosApp || !!(data && navigator.canShare?.({files:[data]})))
  const extension=file.name.lastIndexOf('.')
  const split=extension>0 && file.name.length-extension<=12 ? extension : file.name.length
  useLayoutEffect(()=>{
    editor.view.dom.blur()
    ref.current!.showModal()
    if(kind==='text' || kind==='pdf') display.current?.focus({preventScroll:true})
    if(readonly && history.state?.pane && !history.state.attachment) {
      // The shared note has its own file selection outside App's editor.
      history.pushState({...history.state,attachment:true},'')
      window.addEventListener('popstate',close)
      return ()=>{
        window.removeEventListener('popstate',close)
        if(history.state?.attachment) history.back()
      }
    }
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
    let request=0
    async function load() {
      const current=++request
      setLoading(true)
      setUnavailable(false)
      setProblem('')
      setData(undefined)
      try {
        const blob=await original(store,file)
        if(current===request) setData(blob)
      } catch {
        if(current!==request) return
        setProblem(t('Original noch nicht verfügbar oder beschädigt.'))
        setLoading(false)
      }
    }
    const ready=(e:Event)=>{if((e as CustomEvent).detail===file.id) load()}
    window.addEventListener('media-ready',ready)
    load()
    return ()=>{request++;window.removeEventListener('media-ready',ready)}
  },[store,file])
  useEffect(()=>{
    if(!data) return
    const stage=display.current!
    const controller=new AbortController()
    const {signal}=controller
    setZoomed(false)
    setPage(1)
    setPages(1)
    function failed() {
      if(signal.aborted) return
      controller.abort()
      stage.replaceChildren()
      setLoading(false)
      setUnavailable(true)
    }
    async function show(blob:File) {
      if(kind==='text') {
        const text=await readTextPreview(blob,signal)
        if(signal.aborted) return
        const pre=document.createElement('pre')
        pre.textContent=text || t('Leere Datei.')
        stage.replaceChildren(pre)
      } else if(kind==='pdf') {
        const controls=await previewPdf(stage,blob,signal,(i,n)=>{setPage(i);setPages(n)},setZoomed)
        if(signal.aborted) return
        zoom.current=controls
      } else if(kind==='photo') {
        const {canvas}=await drawPreview(store,file,2048,1,blob)
        if(signal.aborted) return
        stage.replaceChildren(canvas)
        const controls=previewZoom(stage,canvas,setZoomed)
        zoom.current=controls
        signal.addEventListener('abort',controls.dispose,{once:true})
      } else {
        const media=mediaPlayer(kind,blob.type)
        media.controls=true
        if(media instanceof HTMLVideoElement) media.playsInline=true
        // Existing notes keep the original bytes for export and sync.
        const playback=kind==='audio' ? await recordingTimeline(blob,signal) : blob
        if(signal.aborted) return
        const url=URL.createObjectURL(playback)
        signal.addEventListener('abort',()=>{
          media.pause()
          media.removeAttribute('src')
          media.load()
          URL.revokeObjectURL(url)
        },{once:true})
        media.addEventListener('error',failed,{signal})
        media.src=url
        stage.replaceChildren(media)
      }
      setLoading(false)
    }
    void show(data).catch(failed)
    return ()=>{
      controller.abort()
      zoom.current=undefined
      stage.replaceChildren()
    }
  },[store,file,data,kind])

  function change(remove=false) {
    if(readonly) return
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
    if(!data || busy || (readonly && share)) return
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
  const editing=!readonly && mode==='rename'
  const overlay=!readonly && (mode==='share' || mode==='remove')
  const nameBreak=Math.min(split,Math.max(1,file.name.length-12))
  const viewer=<Dialog ref={ref} className="fileDialog attachmentViewer" data-readonly={readonly} aria-label={t('Anhang')}
    onCancel={e=>{e.preventDefault();e.stopPropagation();cancel()}}>
    <form className="viewerTitle" inert={overlay} onSubmit={e=>{e.preventDefault();if(editing && name.trim()) change()}}>
      <button type="button" className="fullscreenExit" onClick={cancel}>{editing?t('Abbrechen'):t('Fertig')}</button>
      {editing ? <>
        <input ref={rename} aria-label={t('Anhang umbenennen')} value={name} onChange={e=>setName(e.target.value)}
          autoCapitalize="off" spellCheck={false} enterKeyHint="done"/>
        <button key="confirm" type="submit" disabled={!name.trim()} aria-label={t('Fertig')} title={t('Fertig')}><Check/></button>
      </> : <>
        <h2 title={file.name}>
          <span className="viewerName"><span>{file.name.slice(0,nameBreak)}</span>{file.name.slice(nameBreak)}</span>
          <small>{sizeOf(file)}</small>
        </h2>
        {!readonly && <button key="rename" type="button" aria-label={t('Anhang umbenennen')} title={t('Anhang umbenennen')}
          onClick={()=>setMode('rename')}><Pencil/></button>}
      </>}
    </form>
    <div className="viewerBody" inert={overlay}>
      <div ref={display} className="fileDisplay" data-preview={kind} data-zoomable={zoomable}
        tabIndex={zoomable || kind==='text'?0:undefined} role="region" aria-label={file.name}
        onKeyDown={e=>{
          if(kind==='text' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='a') {
            e.preventDefault()
            document.getSelection()?.selectAllChildren(e.currentTarget)
          }
        }}/>
      {loading && <span role="status">{t('Bitte warten …')}</span>}
      {unavailable && <span className="filePlaceholder">
        <FileText/><span role="alert">{t('Keine Vorschau verfügbar.')}</span>
        <button disabled={busy} onClick={()=>void send(false)}>{t('Auf Gerät sichern')}</button>
      </span>}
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
      {kind==='pdf' && !loading && !unavailable && data && <span className="viewerPages">
        <button aria-label={t('Verkleinern')} title={t('Verkleinern')} disabled={!zoomed} onClick={()=>zoom.current?.scale?.(1/1.5)}><ZoomOut/></button>
        {pages>1 && <>
          <button aria-label={t('Vorherige Seite')} disabled={page<=1} onClick={()=>zoom.current?.goTo?.(page-1)}><ChevronLeft/></button>
          {page} / {pages}
          <button aria-label={t('Nächste Seite')} disabled={page>=pages} onClick={()=>zoom.current?.goTo?.(page+1)}><ChevronRight/></button>
        </>}
        <button aria-label={t('Vergrößern')} title={t('Vergrößern')} onClick={()=>zoom.current?.scale?.(1.5)}><ZoomIn/></button>
      </span>}
      {!readonly && <button disabled={busy} aria-label={t('Entfernen')} title={t('Entfernen')} onClick={()=>setMode('remove')}><Trash2/></button>}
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
        <button autoFocus={mode==='remove'} onClick={cancel}>{t('Abbrechen')}</button>
      </div>
    </div>}
  </Dialog>
  return readonly ? createPortal(viewer,document.body) : viewer
}
