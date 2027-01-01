import {join} from 'node:path'
import {expect} from '@playwright/test'
import assert from 'node:assert/strict'

// 15 different sections with 22 different page IDs from the public parser
// fixtures. Several unrelated files contain an attachment with local index 0.
export const batch=directory=>[
  'New Section 1','OneWithFileData','Section A1','Section D1','Section B1',
  'Subsection 1','Subsection 2','Subsection 3','Math','Section','Quick Notes',
  'checkboxes_and_unicode','onenote_desktop','scaled_ink','Schnelle Notizen'
].map(name=>join(directory,name+'.one'))

export async function checkBatch(page,open,records) {
  const button=name=>page.getByRole('button',{name,exact:true})
  const dialog=page.locator('dialog.oneNote')
  const start=Date.now()
  await open()
  await expect(dialog).toContainText('Abschnitte · 15',{timeout:20000})
  await expect(dialog).toContainText('22 Notizen')
  await expect(dialog).toContainText('testing.docx')
  await page.getByLabel('Ordnername').fill('Gemeinsamer Import')
  const preview=Date.now()-start
  await button('Importieren').click()
  await expect(dialog).toContainText('Übernommen 22',{timeout:30000})
  await button('Fertig').click()
  const elapsed=Date.now()-start
  const items=await records()
  const root=items.find(r=>r.name==='Gemeinsamer Import')
  assert(root)
  const folders=items.filter(r=>r.parent===root.id)
  assert.equal(folders.length,15)
  const notes=items.filter(r=>folders.some(f=>r.folder===f.id))
  assert.equal(notes.length,22)
  const doc=notes.find(n=>n.folder===folders.find(f=>f.name==='OneWithFileData').id)
  const file=doc.blocks.flatMap(b=>b.runs??[]).find(r=>r.file).file
  assert.equal(file.name,'testing.docx')
  assert.equal(file.size,14660)
  await open()
  await expect(dialog).toContainText('Übersprungen 22',{timeout:20000})
  await expect(page.getByLabel('Zielordner').locator('option:checked')).toHaveText('Gemeinsamer Import')
  await expect(button('Importieren')).toHaveCount(0)
  await button('Zurück').click()
  const all=page.getByRole('checkbox',{name:'Alle auswählen'})
  await expect(all).toBeChecked()
  await all.uncheck()
  await expect(button('Vorschau')).toBeDisabled()
  await page.getByRole('checkbox',{name:'OneWithFileData'}).check()
  await button('Vorschau').click()
  await expect(dialog).toContainText('Übersprungen 1')
  await expect(dialog).not.toContainText('Test Page')
  await button('Fertig').click()
  assert.equal((await records()).length,items.length)
  console.log('15 sections, 22 pages, one root, repeat OK, preview / total ms',preview,elapsed)
}
