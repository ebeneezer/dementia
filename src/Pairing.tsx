import {useEffect, useRef, useState} from 'react'
import {displayQR} from './access'
import {explanation} from './sync'

interface DisplayProps {
  invite?: {auth:string;code:string}
  received:(code:string)=>void
}

export function DisplayQR({invite,received}:DisplayProps) {
  const canvas=useRef<HTMLCanvasElement>(null)
  const [message,setMessage]=useState('QR-Code wird vorbereitet …')
  const {auth,code}=invite ?? {}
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
    function failed(error:unknown) {
      if(!closed) setMessage(explanation(error))
      stop()
    }
    async function poll() {
      if (closed) return
      if(code) {
        const {pending}=await ticket!.pending()
        if(closed) return
        if(!pending) {
          setMessage('QR-Code nicht mehr aktiv. Prüfen Sie den Abgleich auf dem anderen Gerät.')
          stop()
        } else timer=setTimeout(()=>void poll().catch(failed),2000)
        return
      }
      const result=await ticket!.collect()
      if (closed) return
      if (result) {
        setMessage('Gerät wird verbunden …')
        received(result)
      } else timer=setTimeout(()=>void poll().catch(failed),1000)
    }
    async function show() {
      const qr=await import('qrcode')
      if(closed) return
      ticket=await displayQR(auth && code ? {auth,code} : undefined)
      if(closed) return stop()
      expires=setTimeout(()=>failed(new Error('qr-expired')),180000)
      await qr.toCanvas(canvas.current!,ticket.value,{scale:10,margin:4,errorCorrectionLevel:'M'})
      if(closed) return
      setMessage('')
      await poll()
    }
    void show().catch(failed)
    return stop
  },[auth,code])
  return <>
    <p>{invite ? 'Auf dem neuen Gerät „Abgleich“ öffnen und diesen QR-Code scannen.' :
      'Auf einem bereits verbundenen Gerät „QR-Code scannen“ wählen und die Freigabe bestätigen.'}</p>
    <canvas className="pairing" hidden={!!message} aria-label="QR-Code" ref={canvas}/>
    <p role="status">{message || 'Einmal gültig für drei Minuten. Nur auf Ihren eigenen Geräten verwenden.'}</p>
  </>
}

export function Scanner({scanned}:{scanned:(text:string)=>void}) {
  const video=useRef<HTMLVideoElement>(null)
  const [message,setMessage]=useState('')
  useEffect(()=>{
    const player=video.current!
    const canvas=document.createElement('canvas')
    const ctx=canvas.getContext('2d',{willReadFrequently:true})!
    let stream:MediaStream | undefined
    let timer:ReturnType<typeof setTimeout>
    let closed=false
    function stop() {
      closed=true
      clearTimeout(timer)
      stream?.getTracks().forEach(track=>track.stop())
      player.srcObject=null
    }
    function failed() {
      if(!closed) setMessage('Kamera nicht verfügbar. Erlauben Sie den Kamerazugriff oder verwenden Sie den Gerätecode.')
      stop()
    }
    async function start() {
      stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false})
      if(closed) return stop()
      player.srcObject=stream
      await player.play()
      const {default:decode}=await import('jsqr')
      function read() {
        if(closed) return
        try {
          if(player.readyState>=2 && player.videoWidth && player.videoHeight) {
            const size=Math.min(player.videoWidth,player.videoHeight)
            const width=canvas.width=canvas.height=Math.min(800,size)
            ctx.drawImage(player,(player.videoWidth-size)/2,(player.videoHeight-size)/2,size,size,0,0,width,width)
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
    <p>{message || 'Richten Sie die Kamera auf den QR-Code im Abgleich des anderen Geräts.'}</p>
    <video className="pairing" ref={video} hidden={!!message} playsInline muted autoPlay/>
  </>
}
