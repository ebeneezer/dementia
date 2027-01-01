// Use isolated Chromium contexts backed by a single native Rust store across the update.
// Set DEMENTIA_PREVIOUS_DIST to the extracted Web ZIP of release 4000.
import {native} from './native.mjs'
import {chromium,expect} from '@playwright/test'
import {preview} from 'vite'
import assert from 'node:assert/strict'
const server=(outDir,port)=>preview({configFile:false,build:{outDir},
  preview:{host:'localhost',port,strictPort:true}})
const old=await server(process.env.DEMENTIA_PREVIOUS_DIST||'artifacts/Tranche-4-Build-4000/web',4202)
const next=await server(process.env.DEMENTIA_TEST_DIST||'dist',4203)
const browser=await chromium.launch()
try {
 for(const enrolled of [false,true]) {
   const p=await browser.newPage({locale:'de-DE'})
   const button=name=>p.getByRole('button',{name,exact:true})
   const row=p.locator('.row'),field=p.getByLabel('Passwort',{exact:true})
   const editor=p.locator('.ProseMirror')
   const pass='Vorher 4000-Ä$!  '
   let saved,reads=0,attempt=0
   await p.addInitScript(()=>Object.defineProperty(navigator,'platform',{value:'Win32'}))
   const device=await native(p,{localOnly:true,biometric({action,data}) {
     if(action==='status') return saved?'saved':'available'
     if(action==='save') {attempt++;if(enrolled){saved=data;return 'ok'}else return ''}
     if(action==='read') {reads++;return saved}
     return ''
   }})
   await p.goto('http://localhost:4202')
   await button('Neue Notiz').click()
   await p.keyboard.insertText('Karte aus Build 4000')
   await expect(p.locator('.buildNumber')).toContainText('4000')
   await row.click({button:'right'})
   await p.getByRole('menuitem',{name:'Sperren',exact:true}).click()
   await field.fill(pass)
   await p.getByLabel('Passwort wiederholen').fill(pass)
   await button('Sperren').click()
   await expect(row).toContainText('Gesperrte Notiz')
   await row.click()
   await p.getByRole('checkbox',{name:/Windows Hello/}).check()
   await field.fill(pass)
   await p.locator('dialog .primary').click()
   if(enrolled) await expect(editor).toContainText('Karte aus Build 4000')
   else {
     await expect(p.getByRole('alert')).toContainText('Systemfreigabe abgebrochen')
     await expect(editor).toHaveCount(0)
     console.log('4000 reproduced: valid password rejected when the enrollment was cancelled')
   }
   await p.goto('http://localhost:4203')
   await expect(p.locator('.buildNumber')).not.toContainText('4000')
   await expect(row).toContainText('Gesperrte Notiz')
   if(!enrolled) {
     await button('Listenoptionen').click()
     await p.getByRole('checkbox',{name:/Windows Hello/}).click()
   }
   await row.click()
   if(!enrolled){
     await field.fill(pass)
     await field.press('Enter')
   }
   await expect(editor).toContainText('Karte aus Build 4000')
   assert.equal(reads,enrolled?1:0)
   assert.equal(attempt,1)
   await p.reload()
   await expect(row.locator('.lockIcon')).toHaveAttribute('data-state','closed')
   await expect(row).toContainText('Karte aus Build 4000')
   await expect(editor).toHaveCount(0)
   await p.close()
   await device.exit
   console.log(enrolled?'Update opened automatically with existing biometric key':'Update accepted the same password despite failed enrollment')
 }
} finally {await browser.close();await old.close();await next.close()}
