import {expect} from '@playwright/test'
import {execFile} from 'node:child_process'
import {readdirSync,readFileSync,copyFileSync} from 'node:fs'
import {join} from 'node:path'
import {promisify} from 'node:util'
import assert from 'node:assert/strict'
import {action,menu,note,rows,write} from './desktop.ts'
import {startBucket,configure,connected} from './s3.ts'

const password='Testarchiv Windows 45'
const path=name=>join(process.env.RUNNER_TEMP,name)
const image=readFileSync('public/192x192.png')
const archive='test.dementia'
const attach=async(page,name)=>{
  await action(page,'Anhängen').click()
  await page.getByRole('menuitem',{name,exact:true}).click()
}
export async function saveDialog(pid,name) {
  await promisify(execFile)('pwsh',['-NoProfile','-File','scripts/windows-dialog.ps1',String(pid),name],{timeout:25000})
  if(name==='cancel') return
  const proposed={
    'note.md':/^Test_ Reise_[.]md$/,
    'note.pdf':/^Test_ Reise_[.]pdf$/,
    'test.dementia':/^Dementia-\d{4}-\d{2}-\d{2}[.]dementia$/,
    'original.png':/^192x192[.]png$/
  }[name]
  // The dialog starts in the application's working directory on this
  // disposable runner. Assert the real filename and preserve the backup.
  const saved=()=>readdirSync('.').find(file=>proposed.test(file))
  await expect.poll(saved,{timeout:10000}).toBeTruthy()
  const file=saved()
  console.log('Gespeichert',file)
  if(name===archive || name==='original.png') copyFileSync(file,path(name))
  return readFileSync(file)
}

export async function media(page,save) {
  await write(page,'Papierkorb-Test')
  await menu(page,rows(page),'In den Papierkorb')
  await write(page,'Test: Reise?')
  const chooser=page.waitForEvent('filechooser')
  await attach(page,'Datei anhängen')
  await (await chooser).setFiles('public/192x192.png')
  await expect(page.locator('.attachment canvas')).toBeVisible()
  await action(page,'Listenoptionen').click()
  await expect(action(page,'Sicherung erstellen …')).toBeDisabled()
  await page.locator('.notes .scrim').click({position:{x:1,y:1}})
  const exportAs=async (format,name)=>{
    await action(page,'Notizoptionen').click()
    await page.getByRole('menuitem',{name:'Als '+format+' exportieren'}).click()
    return save(name)
  }
  await exportAs('Markdown','cancel')
  await expect(note(page)).toBeFocused()
  assert((await exportAs('Markdown','note.md')).toString().includes(image.toString('base64')))
  assert((await exportAs('PDF','note.pdf')).subarray(0,5).toString()==='%PDF-')
  console.log('Dateiauswahl, Abbruch, Markdown und PDF über den Windows-Dateidialog OK')

  const s3=await startBucket()
  try {
    // Match the release CSP. Playwright forwards only this reserved test
    // hostname to the per-run S3 fixture and never contacts a public service.
    const host='https://windows-test.invalid'
    await page.route(host+'/**',async route=>{
      const response=await route.fetch({url:s3.endpoint+route.request().url().slice(host.length)})
      await route.fulfill({response})
    })
    await configure(page,host)
    await action(page,'Fertig').click()
    await connected(page)
    await action(page,'Listenoptionen').click()
    await action(page,'Sicherung erstellen …').click()
    await page.getByLabel('Passwort',{exact:true}).fill(password)
    await page.getByLabel('Passwort wiederholen').fill(password)
    await page.context().setOffline(true)
    await expect(action(page,'Sichern')).toBeDisabled()
    await page.context().setOffline(false)
    await expect(action(page,'Sichern')).toBeEnabled({timeout:15000})
    await action(page,'Sichern').click()
    const bytes=await save(archive)
    assert.equal(bytes.subarray(0,8).toString(),'DMNT0001')
    assert(!bytes.includes('Papierkorb-Test'))
    await expect(page.locator('.backup')).toHaveCount(0)
    console.log('Abgleich mit lokalem S3-Test, Sperre und verschlüsselte Sicherung OK')
  } finally {
    s3.server.close()
    s3.server.closeAllConnections()
  }
}

export async function restore(page,save) {
  await action(page,'Listenoptionen').click()
  await action(page,'Sicherung wiederherstellen …').click()
  await page.locator('.backup input[type=file]').setInputFiles(path(archive))
  await page.getByLabel('Passwort',{exact:true}).fill(password)
  await action(page,'Prüfen').click()
  await expect(page.locator('.backup')).toContainText('2 Notizen · 1 Original')
  await action(page,'Wiederherstellen').click()
  await expect(rows(page)).toHaveCount(1)
  await expect(note(page)).toContainText('Test: Reise?')
  await page.locator('.editor .shareIcon').click()
  const share=page.locator('.shareDialog')
  await expect(share).toBeVisible()
  await share.getByRole('button',{name:'Schließen',exact:true}).click()
  await page.locator('.attachment').click()
  // WebView2 can only choose between Share and Save once the file has loaded.
  const tools=page.locator('.viewerTools')
  const shareFile=tools.getByRole('button',{name:'Teilen',exact:true})
  const saveFile=tools.getByRole('button',{name:'Original sichern',exact:true})
  await expect(shareFile.or(saveFile)).toBeEnabled()
  if(await shareFile.isVisible()){
    await shareFile.click()
    await action(page,'Auf Gerät sichern').click()
  } else await saveFile.click()
  assert(image.equals(await save('original.png')))
  await action(page,'Fertig').click()
  await page.locator('.trash').click()
  await expect(rows(page)).toContainText('Papierkorb-Test')
  await page.locator('.folders .folder').first().click()
  await write(page,'Anlage')
  assert(image.equals(readFileSync(path('original.png'))))
  await page.keyboard.insertText('LinksRechts')
  for(let i=0;i<6;i++) await page.keyboard.press('ArrowLeft')
  const target=await page.locator('.page time').boundingBox()
  const cdp=await page.context().newCDPSession(page)
  const data={items:[],files:[path('original.png')],dragOperationsMask:1}
  for(const type of ['dragEnter','dragOver','drop'])
    await cdp.send('Input.dispatchDragEvent',{type,data,x:target.x+2,y:target.y+2})
  await cdp.detach()
  await expect(page.locator('.attachment canvas')).toBeVisible()
  const inserted=note(page).locator('.attachment')
  await expect(inserted).toHaveCount(1)
  assert.deepEqual(await inserted.evaluate(el=>[el.previousSibling?.textContent,el.nextSibling?.textContent]),['Links','Rechts'])
  console.log('Datei am Datum abgelegt und am Textcursor eingefügt')
  console.log('Leeres Profil, Original bytegleich und Papierkorb wiederhergestellt')
}

export async function capture(page) {
  await write(page,'Kamera')
  await action(page,'Tabelle einfügen').click()
  await page.keyboard.insertText('LinksRechts')
  await page.keyboard.press('Home')
  for(let i=0;i<5;i++) await page.keyboard.press('ArrowRight')
  const cell=note(page).locator('td').first()
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{
      async getUserMedia(){throw new DOMException('Denied','NotAllowedError')}
    }})
  })
  await attach(page,'Foto aufnehmen')
  await expect(page.locator('.capture [role=alert]')).toBeVisible()
  await action(page,'Abbrechen').click()
  await expect(note(page)).toBeFocused()
  await expect(cell).toHaveText('LinksRechts')
  await page.evaluate(()=>{
    const record=MediaRecorder.prototype.start
    MediaRecorder.prototype.start=function(ms){
      this.addEventListener('dataavailable',e=>{if(e.data.size) document.body.dataset.encoded='yes'})
      record.call(this,ms)
    }
    navigator.mediaDevices.getUserMedia=async({video,audio})=>{
      const stream=new MediaStream()
      if(video){
        const canvas=document.createElement('canvas')
        canvas.width=640
        canvas.height=480
        const ctx=canvas.getContext('2d')
        stream.addTrack(canvas.captureStream(10).getVideoTracks()[0])
        const interval=setInterval(()=>{
          ctx.fillStyle='white'
          ctx.fillRect(0,0,640,480)
          ctx.fillStyle='black'
          ctx.font='44px Arial'
          ctx.fillText('Berlin Hamburg',100,150)
          if(!stream.active) clearInterval(interval)
        },80)
      }
      if(audio){
        const context=new AudioContext()
        await context.resume()
        const sink=context.createMediaStreamDestination()
        const oscillator=context.createOscillator()
        oscillator.connect(sink)
        oscillator.start()
        stream.addTrack(sink.stream.getAudioTracks()[0])
        stream.addEventListener('inactive',()=>void context.close())
      }
      return stream
    }
  })
  await attach(page,'Foto aufnehmen')
  await action(page,'Auslösen').click()
  await action(page,'Einfügen').click()
  await expect(cell.locator('.attachment.photo canvas')).toBeVisible()
  assert.deepEqual(await cell.locator('.attachment').evaluate(el=>[el.previousSibling?.textContent,el.nextSibling?.textContent]),['Links','Rechts'])
  await attach(page,'Video aufnehmen')
  await action(page,'Aufnahme starten').click()
  await expect(page.locator('body')).toHaveAttribute('data-encoded','yes',{timeout:15000})
  await action(page,'Aufnahme beenden').click()
  await action(page,'Einfügen').click()
  const poster=cell.locator('.attachment.video canvas')
  await expect(poster).toHaveJSProperty('width',640,{timeout:10000})
  assert(await poster.evaluate(canvas=>canvas.getContext('2d').getImageData(5,5,1,1).data[0]>200),'Video poster is blank')
  await attach(page,'Audio aufnehmen')
  await action(page,'Abbrechen').click()
  await expect(note(page)).toBeFocused()
  await attach(page,'Audio aufnehmen')
  await page.waitForTimeout(800)
  await action(page,'Aufnahme beenden').click()
  await expect(cell.locator('.attachment')).toHaveCount(3)
  console.log('WebView2 mit synthetischem Bild und Ton, Abbruch und Tabellenzelle OK')
}

export async function ocr(page,offline) {
  const wait=page.getByLabel('Erkannter Text')
  if(!offline) await write(page,'Drucktext')
  else await expect(note(page)).toContainText('LinksBerlin 42Rechts')
  await page.evaluate(()=>Object.defineProperty(navigator,'mediaDevices',{value:{
    async getUserMedia(){throw new DOMException('Denied','NotAllowedError')}
  }}))
  if(!offline) {
    await page.keyboard.insertText('LinksRechts')
    for(let i=0;i<6;i++) await page.keyboard.press('ArrowLeft')
  }
  let requests=0
  await page.route('https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/4.1.0/*.traineddata',async route=>{
    requests++
    if(offline) return route.abort()
    await route.fulfill({response:await route.fetch()})
  })
  await attach(page,'Text scannen')
  const base64=await page.evaluate(()=>{
    const canvas=document.createElement('canvas')
    canvas.width=900
    canvas.height=520
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='white'
    ctx.fillRect(0,0,900,520)
    ctx.fillStyle='black'
    ctx.font='44px Arial'
    ctx.fillText('Berlin Hamburg',160,240)
    return canvas.toDataURL().split(',')[1]
  })
  await page.locator('.capture input').setInputFiles({name:'Text.png',mimeType:'image/png',buffer:Buffer.from(base64,'base64')})
  await action(page,'Text erkennen').click()
  await expect(wait).toHaveValue(/Berlin Hamburg/,{timeout:50000})
  assert.equal(requests,offline?0:4)
  if(offline) await action(page,'Abbrechen').click()
  else {
    await wait.fill('Berlin 42')
    await action(page,'Einfügen').click()
  }
  await expect(note(page)).toContainText('LinksBerlin 42Rechts')
  await expect(page.locator('.attachment')).toHaveCount(0)
  console.log('Lokale Texterkennung OK, Modellabrufe:',requests)
}
