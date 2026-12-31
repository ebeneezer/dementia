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
    // Diagnostics for synthetic files only. No user filenames or content.
    await page.evaluate(()=>{
      const stats=window.attachmentTest=[]
      const read=Blob.prototype.arrayBuffer
      Blob.prototype.arrayBuffer=async function() {
        try {
          const value=await read.call(this)
          stats.push(['blob',this.size,value.byteLength])
          return value
        } catch(e) {stats.push(['blob-error',e.name]);throw e}
      }
      const api=window.__TAURI_INTERNALS__
      const invoke=api.invoke
      if(Object.getOwnPropertyDescriptor(api,'invoke')?.writable) {
        api.invoke=async function(cmd,args,...rest) {
          if(cmd!=='write_part') return invoke.call(api,cmd,args,...rest)
          try {
            const result=await invoke.call(api,cmd,args,...rest)
            stats.push(['write',args.part,args.data.length])
            return result
          } catch(e) {stats.push(['write-error',String(e).slice(0,80)]);throw e}
        }
      }
      try {String.fromCharCode(...new Uint8Array(32768));stats.push('base64 OK')}
      catch(e) {stats.push(['base64',e.name])}
      document.addEventListener('change',event=>{
        if(event.target.files) stats.push(['selected',event.target.files[0]?.size])
      },true)
    })
    console.log('Preflight',await page.evaluate(()=>window.attachmentTest))
    await pick(page,adb)
    await expect(page.locator('.attachment,aside[role=alert]').first()).toBeVisible({timeout:15000})
    console.log('Picker result',await page.evaluate(()=>window.attachmentTest),await page.locator('aside[role=alert]').allTextContents())
    await expect(page.locator('.attachment canvas')).toBeVisible()
    await page.locator('.attachTool input').evaluate(input=>{
      const transfer=new DataTransfer()
      transfer.items.add(new File([new Uint8Array(1048583)],'Two-parts.bin',{type:'application/octet-stream'}))
      input.files=transfer.files
      input.dispatchEvent(new Event('change',{bubbles:true}))
    })
    await expect(page.locator('.attachment').nth(1).or(page.locator('aside[role=alert]')).first()).toBeVisible({timeout:15000})
    console.log('Chunk result',await page.evaluate(()=>window.attachmentTest),await page.locator('aside[role=alert]').allTextContents())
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
