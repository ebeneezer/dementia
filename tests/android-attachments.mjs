// Run only after android-start.mjs has verified the disposable offline emulator.
// Exercise the Android system picker, its content URI and the actual Tauri IPC.
import {expect} from '@playwright/test'
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

const name='Dementia-Test.jpg'
const title='Dementia picker test'
let size

async function pick(page,adb) {
  const path='/sdcard/DCIM/Camera/'+name
  const source=join(tmpdir(),name)
  const jpeg=Buffer.from(await page.evaluate(()=>{
    const canvas=document.createElement('canvas')
    canvas.width=1280
    canvas.height=720
    const ctx=canvas.getContext('2d')
    for(let i=0;i<6000;i++){
      ctx.fillStyle='hsl('+i%360+',60%,50%)'
      ctx.fillRect(i*43%1280,i*31%720,24,24)
    }
    return canvas.toDataURL('image/jpeg',.76).split(',')[1]
  }),'base64')
  size=jpeg.length
  writeFileSync(source,jpeg)
  const shell=(...args)=>adb('shell',...args)
  shell('mkdir','-p','/sdcard/DCIM/Camera')
  adb('push',source,path)
  shell('am','broadcast','-a','android.intent.action.MEDIA_SCANNER_SCAN_FILE','-d','file://'+path)
  await page.waitForTimeout(1000)
  await page.locator('.attachTool button.action').click()
  await page.getByRole('menuitem',{name:/Choose Photo or Video|Foto oder Video auswählen/i}).click()
  let selected=false
  for(let i=0;i<7;i++) {
    await page.waitForTimeout(850)
    shell('uiautomator','dump','/sdcard/picker.xml')
    const xml=shell('cat','/sdcard/picker.xml')
    if(selected && xml.includes('io.github.ebeneezer.dementia')) return
    const nodes=xml.match(/<node [^>]+>/g) ?? []
    const choice=nodes.find(n=>n.includes(name)) ??
      nodes.find(n=>/resource-id="[^"]+:id\/(icon_thumbnail|item_photo|photo_thumbnail)"/.test(n)) ??
      nodes.find(n=>/content-desc="Photo taken/.test(n))
    const node=selected ? nodes.find(n=>/text="(Add|Done|Open|Select|Hinzufügen|Öffnen)( [^"]*)?"/i.test(n)) :
      choice ?? nodes.find(n=>/text="(Photos|Gallery|Files|Just once)"/.test(n))
    if(!node) {
      console.log('Picker',nodes.map(n=>n.match(/resource-id="([^"]+)"/)?.[1]).filter(Boolean).slice(-16))
      continue
    }
    const [x,y,r,b]=node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).slice(1).map(Number)
    console.log('Picker tap',node.match(/resource-id="([^"]+)"/)?.[1],x,y,r,b)
    shell('input','tap',String((x+r)>>1),String((y+b)>>1))
    if(selected) return
    if(node===choice) selected=true
  }
  throw Error('Testbild in Android-Fotoauswahl nicht gefunden')
}

export async function attachments(page,adb,afterRestart) {
  if(afterRestart) {
    await page.locator('.editor .back').click()
    await page.locator('.row').filter({hasText:title}).click()
  } else {
    await page.locator('.editor footer button').last().click()
    await page.locator('.ProseMirror').fill(title)
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await pick(page,adb)
    await expect(page.locator('.attachment,aside[role=alert]').first()).toBeVisible({timeout:15000})
    const alerts=await page.locator('aside[role=alert]').allTextContents()
    assert.equal(alerts.length,0,'Android gallery: '+alerts.join(' '))
    await expect(page.locator('.attachment canvas')).toBeVisible()
    // The gallery above is unmodified. Simulate a transient failure on
    // the final seven bytes of a separate, two-part synthetic attachment.
    await page.locator('.attachTool input').evaluate(input=>{
      const read=Blob.prototype.arrayBuffer
      const sizes=window.attachmentReads=[]
      Blob.prototype.arrayBuffer=async function() {
        if(this.size===1048576 || this.size===7) sizes.push(this.size)
        if(this.size===7) {
          if(sizes.length===2) throw new DOMException('retry','NotReadableError')
          Blob.prototype.arrayBuffer=read
        }
        return read.call(this)
      }
      const transfer=new DataTransfer()
      transfer.items.add(new File([new Uint8Array(1048583)],'Two-parts.bin',{type:'application/octet-stream'}))
      input.files=transfer.files
      input.dispatchEvent(new Event('change',{bubbles:true}))
    })
    await expect(page.locator('.attachment').nth(1).or(page.locator('aside[role=alert]')).first()).toBeVisible({timeout:15000})
    assert.deepEqual(await page.evaluate(()=>window.attachmentReads),[1048576,7,7])
    console.log('Nur den vorübergehend unlesbaren letzten Block erneut gelesen')
  }
  await expect(page.locator('.attachment canvas')).toBeVisible()
  await expect(page.locator('.attachment')).toHaveCount(2)
  await expect.poll(()=>page.evaluate(async title=>{
    const invoke=window.__TAURI_INTERNALS__.invoke
    const records=await invoke('load_records')
    const note=records.find(r=>r.kind==='document' && r.blocks[0].runs[0]?.text===title)
    const files=note?.blocks.flatMap(b=>b.runs.map(r=>r.file).filter(Boolean)) ?? []
    if(files.length!==2) return []
    const part=async(f,n)=>new Uint8Array(await invoke('read_part',{id:f.id,part:n})).length
    return [await part(files[0],0),await part(files[1],0),await part(files[1],1)]
  },title),{timeout:10000}).toEqual([size+28,1048604,35])
  assert.equal(await page.locator('aside[role=alert]').count(),0)
  console.log('Dateiauswahl, JPEG, zwei verschlüsselte Blöcke OK',afterRestart?'nach Neustart':'nach Einfügen')
}

// Test the installed WebView even on the emulator without a microphone.
// The native gallery has already run. Supply a synthetic, mis-timed WebM
// to the attachment input without launching a second system picker.
export async function checkAudio(page) {
  const {webm}=await import('./recording-fixture.mjs')
  const input=page.locator('.attachTool input')
  await input.evaluate(el=>el.addEventListener('click',e=>e.preventDefault(),{once:true}))
  await page.locator('.attachTool button.action').click()
  await page.getByRole('menuitem',{name:/Attach File|Datei anhängen/i}).click()
  await input.setInputFiles({name:'Audio.webm',mimeType:'audio/webm',buffer:webm(11_727_844)})
  await page.locator('.attachment .audioPlay').click()
  await expect(page.locator('.attachmentViewer')).toHaveCount(0)
  await page.locator('.attachmentTools').getByRole('button',{name:/Preview|Vorschau/}).click()
  const audio=page.locator('.fileDisplay audio')
  await audio.evaluate(el=>{el.preload='auto';el.load()})
  await expect.poll(()=>audio.evaluate(el=>el.duration),{timeout:10000}).toBeCloseTo(3.48,2)
  await page.locator('.attachmentViewer .fullscreenExit').click()
  await expect(page.locator('.attachmentViewer')).toHaveCount(0)
  console.log('Android installed WebView: WebM start offset removed, 3.48 s')
}
