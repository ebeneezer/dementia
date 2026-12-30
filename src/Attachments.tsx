import {t,locale} from './language'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Node,type Editor} from '@tiptap/core'
import {Plugin,PluginKey,NodeSelection,TextSelection} from '@tiptap/pm/state'
import {Decoration,DecorationSet} from '@tiptap/pm/view'
import {closeHistory} from '@tiptap/pm/history'
import {Paperclip,ImagePlus,FilePlus2,Mic,Square,ChevronLeft,ChevronRight,Download,Share,Trash2} from 'lucide-react'
import type {Store} from './storage'
import type {Attachment} from './model'
import {ingest,original,safeName} from './media'
import {drawPreview,previewType} from './preview'
import {saveFile} from './files'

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
    actions.error(String(e).includes('moved') ? t('Einfügestelle nicht mehr vorhanden. Bitte erneut anhängen.') :
      t('Datei konnte nicht gesichert werden. Prüfen Sie den freien Speicherplatz.'))
    if(!editor.isDestroyed) view.dispatch(editor.state.tr.setMeta(pending,{token}))
  } finally {actions.busy(-1)}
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
            const {canvas,pages}=await drawPreview(actions.store,file,file.small?320:1080)
            if(!active) return
            dom.classList.add('preview',type)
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
          handleDrop(view,event) {
            const files=Array.from(event.dataTransfer?.files ?? [])
            if(!files.length) return false
            if(!view.editable) return true
            const pos=view.posAtCoords({left:event.clientX,top:event.clientY})?.pos
            void insertFiles(editor,actions,files,pos)
            return true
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

export function Attach({editor,actions,disabled}:{editor:()=>Editor|null;actions:FileActions;disabled:boolean}) {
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
  function choose(accept:string) {
    setMenu(false)
    target.current=editor()
    input.current!.accept=accept
    input.current!.click()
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
    } catch {stream?.getTracks().forEach(t=>t.stop());actions.error(t('Aufnahme nicht möglich. Bitte Mikrofonzugriff prüfen.'))}
  }
  return <div className="attachTool">
    <input ref={input} hidden type="file" multiple onChange={event=>{
      const files=Array.from(event.target.files ?? [])
      event.target.value=''
      if(target.current) void insertFiles(target.current,actions,files)
    }}/>
    {recorder ? <dialog ref={recording} className="fileDialog" aria-label={t('Audio aufnehmen')}
      onCancel={()=>setRecorder(undefined)}>
      <h2><Mic/> {t('Audio aufnehmen')}</h2>
      <div>
        <button onClick={()=>setRecorder(undefined)}>{t('Abbrechen')}</button>
        <button className="danger" onClick={()=>{if(recorder.state!=='inactive') recorder.stop()}}><Square/>{t('Aufnahme beenden')}</button>
      </div>
    </dialog> :
      <button className="action" disabled={disabled} aria-label={t('Anhängen')} title={t('Anhängen')} aria-expanded={menu}
        onMouseDown={e=>e.preventDefault()} onClick={()=>setMenu(!menu)}><Paperclip/></button>}
    {menu && <><div className="scrim" onClick={()=>setMenu(false)}/>
      <div className="menu" role="menu" onMouseDown={e=>e.preventDefault()}>
        <button role="menuitem" onClick={()=>choose('image/*,video/*')}><ImagePlus/>{t('Foto oder Video auswählen')}</button>
        {typeof MediaRecorder!=='undefined' && <button role="menuitem" onClick={()=>void record()}><Mic/>{t('Audio aufnehmen')}</button>}
        <button role="menuitem" onClick={()=>choose('')}><FilePlus2/>{t('Datei anhängen')}</button>
      </div></>}
  </div>
}

export function Thumbnail({file,store}:{file:Attachment;store:Store}) {
  const ref=useRef<HTMLSpanElement>(null)
  useEffect(()=>{
    let active=true
    const draw=()=>void drawPreview(store,file,118).then(({canvas})=>{
      if(active) ref.current?.replaceChildren(canvas)
    }).catch(()=>{})
    const ready=(e:Event)=>{if((e as CustomEvent).detail===file.id) draw()}
    const observer=new IntersectionObserver(events=>{if(events.some(e=>e.isIntersecting)){observer.disconnect();draw()}})
    observer.observe(ref.current!)
    window.addEventListener('media-ready',ready)
    return ()=>{active=false;observer.disconnect();window.removeEventListener('media-ready',ready)}
  },[store,file.id])
  return <span className="thumbnail" ref={ref} aria-hidden="true"><Paperclip/></span>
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
  const kind=previewType(file)
  useLayoutEffect(()=>{ref.current!.showModal()},[])
  useEffect(()=>{
    let active=true,url=''
    setProblem('')
    original(store,file).then(blob=>{
      if(!active) return
      setData(blob)
      if(kind) void drawPreview(store,file,1650,page).then(result=>{
        if(!active) return
        display.current?.replaceChildren(result.canvas)
        setPages(result.pages)
      }).catch(()=>{if(active)setProblem(t('Keine Vorschau verfügbar.'))})
      else if(/^(audio|video)\//.test(blob.type)) {
        const media=document.createElement(blob.type.startsWith('audio')?'audio':'video')
        media.controls=true
        media.src=url=URL.createObjectURL(blob)
        display.current?.replaceChildren(media)
      }
    }).catch(()=>{if(active)setProblem(t('Original noch nicht verfügbar oder beschädigt.'))})
    return ()=>{active=false;if(url) URL.revokeObjectURL(url)}
  },[page,store,file])
  function change(remove=false,toggle=false) {
    if(!editor.isDestroyed && (remove || toggle || safeName(name)!==file.name)) {
      const pos=position()
      if(pos!==undefined && editor.state.doc.nodeAt(pos)?.attrs.file?.id===file.id) {
        const tr=editor.state.tr
        editor.view.dispatch(remove?tr.delete(pos,pos+1):tr.setNodeMarkup(pos,undefined,{
          file:{...file,name:safeName(name),small:toggle?!file.small:file.small}}))
      }
    }
    close()
  }
  return <dialog ref={ref} className="fileDialog" aria-label={t('Anhang')} onCancel={close}>
    <h2>{file.name}</h2>
    <div ref={display} className="fileDisplay"/>
    {pages>1 && <div>
      <button aria-label={t('Vorherige Seite')} disabled={page<=1} onClick={()=>setPage(page-1)}><ChevronLeft/></button>
      {page} / {pages}
      <button aria-label={t('Nächste Seite')} disabled={page>=pages} onClick={()=>setPage(page+1)}><ChevronRight/></button></div>}
    <input aria-label={t('Anhang umbenennen')} value={name} onChange={e=>setName(e.target.value)}/>
    <small>{sizeOf(file)}</small>
    {problem && <p role="alert">{problem}</p>}
    <div>
      <button disabled={!data} onClick={()=>void saveFile(data!,name).catch(()=>setProblem(t('Speichern fehlgeschlagen.')))}><Download/>{t('Original sichern')}</button>
      {data && navigator.canShare?.({files:[data]}) && <button onClick={()=>void navigator.share({files:[data]}).catch(()=>{})}><Share/>{t('Teilen')}</button>}
      {kind && <button onClick={()=>change(false,true)}>{file.small?t('Groß anzeigen'):t('Klein anzeigen')}</button>}
      <button className="danger" onClick={()=>change(true)}><Trash2/>{t('Entfernen')}</button>
      <button className="primary" disabled={!name.trim()} onClick={()=>change()}>{t('Fertig')}</button>
    </div>
  </dialog>
}
