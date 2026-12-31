import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Camera,Check,Circle,FilePlus2,ImagePlus,RotateCw,Scan,ScanText,Square,SwitchCamera,Undo2,X} from 'lucide-react'
import type {Editor} from '@tiptap/core'
import {t} from './language'
import {macCamera,openBuiltInCamera} from './macCamera'
import {convex,detectPage,fullPage,jpeg,pixels,scanPdf,straighten,type Corners} from './scan'
import {recognize} from './recognize'

const titles={photo:'Foto aufnehmen',video:'Video aufnehmen',document:'Dokument scannen',text:'Text scannen'} as const
export type CaptureMode=keyof typeof titles
type Shot=File|HTMLCanvasElement
type CameraProps={mode:CaptureMode;shoot:(shot:Shot)=>void;save?:()=>void;undo?:()=>void}

function CameraView({mode,shoot,save,undo}:CameraProps) {
  const film=mode==='video'
  const scan=mode==='text'||mode==='document'
  const view=useRef<HTMLVideoElement>(null)
  const canvas=useRef<HTMLCanvasElement>(null)
  const photo=useRef<()=>Promise<Blob>>(null)
  const source=useRef<MediaStream>(null)
  const input=useRef<HTMLInputElement>(null)
  const fail=useRef<()=>void>(null)
  const recorder=useRef<MediaRecorder>(null)
  const [front,setFront]=useState(false)
  const [attempt,setAttempt]=useState(0)
  const [phase,setPhase]=useState<'opening'|'ready'|'taking'|'error'>('opening')
  const [recording,setRecording]=useState(false)
  const error=phase==='error'
  const [reason,setReason]=useState('')
  useEffect(()=>{
    const controller=new AbortController()
    const {signal}=controller
    const video=view.current
    setPhase('opening')
    setRecording(false)
    setReason('')
    function stop() {
      controller.abort()
      clearTimeout(timer)
      const current=recorder.current
      if(current) {
        current.onstop=current.onerror=current.ondataavailable=null
        if(current.state!=='inactive') current.stop()
        recorder.current=null
      }
      photo.current=null
      source.current?.getTracks().forEach(track=>track.stop())
      source.current=null
      if(video) video.srcObject=null
    }
    function failed(reason?:unknown) {
      if(signal.aborted) return
      stop()
      setRecording(false)
      setPhase('error')
      setReason(reason==='timeout'?t('Die Kamera antwortet nicht. Bitte erneut versuchen.'):
        reason==='camera-missing'?t('Keine eingebaute Kamera verfügbar.'):
        reason==='camera-denied'?t('Erlauben Sie den Kamerazugriff in den Systemeinstellungen.'):'')
    }
    fail.current=failed
    const timer=setTimeout(()=>failed('timeout'),15000)
    async function open() {
      let stream:MediaStream|undefined
      if(macCamera) {
        const camera=await openBuiltInCamera(canvas.current!,signal,failed,film)
        if(film) stream=await camera.recordStream()
        else if(!signal.aborted) photo.current=camera.photo
      } else {
        stream=await navigator.mediaDevices.getUserMedia({audio:film,video:{
          facingMode:{ideal:front?'user':'environment'},width:{ideal:film?1280:2160},height:{ideal:film?720:1620},
        }})
      }
      if(signal.aborted) {stream?.getTracks().forEach(track=>track.stop());return}
      if(stream) {
        source.current=stream
        stream.getVideoTracks()[0].onended=failed
        if(video) {
          video.srcObject=stream
          await video.play()
        }
      }
      clearTimeout(timer)
      if(!signal.aborted) setPhase('ready')
    }
    void open().catch(failed)
    return stop
  },[front,film,attempt])

  async function shutter() {
    try {
      if(!film) {
        // Commit the exact frame at the tap. Unmounting CameraView releases
        // the stream before the review starts encoding the photo.
        if(!macCamera) {
          shoot(pixels(view.current!))
          return
        }
        setPhase('taking')
        const blob=await photo.current!()
        if(!blob.size) throw Error()
        if(canvas.current) shoot(new File([blob],t('Foto.jpg'),{type:blob.type}))
        return
      }
      if(recording) {
        if(recorder.current?.state==='recording') recorder.current.stop()
        return
      }
      const stream=source.current!
      const mimeType=['video/webm;codecs=vp8,opus','video/mp4']
        .find(m=>MediaRecorder.isTypeSupported(m))
      const video=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:4_000_000})
      recorder.current=video
      const chunks:Blob[]=[]
      let size=0,failed=false
      video.ondataavailable=e=>{
        if(e.data.size) {chunks.push(e.data);size+=e.data.size}
        if(size>=100_000_000 && video.state==='recording') video.stop()
      }
      video.onerror=()=>{failed=true}
      video.onstop=()=>{
        setRecording(false)
        if(failed || !size) {fail.current?.();return}
        const type=(video.mimeType||chunks[0].type).split(';')[0]
        shoot(new File(chunks,type==='video/mp4'?'Video.mp4':'Video.webm',{type}))
      }
      video.start(1000)
      setRecording(true)
    } catch {fail.current?.()}
  }
  return <>
    <div className="captureFrame">
      {macCamera?<canvas ref={canvas} aria-label={t('Kamera')} hidden={error}/>:
        <video ref={view} playsInline muted autoPlay aria-label={t('Kamera')}/>}
      {phase!=='ready' && <p role={error?'alert':'status'}>{error ?
        reason?reason:
        film?t('Kamera und Mikrofon nicht verfügbar. Bitte den Zugriff prüfen.'):
          scan?t('Keine Kamera verfügbar. Wählen Sie ein Bild oder erlauben Sie den Kamerazugriff.'):
            t('Kamera nicht verfügbar. Bitte den Zugriff prüfen.') :
        phase==='taking'?t('Bild wird verarbeitet …'):t('Kamera wird geöffnet …')}</p>}
      {recording && <span className="recording" role="status">{t('Aufnahme läuft')}</span>}
    </div>
    <footer>
      {scan && <>
        <input hidden ref={input} type="file" accept="image/*" onChange={event=>{
          const file=event.target.files?.[0]
          if(file) shoot(file)
        }}/>
        <button aria-label={t('Bild auswählen')} title={t('Bild auswählen')} onClick={()=>input.current?.click()}><ImagePlus/></button>
      </>}
      {undo && <button aria-label={t('Seite entfernen')} title={t('Seite entfernen')} onClick={undo}><Undo2/></button>}
      {error ? <button onClick={()=>setAttempt(a=>a+1)}>{t('Erneut versuchen')}</button> :
        <button className={'shutter'+(film?' film':'')} disabled={phase!=='ready'} onClick={()=>void shutter()}
          aria-label={recording?t('Aufnahme beenden'):film?t('Aufnahme starten'):t('Auslösen')}>
          {recording?<Square/>:film?<Circle/>:<Camera/>}
        </button>}
      {!macCamera && !recording && !error && <button aria-label={t('Kamera wechseln')} title={t('Kamera wechseln')}
        onClick={()=>setFront(!front)}><SwitchCamera/></button>}
      {save && <button onClick={save}>{t('Sichern')}</button>}
    </footer>
  </>
}

function Edges({points,change}:{points:Corners;change:(points:Corners)=>void}) {
  const move=(i:number,x:number,y:number)=>{
    const limit=(v:number)=>Math.max(0,Math.min(1,v))
    const next=points.slice() as Corners
    next[i]={x:limit(x),y:limit(y)}
    if(convex(next)) change(next)
  }
  return <div className="scanEdges">
    <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
      <polygon points={points.map(p=>p.x+','+p.y).join(' ')} vectorEffect="non-scaling-stroke"/>
    </svg>
    {points.map(({x,y},i)=><button key={i} style={{left:x*100+'%',top:y*100+'%'}} aria-label={t('Ecke')+' '+(i+1)}
      onPointerDown={e=>e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={e=>{
        if(!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const rect=e.currentTarget.parentElement!.getBoundingClientRect()
        move(i,(e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height)
      }}
      onKeyDown={e=>{
        if(!e.key.startsWith('Arrow')) return
        e.preventDefault()
        move(i,x+(e.key==='ArrowRight'?.01:e.key==='ArrowLeft'?-.01:0),y+(e.key==='ArrowDown'?.01:e.key==='ArrowUp'?-.01:0))
      }}/>)}
  </div>
}

// Keep the anchor and insertion point in view as the toolbar moves between
// the top and bottom of the window, or a scan changes the panel height.
function anchorCamera(panel:HTMLDialogElement,editor:Editor,pos:number) {
  panel.focus({preventScroll:true})
  function place() {
    const button=document.querySelector('.attachTool button.action')?.getBoundingClientRect()
    if(!button || editor.isDestroyed) return
    const above=button.top>innerHeight/2
    const x=button.left+button.width/2
    const edge=above?button.top-10:button.bottom+10
    panel.style.maxHeight=(above?edge:innerHeight-edge)-10+'px'
    const {width,height}=panel.getBoundingClientRect()
    const caret=editor.view.coordsAtPos(pos)
    const clamp=(left:number)=>Math.max(10,Math.min(innerWidth-width-10,left))
    let left=clamp(x-width/2)
    let top=above?edge-height:edge
    if(caret.bottom>=top && caret.top<=top+height && caret.left>=left-12 && caret.left<=left+width+12) {
      left=clamp(caret.left<x?Math.min(x-22,caret.left+54):Math.max(x+22,caret.left-54)-width)
      if(caret.left>=left-4 && caret.left<=left+width+4) {
        if(caret.bottom+height+20<innerHeight) top=caret.bottom+10
        else if(caret.top>height+20) top=caret.top-height-10
      }
    }
    panel.style.left=left+'px'
    panel.style.top=top+'px'
    panel.style.setProperty('--anchor',x-left+'px')
    panel.dataset.arrow=top===(above?edge-height:edge)?(above?'bottom':'top'):''
    panel.style.setProperty('--caret-x',caret.left+'px')
    panel.style.setProperty('--caret-y',caret.top+'px')
    panel.style.setProperty('--caret-height',caret.bottom-caret.top+'px')
  }
  const observer=new ResizeObserver(place)
  observer.observe(panel)
  observer.observe(editor.view.dom)
  window.addEventListener('resize',place)
  place()
  return ()=>{
    observer.disconnect()
    window.removeEventListener('resize',place)
  }
}

export function Capture({mode,editor,pos,close}:{mode:CaptureMode;editor:Editor;pos:number;close:(result?:File|string)=>void}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const image=useRef<HTMLImageElement>(null)
  const [shot,setShot]=useState<Shot>()
  const frame=shot instanceof HTMLCanvasElement?shot:undefined
  const preview=useRef<HTMLDivElement>(null)
  const encoded=useRef<Promise<Blob|null>>(null)
  const [url,setUrl]=useState('')
  const [points,setPoints]=useState<Corners>()
  const [pages,setPages]=useState<string[]>([])
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const [text,setText]=useState<string>()
  const editing=text!==undefined
  const session=useRef<AbortController>(null)
  const doc=mode==='document',ocr=mode==='text',film=mode==='video'
  const failed=t('Aufnahme konnte nicht verarbeitet werden.')
  useLayoutEffect(()=>{
    dialog.current!.showModal()
    const release=macCamera?anchorCamera(dialog.current!,editor,pos):undefined
    return ()=>{release?.();session.current?.abort()}
  },[editor,pos])
  useLayoutEffect(()=>{
    if(!(shot instanceof File)) return
    const src=URL.createObjectURL(shot)
    setUrl(src)
    return ()=>URL.revokeObjectURL(src)
  },[shot])
  useLayoutEffect(()=>{
    if(!frame || !preview.current) return
    frame.setAttribute('role','img')
    frame.setAttribute('aria-label',t('Bild prüfen'))
    preview.current.append(frame)
    return ()=>frame.remove()
  },[frame])
  useEffect(()=>{
    if(!frame || mode!=='photo') return
    // Keep this promise scoped to one shot. A late encoder callback after
    // Retake or Cancel must never choose a photo on the user's behalf.
    encoded.current=jpeg(frame).catch(()=>null)
    return ()=>{encoded.current=null}
  },[frame,mode])
  function choose(file?:Shot) {
    setText(undefined)
    setError('')
    setPoints(file instanceof HTMLCanvasElement?(doc?detectPage(file):fullPage()):undefined)
    setUrl('')
    setShot(file)
  }
  async function process(action:'rotate'|'next'|'save'|'read'|'insert') {
    const controller=new AbortController()
    session.current=controller
    const {signal}=controller
    const timer=setTimeout(()=>controller.abort(),90000)
    setMessage(t('Bild wird verarbeitet …'))
    setError('')
    try {
      const current=frame??image.current
      if(action==='insert') {
        if(!frame) throw Error('image')
        const blob=await (encoded.current??jpeg(frame))
        if(!blob?.size) throw Error('image')
        if(!signal.aborted) close(new File([blob],t('Foto.jpg'),{type:blob.type}))
      } else if(action==='rotate' && current) {
        choose(new File([await jpeg(pixels(current,true))],'Scan.jpg',{type:'image/jpeg'}))
      } else if(action==='read' && current) {
        const result=await recognize(await jpeg(pixels(current)),signal,setMessage)
        setText(result)
        if(!result) setError(t('Kein Text erkannt. Sie können den Text eingeben oder neu aufnehmen.'))
      } else {
        const all=current && points ? [...pages,straighten(pixels(current),points).toDataURL('image/jpeg',.91)] : pages
        if(action==='next') {
          setPages(all)
          choose()
        } else {
          setMessage(t('PDF wird erstellt …'))
          const pdf=await scanPdf(all)
          if(!signal.aborted) close(pdf)
        }
      }
    } catch(e) {
      if(action==='insert') encoded.current=null
      setError(!ocr?failed:e instanceof Error && e.message==='models'?
        t('Sprachdaten fehlen. Bitte Internetverbindung und freien Speicher prüfen.'):
        t('Der Text konnte nicht erkannt werden. Bitte erneut versuchen.'))
    } finally {
      clearTimeout(timer)
      setMessage('')
    }
  }
  return <dialog ref={dialog} className={macCamera?'capture macCapture':'capture'} aria-label={t(titles[mode])}
    onCancel={e=>{e.preventDefault();close()}} onClick={e=>{
      if(!macCamera || e.target!==e.currentTarget) return
      const r=e.currentTarget.getBoundingClientRect()
      if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom) close()
    }}>
    <header>
      <button aria-label={t('Abbrechen')} title={t('Abbrechen')} onClick={()=>close()}><X/></button>
      <h2>{t(titles[mode])}{doc && pages.length>0 && ' · '+(pages.length+(shot?1:0))}</h2>
      <span/>
    </header>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    {!shot ? !message && <CameraView mode={mode} shoot={choose}
      save={pages.length?()=>void process('save'):undefined} undo={pages.length?()=>setPages(pages.slice(0,-1)):undefined}/> :
    <>
      {editing ? <textarea aria-label={t('Erkannter Text')} value={text} onChange={e=>setText(e.target.value)}/> :
        <div className="captureFrame">
          {film ? url && <video src={url} controls playsInline onError={()=>setError(failed)}/> :
            <div className="scanSheet">
              {frame?<div ref={preview}/>:url && <img src={url} ref={image} alt={t('Bild prüfen')} draggable={false} onError={()=>setError(failed)}
                onLoad={e=>setPoints(doc?detectPage(pixels(e.currentTarget)):fullPage())}/>}
              {doc && points && <Edges points={points} change={setPoints}/>}
            </div>}
        </div>}
      {!message && <>
        {doc && <p>{t('Ecken an den Seitenrand ziehen')}</p>}
        {ocr && !editing && <p>{t('Erster Scan lädt 9 MB Sprachdaten. Erkennung auf diesem Gerät.')}</p>}
        {film && shot instanceof File && shot.size>=100_000_000 && <p>{t('Aufnahme beendet. Größenlimit erreicht.')}</p>}
        <footer>
          <button aria-label={t('Neu aufnehmen')} title={t('Neu aufnehmen')} onClick={()=>choose()}><Camera/></button>
          {(ocr||doc) && !editing && <button disabled={!points} aria-label={t('Drehen')} title={t('Drehen')}
            onClick={()=>void process('rotate')}><RotateCw/></button>}
          {doc ? <>
            <button disabled={!points} aria-label={t('Ausschnitt zurücksetzen')} title={t('Ausschnitt zurücksetzen')}
              onClick={()=>setPoints(fullPage())}><Scan/></button>
            <button disabled={!points} aria-label={t('Seite hinzufügen')} title={t('Seite hinzufügen')}
              onClick={()=>void process('next')}><FilePlus2/></button>
            <button disabled={!points} onClick={()=>void process('save')}>{t('Sichern')}</button>
          </> : ocr && !editing ? <button disabled={!points} onClick={()=>void process('read')}><ScanText/>{t('Text erkennen')}</button> :
            <button disabled={editing?!text.trim():film?!!error:!points}
              onClick={()=>text!==undefined?close(text):shot instanceof File?close(shot):void process('insert')}>
              <Check/>{t('Einfügen')}</button>}
        </footer>
      </>}
    </>}
  </dialog>
}
