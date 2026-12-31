// The disk store and record codec are real. Native user verification is
// replaced at the IPC boundary so this never touches an actual OS keychain.
import {native} from './native.mjs'
import {chromium,expect} from '@playwright/test'
import {preview} from 'vite'
import assert from 'node:assert/strict'
const app=await preview({configFile:false,build:{outDir:process.env.DEMENTIA_TEST_DIST||'dist'},
  preview:{host:'localhost',port:4195,strictPort:true}})
const browser=await chromium.launch()
const password='Mein Test 7848'
try {
  for(const [platform,method] of [['Win32','Windows Hello'],['MacIntel','Touch ID']]) {
    const p=await browser.newPage({locale:'de-DE'})
    await p.addInitScript(platform=>Object.defineProperty(navigator,'platform',{value:platform}),platform)
    const button=name=>p.getByRole('button',{name,exact:true})
    const option=async name=>{
      await p.locator('.row').click({button:'right'})
      await p.getByRole('menuitem',{name,exact:true}).click()
    }
    const field=p.getByLabel('Passwort',{exact:true})
    let status='',key='',salt='',cancel=true
    const saved=[]
    const device=await native(p,{localOnly:true,
      observe(cmd,args) {
        if(cmd==='replace_records') saved.push(...args.entries)
        if(cmd==='save_record' && saved.length) saved.push(args.record)
      },
      biometric(args) {
        if(args.action==='status') return status
        if(args.action==='save') {key=args.data;salt=args.salt;status='saved';return 'ok'}
        if(args.action==='read' && !cancel && salt===args.salt) return key
        return ''
      }})
    await p.goto('http://localhost:4195')
    await button('Neue Notiz').click()
    await p.keyboard.insertText('Vertrag 234')
    await option('Sperren')
    await field.fill(password)
    await p.getByLabel('Passwort wiederholen').fill(password)
    await button('Sperren').click()
    await expect(p.locator('.row')).toContainText('Gesperrte Notiz')
    await p.reload()
    await p.locator('.row').click()
    await expect(field).toBeVisible()
    await expect(p.getByText(method,{exact:false})).toHaveCount(0)
    await button('Abbrechen').click()
    status='available'
    await p.locator('.row').click()
    await p.getByRole('checkbox',{name:new RegExp(method)}).check()
    await field.fill(password)
    await p.locator('dialog .primary').click()
    await expect(p.locator('.ProseMirror')).toContainText('Vertrag')
    await p.locator('.ProseMirror').click()
    await p.keyboard.press('Control+End')
    await p.keyboard.insertText(' Anhang')
    await option('Jetzt sperren')
    await p.locator('.row').click()
    await button(method).click()
    await expect(p.getByRole('alert')).toContainText('abgebrochen')
    await expect(p.locator('.ProseMirror')).toHaveCount(0)
    await field.fill(password)
    await p.locator('dialog .primary').click()
    await expect(p.locator('.ProseMirror')).toContainText('Vertrag 234 Anhang')
    await p.reload()
    await p.locator('.row').click()
    cancel=false
    await button(method).click()
    await expect(p.locator('.ProseMirror')).toContainText('Vertrag 234 Anhang')
    assert(saved.length>=2 && saved.every(e=>e.version===4 && e.protection.salt===salt && !e.blocks.length))
    for(const text of ['Vertrag','Anhang',key,password]) assert(!JSON.stringify(saved).includes(text))
    await p.close()
    await device.exit
    console.log(method,'IPC, opt-in, cancellation, fallback, restart, sealed edits OK')
  }
} finally {await browser.close(); await app.close()}
