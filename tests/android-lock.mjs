// Only called by android-start.mjs on an isolated offline Android emulator.
// Inspect the native sheet as well as the WebView, including transient fields.
import {expect} from '@playwright/test'
import assert from 'node:assert/strict'

export async function androidLock(page,adb) {
  const shell=(...args)=>adb('shell',...args)
  const marker='Native Android lock test'
  const password='DementiaTest9271'
  const tap=node=>{
    const [,x,y,r,b]=node.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
    shell('input','tap',String((+x + +r)>>1),String((+y + +b)>>1))
  }
  async function fill(create){
    const dialog=page.locator('dialog.lockDialog')
    await expect(dialog).toHaveAttribute('data-view','system')
    let nodes,inputs
    await expect.poll(()=>{
      shell('uiautomator','dump','/sdcard/lock.xml')
      nodes=shell('cat','/sdcard/lock.xml').match(/<node [^>]+>/g)??[]
      inputs=nodes.filter(n=>n.includes('class="android.widget.EditText"') && n.includes('password="true"'))
      return inputs.length
    },{timeout:15000}).toBe(create?2:1)
    assert(!nodes.some(n=>n.includes('class="android.widget.Switch"') || /Biometrie auf diesem Gerät|Biometrics on this device/.test(n)))
    assert(inputs.every(n=>n.includes('package="io.github.ebeneezer.dementia"')))
    assert(!nodes.some(n=>n.includes('tauri.localhost')||n.includes('Google Password Manager')))
    await expect(dialog.locator('input')).toHaveCount(0)
    const done=nodes.find(n=>/text="(Lock|Sperren|Entsperren|Unlock)"/i.test(n) && n.includes('clickable="true"'))
    assert(done,'No native lock action')
    for(const input of inputs){
      tap(input)
      shell('input','text',password)
    }
    tap(done)
    await expect(dialog).toHaveCount(0,{timeout:15000})
  }
  await page.locator('.editor header .back').click()
  // The emulator has no enrolled biometric. Choose manual entry explicitly.
  await page.getByRole('button',{name:/List Options|Listenoptionen/i}).click()
  const biometric=page.getByRole('checkbox',{name:/Biometr/i})
  await expect(biometric).toBeChecked()
  await biometric.click()
  await page.locator('.notes footer button').last().click()
  await page.locator('.ProseMirror').fill(marker)
  await expect.poll(()=>page.evaluate(async text=>
    (await window.__TAURI_INTERNALS__.invoke('load_records')).some(r=>r.blocks?.[0]?.runs?.[0]?.text===text),marker)).toBe(true)
  await page.evaluate(()=>{
    if(!window.DementiaLockEntry) throw Error('Missing native entry bridge')
    window.sawWebPassword=false
    new MutationObserver(records=>{
      for(const r of records) for(const node of r.addedNodes) {
        if(node.matches?.('input[type=password]')||node.querySelector?.('input[type=password]')) window.sawWebPassword=true
      }
    }).observe(document.body,{subtree:true,childList:true})
  })
  await page.getByRole('button',{name:/Note Options|Notizoptionen/i}).click()
  await page.getByRole('menuitem',{name:/^Lock Note$|^Notiz sperren$/i}).click()
  await fill(true)
  await expect(page.locator('.ProseMirror')).toHaveCount(0)
  await expect(page.locator('.lockScreen button')).toHaveCount(0)
  const locked=page.locator('.row').filter({hasText:marker})
  await expect(locked.locator('.lockIcon')).toHaveAttribute('data-state','closed')
  const box=await locked.boundingBox()
  const touch={pointerType:'touch',pointerId:72,clientX:box.x+box.width/2,clientY:box.y+box.height/2}
  await locked.dispatchEvent('pointerdown',touch)
  const trash=page.getByRole('menuitem',{name:/Move to Trash|In den Papierkorb/i})
  await expect(trash).toBeVisible()
  await locked.dispatchEvent('pointerup',touch)
  await expect(page.getByRole('menuitem',{name:/^(Move|Verschieben) …$/i})).toBeVisible()
  await expect(page.getByRole('menuitem')).toHaveCount(2)
  await expect(page.locator('.lockDialog')).toHaveCount(0)
  await page.mouse.click(2,2)
  await expect(trash).toHaveCount(0)
  console.log('Android locked note long press offers Move and Move to Trash')
  await locked.click()
  await fill(false)
  await expect(page.locator('.ProseMirror')).toHaveText(marker)
  assert.equal(await page.evaluate(()=>window.sawWebPassword),false)
  console.log('Android native lock and unlock OK, no WebView password field')
}
