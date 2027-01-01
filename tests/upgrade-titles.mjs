import {native} from './native.mjs'
import {chromium,expect} from '@playwright/test'
import {preview} from 'vite'
import assert from 'node:assert/strict'
const serve=(outDir,port)=>preview({configFile:false,build:{outDir},preview:{host:'localhost',port,strictPort:true}})
// Use isolated browser profiles and one native store. The previous version
// must create the nested records so their inner titles also predate 5003.
assert(process.env.DEMENTIA_PREVIOUS_DIST,'Set DEMENTIA_PREVIOUS_DIST to the extracted Web build 5002')
const old=await serve(process.env.DEMENTIA_PREVIOUS_DIST,4227)
const next=await serve(process.env.DEMENTIA_TEST_DIST||'dist',4228)
const browser=await chromium.launch()
try {
  const p=await browser.newPage({locale:'de-DE'})
  p.setDefaultTimeout(7500)
  const button=name=>p.getByRole('button',{name,exact:true})
  const option=async(locator,name)=>{
    await locator.click({button:'right'})
    await p.getByRole('menuitem',{name,exact:true}).click()
  }
  let writes=0
  const device=await native(p,{localOnly:true,biometric:()=>'',observe:cmd=>{if(cmd==='replace_records')writes++}})
  const records=()=>p.evaluate(()=>window.nativeInvoke('load_records',{}))
  const pass='Umbau 5003 gesperrt'
  const password=p.getByLabel('Passwort',{exact:true})
  const unlock=async locator=>{
    await locator.click()
    await password.fill(pass)
    await password.press('Enter')
    await expect(p.locator('dialog')).toHaveCount(0)
  }
  const lock=async locator=>{
    await option(locator,'Sperren')
    await password.fill(pass)
    await p.getByLabel('Passwort wiederholen').fill(pass)
    await button('Sperren').click()
    await expect(p.locator('dialog')).toHaveCount(0)
  }
  const folder=s=>p.locator('.folder').filter({hasText:s})
  const locked=p.locator('.folders .folder:has(.lockIcon[data-state=closed])')
  const row=p.locator('.row')
  const open=async port=>{
    await p.goto('http://localhost:'+port)
    await button('Listenoptionen').click()
    const toggle=p.getByRole('checkbox').first()
    if(await toggle.isChecked()) await toggle.click()
    else await p.mouse.click(1,1)
  }
  await open(4227)
  await expect(p.locator('.buildNumber')).toHaveText('Build 5002')
  await option(folder('Notizen'),'Neuer Unterordner …')
  await p.getByLabel('Ordnername').fill('Meine Rechnungen')
  await p.keyboard.press('Enter')
  await button('Neue Notiz').click()
  await p.keyboard.insertText('Kursbeitrag')
  await p.keyboard.press('Enter')
  await p.keyboard.insertText('Geheimer Inhalt 284')
  await lock(row)
  await lock(folder('Meine Rechnungen'))
  await lock(folder('Notizen'))
  await expect(locked).toContainText('Gesperrter Ordner')
  await open(4228)
  await expect(locked).toContainText('Gesperrter Ordner')
  writes=0
  await locked.click()
  await password.fill('Falsches Kennwort')
  await password.press('Enter')
  await expect(p.getByRole('alert')).toContainText('Falsches Passwort')
  await p.keyboard.press('Escape')
  assert.equal(writes,0)
  await unlock(locked)
  await expect(locked).toContainText('Gesperrter Ordner')
  await unlock(locked)
  await expect(row).toContainText('Gesperrte Notiz')
  await unlock(row)
  await expect(p.locator('.ProseMirror')).toContainText('Geheimer Inhalt 284')
  assert.equal(writes,3)
  const all=await records()
  assert.equal(all.filter(r=>r.protection.title).length,1)
  assert.equal(all.find(r=>r.protection.title).protection.title,'Notizen')
  assert(!/Kursbeitrag|Meine Rechnungen|Geheimer Inhalt/.test(JSON.stringify(all)))
  await p.reload()
  await expect(locked).toContainText('Notizen')
  await expect(folder('Meine Rechnungen')).toHaveCount(0)
  await unlock(locked)
  await expect(locked).toContainText('Meine Rechnungen')
  await expect(row).toHaveCount(0)
  await unlock(locked)
  await expect(row).toContainText('Kursbeitrag')
  await expect(p.locator('body')).not.toContainText('Geheimer Inhalt 284')
  await unlock(row)
  await expect(p.locator('.ProseMirror')).toContainText('Geheimer Inhalt 284')
  assert.equal(writes,3)
  console.log('Two folders and one note upgraded once. Wrong password and repeat unlock produced no writes.')
  await p.close()
  await device.exit
} finally { await browser.close(); await old.close(); await next.close() }
