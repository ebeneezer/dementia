import {german,t} from './language'
import {macCamera,openBuiltInCamera} from './macCamera'
import {useEffect, useRef, useState} from 'react'
import {displayQR, pairingQR} from './access'
import {explanation} from './sync'

interface DisplayProps {
  owner?:string
  scanned?:string
  received:(code:string)=>void
  approve:(value:string,name:string)=>void
}

export function DisplayQR({owner,scanned,received,approve}:DisplayProps) {
  const canvas=useRef<HTMLCanvasElement>(null)
  const [message,setMessage]=useState(scanned?t('Verbindung wird vorbereitet …'):t('QR-Code wird vorbereitet …'))
  const [attempt,setAttempt]=useState(0)
  const [failed,setFailed]=useState(false)
  const [waiting,setWaiting]=useState<{value:string;name:string}>()
  useEffect(()=>{
    let closed=false
    let ticket:Awaited<ReturnType<typeof displayQR>> | undefined
    let timer:ReturnType<typeof setTimeout>
    let expires:ReturnType<typeof setTimeout>
    function stop() {
      closed=true
      clearTimeout(timer)
      clearTimeout(expires)
      void ticket?.cancel()
    }
    function fail(error:unknown) {
      if(!closed) {
        setWaiting(undefined)
        setFailed(true)
        setMessage(explanation(error))
      }
      stop()
    }
    async function poll() {
      if(closed) return
      if(owner) {
        const state=await ticket!.pending()
        if(closed) return
        if(!state.pending) throw new Error('qr-expired')
        if(state.scanned) {
          setWaiting({value:ticket!.value,name:state.device || t('Neues Gerät')})
          return
        }
      } else {
        const result=await ticket!.collect()
        if(closed) return
        if(result) {
          clearTimeout(expires)
          received(result)
          return
        }
      }
      timer=setTimeout(()=>void poll().catch(fail),400)
    }
    async function show() {
      setFailed(false)
      setMessage(scanned?t('Warte auf Freigabe am anderen Gerät …'):t('QR-Code wird vorbereitet …'))
      if(!owner && !scanned) throw new Error('qr-source')
      ticket=scanned ? await (await pairingQR(scanned)).scan() : await displayQR(owner!)
      if(closed) return stop()
      expires=setTimeout(()=>fail(new Error('qr-expired')),180000)
      if(!scanned) {
        const qr=await import('qrcode')
        if(closed) return
        const target=canvas.current!
        await qr.toCanvas(target,ticket.value,{scale:10,margin:4,errorCorrectionLevel:'M'})
        // Keep the high-resolution bitmap. Remove the renderer's fixed
        // inline dimensions so the dialog can scale and center it.
        target.style.removeProperty('width')
        target.style.removeProperty('height')
        if(closed) return
        setMessage('')
      }
      await poll()
    }
    void show().catch(fail)
    return stop
  },[owner,scanned,attempt])
  if(waiting) return <Approval name={waiting.name} submit={()=>approve(waiting.value,waiting.name)}/>
  return <>
    {!scanned && !failed && <p>{t('Wählen Sie auf dem anderen Gerät „Code scannen“.')}</p>}
    <canvas className="pairing" hidden={!!message} aria-label={t('QR-Code')} ref={canvas}/>
    <p role="status">{message || t('Einmal gültig für drei Minuten. Nur auf Ihren eigenen Geräten verwenden.')}</p>
    {failed && !scanned && <button className="wide" onClick={()=>setAttempt(n=>n+1)}>{t('Neuen QR-Code anzeigen')}</button>}
  </>
}

export function Approval({name,submit}:{name?:string;submit:()=>void}) {
  return <>
    <h3>{german?'':'Connect '}{name || t('Neues Gerät')}{german?' verbinden?':'?'}</h3>
    <p>{t('Das andere Gerät kann alle Notizen lesen, ändern und weitere Geräte verbinden. Erlauben Sie das nur auf einem eigenen Gerät.')}</p>
    <button className="wide primary" onClick={submit}>{t('Zugriff erlauben')}</button>
  </>
}

export function Scanner({scanned}:{scanned:(text:string)=>void}) {
  const video=useRef<HTMLVideoElement>(null)
  const preview=useRef<HTMLCanvasElement>(null)
  const [message,setMessage]=useState('')
  useEffect(()=>{
    const player=video.current
    const controller=new AbortController()
    const timeout=macCamera?setTimeout(failed,15000):undefined
    const canvas=document.createElement('canvas')
    const ctx=canvas.getContext('2d',{willReadFrequently:true})!
    let stream:MediaStream | undefined
    let timer:ReturnType<typeof setTimeout>
    let closed=false
    function stop() {
      closed=true
      clearTimeout(timer)
      stream?.getTracks().forEach(track=>track.stop())
      controller.abort()
      clearTimeout(timeout)
      if(player) player.srcObject=null
    }
    function failed() {
      if(!closed) setMessage(t('Kamera nicht verfügbar. Erlauben Sie den Kamerazugriff oder verwenden Sie den Gerätecode.'))
      stop()
    }
    async function start() {
      if(player) {
        stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false})
        if(closed) return stop()
        player.srcObject=stream
        await player.play()
      } else {
        await openBuiltInCamera(preview.current!,controller.signal,failed)
        clearTimeout(timeout)
      }
      const {default:decode}=await import('jsqr')
      function read() {
        if(closed) return
        try {
          const w=player?player.videoWidth:preview.current!.width
          const h=player?player.videoHeight:preview.current!.height
          if((!player || player.readyState>=2) && w && h) {
            const size=Math.min(w,h)
            const width=canvas.width=canvas.height=Math.min(800,size)
            ctx.drawImage(player??preview.current!,(w-size)/2,(h-size)/2,size,size,0,0,width,width)
            const found=decode(ctx.getImageData(0,0,width,width).data,width,width,{inversionAttempts:'dontInvert'})
            if(found) {
              stop()
              scanned(found.data)
              return
            }
          }
          timer=setTimeout(read,150)
        } catch {failed()}
      }
      read()
    }
    void start().catch(failed)
    return stop
  },[])
  return <>
    <p>{message || t('Wählen Sie auf dem anderen Gerät „Gerät hinzufügen“ und scannen Sie dessen QR-Code.')}</p>
    {macCamera?<canvas className="pairing" ref={preview} hidden={!!message}/>:
      <video className="pairing" ref={video} hidden={!!message} playsInline muted autoPlay/>}
  </>
}
