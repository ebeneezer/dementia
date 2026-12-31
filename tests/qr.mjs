import {expect} from '@playwright/test'

// Send the rendered QR pixels through the real decoder. Use a canvas video
// stream in Chromium and a synthetic video frame on camera-less GTK WebKit.
export async function scan(p,source) {
  const view=source.locator('canvas.pairing')
  await expect(view).toBeVisible()
  // Capture what fits on screen, not the underlying high-resolution bitmap.
  const pixels='data:image/png;base64,'+(await view.screenshot()).toString('base64')
  return scanPixels(p,pixels)
}

export async function scanPixels(p,pixels) {
  await p.evaluate(async ({url,synthetic})=>{
    const img=new Image()
    img.src=url
    await img.decode()
    const c=document.createElement('canvas')
    c.width=c.height=img.width
    const draw=()=>c.getContext('2d').drawImage(img,0,0)
    draw()
    window.ended=false
    const devices=navigator.mediaDevices ?? {}
    if(!navigator.mediaDevices) Object.defineProperty(navigator,'mediaDevices',{value:devices})
    devices.getUserMedia=async()=>{
      if(!synthetic && c.captureStream) {
        const stream=c.captureStream(10)
        const track=stream.getVideoTracks()[0]
        const timer=setInterval(()=>{
          draw()
          if(track.readyState==='ended') {window.ended=true;clearInterval(timer)}
        },80)
        return stream
      }
      window.frame=c
      const proto=HTMLVideoElement.prototype
      if(!window.syntheticFrame) {
        const original=CanvasRenderingContext2D.prototype.drawImage
        CanvasRenderingContext2D.prototype.drawImage=function(image,...rest) {
          return original.call(this,image instanceof HTMLVideoElement?window.frame:image,...rest)
        }
        Object.defineProperties(proto,{
          videoWidth:{get:()=>window.frame.width},videoHeight:{get:()=>window.frame.height},
          readyState:{get:()=>4},srcObject:{set:()=>{}},play:{value:async()=>{}}
        })
        window.syntheticFrame=true
      }
      return {getTracks:()=>[{stop(){window.ended=true}}]}
    }
  },{url:pixels,synthetic:!!process.env.WEBKIT})
  await p.getByRole('button',{name:'Code scannen',exact:true}).click()
  await p.waitForFunction(()=>window.ended)
}
