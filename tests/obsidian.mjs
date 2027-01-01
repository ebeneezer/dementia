// Real Obsidian Importer, public converter fixtures from the pinned package.
// All stores and source folders are private to the test process.
import {chromium,webkit,devices,expect} from '@playwright/test'
import {preview} from 'vite'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {native} from './native.mjs'
import assert from 'node:assert/strict'

const root=mkdtempSync(join(tmpdir(),'dementia-importer-'))
const vault=join(root,'Archiv'),notes=join(vault,'Arbeit')
mkdirSync(notes,{recursive:true})
const image=readFileSync('public/192x192.png')
writeFileSync(join(notes,'Probe.png'),image)
writeFileSync(join(notes,'Termin.md'),'# Gespräch\n- [x] **Fertig**\n\n![[Probe.png]]\n\n[[Aufgaben]]\n\n<script>window.unsafe=1</script>\n\n![Fehlt](https://unsafe.invalid/s.png)')
writeFileSync(join(notes,'Aufgaben.md'),'|Thema|Wann|\n|---|---|\n|Rechnung|Montag|')
mkdirSync(join(vault,'.obsidian'))
writeFileSync(join(vault,'.obsidian','secret.md'),'ignored')
const fixture=name=>'node_modules/obsidian-importer/tests/'+name
const inputs=[
  ['evernote','evernote/image-size.enex',1],['keep','keep/notes/Rich checklist note.json',1],
  ['html','html/tables.html',1],['csv','csv/sample.csv',5],['notion','notion/notion-testspace.zip',4],
  ['bear','bear/backup.bear2bk',6],['textbundle','textbundle/example.textpack',1],
  ['apple-journal','journal/entry-complex-metadata.html',1],
  ['samsung-notes','samsung-notes/01-basic-formatting.sdocx',1],
  ['roam-json','roam/small-test-graph.json',1],['tomboy','tomboy/2769c249-6cbb-4263-ae03-7c0a5be89ac1.note',1]
]
const graph=join(root,'Graph')
mkdirSync(join(graph,'pages'),{recursive:true})
writeFileSync(join(graph,'pages','Test.md'),'- Projekt\n  - TODO Entwurf')
const apple=process.env.APPLE_FIXTURE?JSON.parse(execFileSync('cargo',['run','--quiet','--locked','-p','dementia-apple-notes','--example','fixture'])):null
const server=await preview({configFile:false,build:{outDir:process.env.DEMENTIA_TEST_DIST||'dist'},
  preview:{host:'localhost',port:4191,strictPort:true}})
const base='http://localhost:4191/'
async function test(kind) {
  const mac=kind==='Mac',desktop=mac||kind==='Win',nativeUI=kind!=='Web'
  const profile={Android:'Pixel 7',iPhone:'iPhone 13',iPad:'iPad Pro 11'}[kind]
  const browser=mac||kind.startsWith('i')?await webkit.launch({executablePath:process.env.WEBKIT_EXECUTABLE||undefined}):await chromium.launch()
  const p=await browser.newPage({...devices[profile],locale:'de-DE'})
  const errors=[],outside=[],calls=[]
  const button=name=>p.getByRole('button',{name,exact:true})
  const dialog=p.locator('dialog.oneNote')
  const records=()=>p.evaluate(()=>window.nativeInvoke('load_records'))
  p.setDefaultTimeout(8500)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',req=>{if(/^https?:/.test(req.url())&&!req.url().startsWith(base)) outside.push(req.url())})
  if(nativeUI) {
    await native(p,{localOnly:true})
    if(desktop) await p.addInitScript(platform=>Object.defineProperty(navigator,'platform',{value:platform}),mac?'MacIntel':'Win32')
    if(kind==='Android') await p.addInitScript(()=>{
      window.DementiaFiles={postMessage:s=>{
        if(JSON.parse(s).op==='locale') queueMicrotask(()=>window.DementiaFiles.onmessage({data:'{"languages":["de-DE"]}'}))
      }}
    })
  } else await p.addInitScript(()=>localStorage.setItem('dementia.localOnly','1'))
  if(mac && apple) {
    await p.exposeFunction('appleCommand',(cmd,args)=>{
      calls.push(cmd)
      if(cmd==='apple_notes_open') return apple.book
      if(cmd==='apple_notes_content') return apple.content[args.id]
      if(cmd==='apple_notes_resource') return apple.resources[args.index]
      if(cmd!=='apple_notes_close') throw Error(cmd)
    })
    await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
      const bridge=window.__TAURI_INTERNALS__,invoke=bridge.invoke
      bridge.invoke=async(cmd,args)=>{
        if(!cmd.startsWith('apple_notes_')) return invoke(cmd,args)
        const value=await window.appleCommand(cmd,args)
        return cmd==='apple_notes_resource'?new Uint8Array(value).buffer:value
      }
    }))
  }
  async function select(id) {
    if(profile && await p.locator('.editor header .back').isVisible()) await p.locator('.editor header .back').click()
    if(profile && !await button('Listenoptionen').isVisible()) await p.locator('.folder').first().click()
    await button('Listenoptionen').click()
    await button('Notizen importieren …').click()
    await expect(dialog.locator('option[value=apple]')).toHaveCount(mac?1:0)
    await p.getByRole('combobox',{name:'Quelle'}).selectOption(id)
    await expect(button('Bei Microsoft anmelden')).toHaveCount(0)
  }
  async function open(id,files,folder=false) {
    await select(id)
    const chosen=p.waitForEvent('filechooser')
    await dialog.getByRole('button',{name:folder?/Ordner öffnen/:/Dateien öffnen/}).click()
    const chooser=await chosen
    await chooser.setFiles(files)
  }
  async function complete(count) {
    await button('Importieren').click()
    await expect(dialog).toContainText('Übernommen '+count,{timeout:15000})
    await button('Fertig').click()
  }
  try {
    await p.goto(base)
    await expect(p.locator('.folder').first()).toBeAttached()
    if(!nativeUI) {
      await p.evaluate(async()=>{await navigator.serviceWorker.ready})
      await p.reload()
      await p.context().setOffline(true)
    }
    await open('evernote',fixture(inputs[0][1]))
    await expect(dialog).toContainText('dot.png')
    await expect(p.getByLabel('Ordnername')).toHaveValue('Evernote')
    await p.getByLabel('Ordnername').fill('Meine Kopie')
    await complete(1)
    await open('evernote',fixture(inputs[0][1]))
    await expect(dialog).toContainText('Übersprungen 1')
    await expect(p.getByLabel('Zielordner').locator('option:checked')).toHaveText('Meine Kopie')
    await button('Fertig').click()
    if(mac&&apple) {
      await select('apple')
      await button('Apple Notizen öffnen …').click()
      await expect(dialog).toContainText('Hello')
      await expect(dialog).toContainText('fixture.pdf')
      await expect(dialog).toContainText('Gesperrte Notizen übersprungen · 1')
      assert(!calls.includes('apple_notes_resource'))
      await complete(1)
      assert(calls.includes('apple_notes_resource'))
      await select('apple')
      await button('Apple Notizen öffnen …').click()
      await expect(dialog).toContainText('Übersprungen 1')
      assert.equal(calls.filter(s=>s==='apple_notes_content').length,1)
      await button('Fertig').click()
    }
    if(profile) {
      await open('markdown',[join(notes,'Termin.md'),join(notes,'Aufgaben.md'),join(notes,'Probe.png')])
      await expect(dialog).toContainText('2 Notizen')
      await expect(dialog).toContainText('Probe.png')
      assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
      await complete(2)
    } else if(!mac) {
      await open('markdown',vault,true)
      await expect(dialog).toContainText('2 Notizen')
      await expect(dialog).toContainText('Probe.png')
      await expect(dialog).toContainText('Fertig')
      await expect(dialog).not.toContainText('secret')
      await complete(2)
      if(desktop) {
        const items=await records()
        const note=items.find(n=>n.blocks?.[0]?.runs[0]?.text==='Termin')
        assert(note.blocks.some(b=>b.checked && b.runs.some(run=>run.marks.includes('bold'))))
        assert(note.blocks.some(b=>b.runs?.some(run=>run.file?.size===image.length)))
        assert(items.some(n=>n.blocks?.some(b=>b.kind==='table')))
      }
      await open('logseq',graph,true)
      await expect(dialog).toContainText('Projekt')
      await complete(1)
    }
    if(desktop) for(const [id,path,count] of inputs.slice(1)) {
      await open(id,fixture(path))
      if(id==='csv') await expect(dialog).toContainText('Category')
      if(id==='keep') await expect(dialog).toContainText('#Keep/Label/Rich')
      await complete(count)
    }
    assert.equal(await p.evaluate(()=>window.unsafe),undefined)
    assert.deepEqual(errors,[])
    assert.deepEqual(outside,[])
    console.log(kind,'Obsidian import OK',calls)
  } catch(e) {
    console.error(kind,(await p.locator('body').innerText()).slice(-800),errors,outside,calls)
    throw e
  } finally {await browser.close()}
}
try {
  for(const kind of process.argv.length>2?process.argv.slice(2):['Web','Win','Mac','Android','iPhone','iPad']) await test(kind)
} finally {
  server.httpServer.close()
  rmSync(root,{recursive:true,force:true})
}
