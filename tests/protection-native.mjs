// The disk store and record codec are real. Native user verification is
// replaced at the IPC boundary so this never touches an actual OS keychain.
import {pbkdf2Sync} from 'node:crypto'
import {native} from './native.mjs'
import {chromium,expect} from '@playwright/test'
import {preview} from 'vite'
import assert from 'node:assert/strict'
const app=await preview({configFile:false,build:{outDir:process.env.DEMENTIA_TEST_DIST||'dist'},
  preview:{host:'localhost',port:4195,strictPort:true}})
const browser=await chromium.launch()
const password='Mein Test 7848! Äü.'
try {
  for(const [platform,method] of [['Android','Biometrie'],['Win32','Windows Hello'],['MacIntel','Touch ID'],['iPhone','Face ID']]) {
    const p=await browser.newPage({locale:'de-DE'})
    await p.addInitScript(platform=>{
      Object.defineProperty(navigator,'platform',{value:platform})
      if(platform==='Android') {
        window.DementiaFiles={postMessage:s=>{
          if(JSON.parse(s).op==='locale') queueMicrotask(()=>window.DementiaFiles.onmessage({data:'{"languages":["de-DE"]}'}))
        }}
        window.DementiaBiometry={postMessage:async s=>{
          const request=JSON.parse(s)
          const result=await window.nativeInvoke('biometric',request)
          window.DementiaBiometry.onmessage({data:JSON.stringify({result,token:request.token})})
        }}
      }
    },platform)
    const button=name=>p.getByRole('button',{name,exact:true})
    const row=p.locator('.row')
    const editor=p.locator('.ProseMirror')
    const option=async name=>{
      await row.click({button:'right'})
      await p.getByRole('menuitem',{name,exact:true}).click()
    }
    const field=p.getByLabel('Passwort',{exact:true})
    const check=p.getByRole('checkbox',{name:method+' auf diesem Gerät',exact:true})
    async function toggle(expected) {
      await button('Listenoptionen').click()
      await expect(check).toBeChecked({checked:expected})
      await check.click()
      await expect(check).toHaveCount(0)
    }
    const dialog=p.locator('dialog.lockDialog')
    const enter=async value=>{
      await field.fill(value)
      await field.press('Enter')
    }
    let available=false,cancel=false,cancelSave=false,reads=0,waitForRead
    const keys=new Map(),saved=[],calls=[],prompts=[]
    const device=await native(p,{localOnly:true,biometryKind:method,
      observe(cmd,args) {
        if(cmd==='replace_records') saved.push(...args.entries)
        if(cmd==='save_record' && saved.length) saved.push(args.record)
      },
      async biometric({action,salt,data,reason,fallback,caption}) {
        calls.push(action)
        if(action==='read' || action==='save') prompts.push({reason,fallback,caption})
        if(action==='status') return !available?'':keys.has(salt)?'saved':'available'
        if(action==='save' && !cancelSave) {keys.set(salt,data);return 'ok'}
        if(action==='read') {
          reads++
          if(waitForRead) await waitForRead
          if(!cancel) return keys.get(salt)??''
        }
        if(action==='delete') {keys.delete(salt);return 'ok'}
        return ''
      }})
    await p.goto('http://localhost:4195')
    await button('Neue Notiz').click()
    await p.keyboard.insertText('Vertrag 234')
    // No hardware while the switch is on must never open manual entry.
    await option('Sperren')
    await expect(p.getByRole('alert')).toContainText('Systemfreigabe nicht verfügbar')
    await expect(field).toHaveCount(0)
    await button('OK').click()
    await toggle(true)
    await option('Sperren')
    await expect(field).toHaveAttribute('autocomplete','off')
    await expect(dialog.locator('form,input[name]')).toHaveCount(0)
    await field.fill(password)
    await p.getByLabel('Passwort wiederholen').fill(password)
    await button('Sperren').click()
    await expect(row.locator('.lockIcon')).toHaveAttribute('data-state','closed')
    await expect(row).toContainText('Vertrag 234')
    await p.reload()
    await row.click()
    await expect(field).toBeVisible()
    await expect(check).toHaveCount(0)
    await enter('falsch')
    await expect(dialog.getByRole('alert')).toContainText('Falsches Passwort')
    await enter(password)
    await expect(editor).toContainText('Vertrag')
    await option('Jetzt sperren')
    available=true
    await toggle(false)
    await row.click()
    await expect(p.getByRole('alert')).toContainText('Kein Schlüssel')
    await expect(field).toHaveCount(0)
    await expect(editor).toHaveCount(0)
    await button('OK').click()

    // Simulate an existing per-item credential from a previous installation.
    const {salt}=saved.at(-1).protection
    keys.set(salt,pbkdf2Sync(password,'dementia/protection/1/'+salt,600000,32,'sha256').toString('base64'))
    await p.reload()
    await row.click()
    await expect(editor).toContainText('Vertrag')
    await editor.click()
    await p.keyboard.press('Control+End')
    await p.keyboard.insertText(' Anhang')
    await option('Jetzt sperren')
    cancel=true
    await row.click()
    await expect.poll(()=>reads).toBe(2)
    await expect(dialog).toHaveCount(0)
    await expect(field).toHaveCount(0)
    await expect(editor).toHaveCount(0)
    await expect(p.getByRole('alert')).toHaveCount(0)
    await p.reload()
    cancel=false
    let finish
    waitForRead=new Promise(r=>finish=r)
    await row.click()
    await expect.poll(()=>reads).toBe(3)
    assert.equal(prompts.at(-1).reason,'Entsperren')
    if(platform==='Android') assert.equal(prompts.at(-1).fallback,'Abbrechen')
    if(platform==='MacIntel') assert.equal(prompts.at(-1).caption,'Touch ID um zu entsperren')
    await expect(field).toHaveCount(0)
    await expect(dialog.locator('button')).toHaveCount(0)
    finish()
    await expect(editor).toContainText('Vertrag 234 Anhang')
    assert(saved.length>=2 && saved.every(e=>e.version===4 && keys.has(e.protection.salt) && !e.blocks.length))
    assert.equal(saved.at(-1).protection.title,'Vertrag 234 Anhang')
    const withoutTitles=JSON.stringify(saved,(k,v)=>k==='title'?undefined:v)
    for(const text of ['Vertrag','Anhang',...keys.values(),password]) assert(!withoutTitles.includes(text))
    await option('Sperre entfernen …')
    await expect(dialog).toHaveCount(0)
    await expect.poll(()=>keys.size).toBe(0)
    // Declining first setup, including the Apple verification read, leaves no slot.
    if(platform==='MacIntel'||platform==='iPhone') cancel=true
    else cancelSave=true
    await option('Sperren')
    await expect(dialog).toHaveCount(0)
    await expect(field).toHaveCount(0)
    await expect(editor).toContainText('Vertrag')
    assert.equal(keys.size,0)
    cancelSave=cancel=false
    await option('Sperren')
    await expect(row.locator('.lockIcon')).toHaveAttribute('data-state','closed')
    await expect(row).toContainText('Vertrag 234')
    await expect(dialog).toHaveCount(0)
    await row.click()
    await expect(editor).toContainText('Vertrag')
    await option('Sperrcode anzeigen')
    await expect(dialog.locator('code')).toBeVisible()
    await expect(field).toHaveCount(0)
    const code=await dialog.locator('code').innerText()
    assert.match(code,/^[A-F0-9]{4}(-[A-F0-9]{4}){7}$/)
    if(process.env.DEMENTIA_SCREEN && platform==='Android') {
      await p.setViewportSize({width:360,height:720})
      await p.screenshot({path:process.env.DEMENTIA_SCREEN+'/setup.png'})
      await p.setViewportSize({width:1180,height:760})
    }
    await p.mouse.click(2,2)
    await option('Jetzt sperren')
    await expect(row.locator('.lockIcon')).toHaveAttribute('data-state','closed')
    await expect(row).toContainText('Vertrag 234')
    // Switching off applies across notes and folders and survives a restart.
    await toggle(true)
    const callsBefore=calls.length
    await p.reload()
    await row.click()
    await enter(code)
    await expect(editor).toContainText('Vertrag')
    await option('Sperre entfernen …')
    await expect(field).toBeVisible()
    await p.mouse.click(2,2)
    await option('Jetzt sperren')
    await button('Listenoptionen').click()
    await expect(check).not.toBeChecked()
    await button('Ordner sperren').click()
    await expect(field).toBeVisible()
    await expect(dialog.getByLabel('Passwort wiederholen')).toBeVisible()
    await p.mouse.click(2,2)
    assert.equal(calls.length,callsBefore)
    assert.equal(keys.size,1)
    await toggle(false)
    await p.reload()
    await row.click()
    await expect(editor).toContainText('Vertrag')
    await option('Sperre entfernen …')
    await expect(dialog).toHaveCount(0)
    assert.equal(keys.size,1)
    await option('Sperren')
    await expect(row.locator('.lockIcon')).toHaveAttribute('data-state','closed')
    await expect(row).toContainText('Vertrag 234')
    await expect(dialog).toHaveCount(0)
    await row.click()
    await expect(editor).toContainText('Vertrag')
    await option('Sperrcode anzeigen')
    await expect(dialog.locator('code')).toHaveText(code)
    await p.mouse.click(2,2)
    await option('Jetzt sperren')
    assert(!JSON.stringify(saved).includes(code))
    assert(!await p.evaluate(code=>JSON.stringify(localStorage).includes(code),code))
    await p.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('dementia.locks.')).forEach(k=>localStorage.removeItem(k)))
    keys.clear()
    await p.reload()
    await row.click()
    await expect(p.getByRole('alert')).toContainText('Kein Schlüssel')
    await expect(field).toHaveCount(0)
    await button('OK').click()
    await toggle(true)
    await row.click()
    await enter(code.replaceAll('-','').toLowerCase())
    await expect(editor).toContainText('Vertrag')
    await toggle(false)
    const reasons=['Entsperren','Sperren','Sperre entfernen','Sperrcode anzeigen']
    assert.deepEqual(new Set(prompts.map(p=>p.reason)),new Set(reasons))
    if(platform==='Android') for(const {fallback} of prompts) assert.equal(fallback,'Abbrechen')
    // No original credential survives on this device. The owner can still
    // manage the sealed note, but the management credential cannot read it.
    await option('Jetzt sperren')
    keys.clear()
    await p.reload()
    await expect(row.locator('.lockIcon')).toHaveAttribute('data-state','closed')
    await expect(row).toContainText('Vertrag 234')
    const body=saved.at(-1).protection.body
    cancelSave=true
    await option('In den Papierkorb')
    await expect(dialog).toHaveCount(0)
    await expect(field).toHaveCount(0)
    await expect(row.locator('.lockIcon')).toHaveAttribute('data-state','closed')
    await expect(row).toContainText('Vertrag 234')
    cancelSave=false
    await option('In den Papierkorb')
    await expect(row).toHaveCount(0)
    assert.equal(saved.at(-1).protection.body,body)
    assert.equal(saved.at(-1).trashed,true)
    await p.reload()
    await p.getByText('Papierkorb',{exact:true}).click()
    await expect(row.locator('.lockIcon')).toHaveAttribute('data-state','closed')
    await expect(row).toContainText('Vertrag 234')
    await option('Wiederherstellen')
    await expect(row).toHaveCount(0)
    assert.equal(saved.at(-1).protection.body,body)
    assert.equal(saved.at(-1).trashed,false)
    await p.reload()
    await row.click()
    await expect(p.getByRole('alert')).toContainText('Kein Schlüssel')
    await expect(field).toHaveCount(0)
    await expect(editor).toHaveCount(0)
    await button('OK').click()
    await toggle(true)
    await row.click()
    await enter(code)
    await expect(editor).toContainText('Vertrag 234 Anhang')
    await option('Jetzt sperren')
    await toggle(false)
    keys.clear()
    await option('In den Papierkorb')
    await expect(row).toHaveCount(0)
    await p.getByText('Papierkorb',{exact:true}).click()
    await option('Endgültig löschen …')
    await button('Abbrechen').click()
    await expect(row.locator('.lockIcon')).toHaveAttribute('data-state','closed')
    await expect(row).toContainText('Vertrag 234')
    await option('Endgültig löschen …')
    await button('Endgültig löschen').click()
    await expect(row).toHaveCount(0)
    assert.equal(saved.at(-1).kind,'deleted')
    await p.close()
    await device.exit
    console.log(method,'automatic prompt, no form, cancel, password, setup, repeat lock, lost device and recovery OK')
  }
} finally {await browser.close(); await app.close()}
