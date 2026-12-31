// Exercise the packaged WebView, CSP, WASM and local model cache. The phone
// remains offline. Only public language files cross from the CI host.
import {expect} from '@playwright/test'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'

export async function scan(page,offline,checkRetry=false) {
  const downloaded=new Set()
  await page.exposeFunction('testLanguage',url=>{
    const match=/^https:\/\/raw\.githubusercontent\.com\/tesseract-ocr\/tessdata_fast\/4\.1\.0\/(deu|eng|fra|spa)\.traineddata$/.exec(url)
    assert(match && !offline,'Unexpected model request')
    downloaded.add(match[1])
    return execFileSync('curl',['-fsSL','--retry','2','--max-time','20',url],{maxBuffer:5e6}).toString('base64')
  })
  await page.evaluate(()=>{
    const request=window.fetch
    window.fetch=async(url,options)=>{
      if(!String(url).startsWith('https://raw.githubusercontent.com/')) return request(url,options)
      if(options?.body || options?.method) throw Error('Download only')
      const data=await window.testLanguage(String(url))
      return new Response(Uint8Array.from(atob(data),c=>c.charCodeAt(0)))
    }
  })
  const menu=async name=>{
    await page.locator('.attachTool button.action').click()
    await page.getByRole('menuitem',{name}).click()
  }
  const dialog=page.locator('dialog.capture')
  const cancel=async()=>{
    await dialog.getByRole('button',{name:/Cancel|Abbrechen/}).click()
    await expect(dialog).toHaveCount(0)
  }
  if(!offline) {
    if(checkRetry) {
      // Stall only the first request. The retry must use the emulator's
      // actual camera and produce a preview in this same dialog.
      await page.evaluate(()=>{
        const devices=navigator.mediaDevices
        devices.getUserMedia=()=>{
          delete devices.getUserMedia
          return new Promise(()=>{})
        }
      })
    }
    await menu(/Take Photo|Foto aufnehmen/)
    if(checkRetry) {
      await expect(dialog.getByRole('status')).toBeVisible()
      await expect(dialog.getByRole('alert')).toContainText(/not responding|antwortet nicht/,{timeout:22000})
      await dialog.getByRole('button',{name:/Try Again|Erneut versuchen/}).click()
    }
    const shutter=dialog.locator('.shutter')
    await expect(dialog.locator('.shutter:enabled,[role=alert]')).toBeVisible({timeout:15000})
    if(checkRetry) await expect(shutter).toBeEnabled()
    if(await shutter.isVisible() && await shutter.isEnabled()) {
      const camera=await dialog.locator('video').evaluateHandle(video=>video.srcObject)
      await shutter.click()
      await expect(dialog.getByRole('img',{name:/Review Image|Bild prüfen/})).toBeVisible()
      await expect(dialog.getByRole('button',{name:/Insert|Einfügen/})).toBeEnabled()
      await expect(dialog.getByRole('button',{name:/Retake|Neu aufnehmen/})).toBeEnabled()
      await expect.poll(()=>camera.evaluate(stream=>stream.active)).toBe(false)
      await camera.dispose()
      console.log('Emulatorkamera und Fotovorschau OK',checkRetry?'nach hängendem Kamerastart':'')
    } else console.log('Kamera im Emulator nicht verfügbar')
    await cancel()
  }
  await menu(/Scan Text|Text scannen/)
  await dialog.locator('input[type=file]').evaluate(async input=>{
    const c=document.createElement('canvas')
    c.width=800
    c.height=380
    const ctx=c.getContext('2d')
    ctx.fillStyle='white'
    ctx.fillRect(0,0,c.width,c.height)
    ctx.font='48px sans-serif'
    ctx.fillStyle='black'
    ctx.fillText('Berlin Hamburg',100,125)
    ctx.fillText('London Paris',100,230)
    const files=new DataTransfer()
    files.items.add(new File([await new Promise(r=>c.toBlob(r))],'Sample.png',{type:'image/png'}))
    input.files=files.files
    input.dispatchEvent(new Event('change',{bubbles:true}))
  })
  await dialog.getByRole('button',{name:/Recognize Text|Text erkennen/}).click()
  await expect(dialog.locator('textarea,[role=alert]')).toBeVisible({timeout:45000})
  const error=await dialog.locator('[role=alert]').allTextContents()
  assert(!error.length,error.join(' '))
  await expect(dialog.locator('textarea')).toHaveValue(/Berlin Hamburg[\s\S]*London Paris/)
  assert.equal(downloaded.size,offline?0:4)
  console.log(offline?'OCR nach Kaltstart ohne Download OK':'OCR mit vier Sprachmodellen OK')
  await cancel()
}
