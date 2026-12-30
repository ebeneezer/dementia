// Integration check against an explicitly supplied private RGW test bucket.
// Writes only synthetic records with fresh IDs. No bucket or object deletion.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { randomBytes, randomUUID } from 'node:crypto'
import { chromium } from '@playwright/test'
import { build } from 'vite'
import assert from 'node:assert/strict'

if (!process.env.DEMENTIA_RGW_TEST) throw new Error('DEMENTIA_RGW_TEST muss auf die lokale Testkonfiguration zeigen')
const access = JSON.parse(readFileSync(process.env.DEMENTIA_RGW_TEST, 'utf8'))
assert.match(access.bucket, /^dementia-test-/)
const fixture = name => JSON.parse(readFileSync('crates/core/tests/' + name + '.json', 'utf8'))
const wasm = readFileSync('src/wasm/dementia_core_bg.wasm')
const [bundle] = await build({ configFile: false, logLevel: 'error', build: {
  write: false, lib: {entry: 'tests/rgw-client.ts', formats: ['es']},
}})
const profile = mkdtempSync(join(tmpdir(), 'dementia-rgw-browser-'))
let context
const assets = new Map([
  ['/', ['text/html','<!doctype html>']],
  ['/rgw.js', ['text/javascript', bundle.output[0].code]],
  ['/vault.js', ['text/javascript', readFileSync('src/wasm/dementia_core.js')]],
  ['/vault.wasm', ['application/wasm', wasm]],
])
const server = createServer((req, res) => {
  const asset = assets.get(req.url)
  if (!asset) return res.writeHead(404).end()
  res.writeHead(200, {'Content-Type': asset[0]}).end(asset[1])
})
try {
  context = await chromium.launchPersistentContext(profile)
  const page = await context.newPage()
  const origin = 'http://127.0.0.1:4173'
  await new Promise((resolve, reject) => server.once('error', reject).listen(4173,'127.0.0.1',resolve))
  await page.goto(origin)
  const result = await page.evaluate(async ({access, note, document}) => {
    const {RgwStore} = await import('/rgw.js')
    const {default: init, Vault} = await import('/vault.js')
    await init({module_or_path: '/vault.wasm'})
    const key = crypto.getRandomValues(new Uint8Array(32))
    const a = new RgwStore(access, new Vault(key))
    const b = new RgwStore(access, new Vault(key))
    const foreign = new RgwStore(access, new Vault(crypto.getRandomValues(new Uint8Array(32))))
    key.fill(0)
    const folder = {version:2, kind:'directory', name:'Einkauf', id:crypto.randomUUID(),
      revision:1, modified:Date.now(), trashed:false, parent:null}
    note.folder = document.folder = folder.id
    note.id = crypto.randomUUID()
    document.id = crypto.randomUUID()
    for (const entry of [folder, note, document]) {
      if ((await a.write(entry, null)).status !== 'saved') throw new Error('create')
      const loaded = await b.read(entry.id)
      if (loaded.entry.id !== entry.id) throw new Error('id')
    }
    const original = await a.read(document.id)
    const retry = await a.write(document, null)
    const left = {...document, revision:9, pinned:false}
    const right = {...document, revision:9, trashed:true}
    const race = await Promise.all([a.write(left, original.etag), b.write(right, original.etag)])
    const winner = await b.read(document.id)
    const mismatched = await foreign.read(document.id).then(() => false, () => true)
    const found = new Set()
    for await (const item of b.list(2)) {
      if (item.id === document.id && item.etag !== winner.etag) throw new Error('etag')
      found.add(item.id)
    }
    return {
      note: (await b.read(note.id)).entry, original: original.entry, expected: {note,document},
      retry: retry.status === 'saved' && retry.etag === original.etag,
      saved: race.filter(r => r.status === 'saved').length,
      conflict: race.some(r => r.status === 'conflict' && r.remote.etag === winner.etag),
      selected: winner.entry.revision === 9 && winner.entry.pinned === winner.entry.trashed,
      mismatched, paged:[folder,note,document].every(e => found.has(e.id)),
    }
  }, { access, note:fixture('einkauf'), document:fixture('arbeit') })
  assert.deepEqual(result.note, result.expected.note)
  assert.deepEqual(result.original, result.expected.document)
  assert.equal(result.saved, 1)
  for (const field of ['retry','conflict','selected','mismatched','paged']) assert.equal(result[field], true, field)
  console.log('RGW · Ordner, v1/v2, erneuter Versand, Schreibkonflikt, falscher Schlüssel und Seitenwechsel bestanden.')

  // The bucket credentials are supplied again on every launch. The client
  // must recover the pending objects from its own encrypted storage alone.
  const key = Array.from(randomBytes(32))
  const folder = {version:2, kind:'directory', name:'Offline', id:randomUUID(),
    revision:1, modified:Date.now(), trashed:false, parent:null}
  const note = {...fixture('arbeit'), folder:folder.id, id:randomUUID(), revision:1}
  async function start() {
    const tab = await context.newPage()
    await tab.goto(origin)
    await tab.evaluate(async ({access, key}) => {
      const { RgwStore, connectReplica, openBrowserStore } = await import('/rgw.js')
      const {default: init, Vault} = await import('/vault.js')
      await init({module_or_path: '/vault.wasm'})
      window.remote = new RgwStore(access, new Vault(new Uint8Array(key)))
      window.connect = async () => {
        window.local = await openBrowserStore()
        window.replica = await connectReplica(window.local, window.remote, s => { window.progress = s })
      }
    }, {access, key})
    return tab
  }
  const first = await start()
  await first.evaluate(async ({folder, note}) => {
    await window.connect()
    await window.replica.store.save(folder)
    await window.replica.store.save(note)
    await window.replica.flush()
    if (window.progress.pending) throw new Error('initial upload')
  }, {folder, note})
  const changed = structuredClone({...note, revision:2, pinned:false, modified:Date.now()})
  changed.blocks[0].runs[0].text = 'Offline bearbeitet'
  await context.setOffline(true)
  const outage = await first.evaluate(async entry => {
    await window.replica.store.save(entry)
    await window.replica.flush()
    return window.progress
  }, changed)
  assert.deepEqual(outage, {offline:true, pending:1, conflicts:[]})
  await context.close()
  context = await chromium.launchPersistentContext(profile)
  const reopened = await start()
  await context.setOffline(true)
  const restart = await reopened.evaluate(async id => {
    await window.connect()
    await window.replica.flush()
    return {entry:window.local.entries.find(e => e.id === id), progress:window.progress}
  }, note.id)
  assert.deepEqual(restart.entry, changed)
  assert.deepEqual(restart.progress, outage)
  await context.setOffline(false)
  await reopened.waitForFunction(() => window.progress.pending === 0, undefined, {timeout:10000})
  assert.deepEqual(await reopened.evaluate(async id => (await window.remote.read(id)).entry, note.id), changed)
  await reopened.close()
  const last = await start()
  const confirmed = await last.evaluate(async () => {
    await window.connect()
    return window.progress
  })
  assert.deepEqual(confirmed, {offline:false, pending:0, conflicts:[]})
  console.log('RGW · Offline speichern, Chromium neu starten, lokal öffnen und automatisch nachsenden bestanden.')

  // The Internet connection stays up. Only the storage endpoint fails,
  // so this time there will be no 'online' event to wake the uploader.
  const unavailable = url => url.origin === new URL(access.endpoint).origin
  await last.route(unavailable, route => route.fulfill({status:503}))
  const renamed = {...folder, revision:2, name:'Nach dem Ausfall'}
  const edited = structuredClone({...changed, revision:3, modified:Date.now()})
  edited.blocks[0].runs[0].text = 'Lokal weitergeschrieben'
  const stalled = await last.evaluate(async ({edited, renamed}) => {
    await window.replica.store.save(edited)
    await window.replica.store.save(renamed)
    await window.replica.flush()
    return window.progress
  }, {edited, renamed})
  assert.deepEqual(stalled, {offline:true, pending:2, conflicts:[]})
  await last.unroute(unavailable)
  await last.waitForFunction(() => window.progress.pending === 0, undefined, {timeout:10000})
  for (const entry of [renamed, edited]) {
    assert.deepEqual(await last.evaluate(async id => (await window.remote.read(id)).entry, entry.id), entry)
  }
  console.log('RGW · Serverausfall bei bestehendem Netz, Ordner und Notiz automatisch nachgesendet.')

  // A second device updated the same base while we were writing locally.
  const localEdit = structuredClone({...edited, revision:4})
  localEdit.blocks[0].runs[0].text = 'Gerät A'
  const otherEdit = structuredClone({...edited, revision:4})
  otherEdit.blocks[0].runs[0].text = 'Gerät B'
  const conflict = await last.evaluate(async ({localEdit,otherEdit}) => {
    const base = await window.remote.read(otherEdit.id)
    const other = await window.remote.write(otherEdit, base.etag)
    if (other.status !== 'saved') throw new Error('other device')
    await window.replica.store.save(localEdit)
    await window.replica.flush()
    return window.progress
  }, {localEdit,otherEdit})
  assert.deepEqual(conflict, {offline:false, pending:1, conflicts:[note.id]})
  await last.close()
  const review = await start()
  const copies = await review.evaluate(async id => {
    await window.connect()
    await window.replica.flush()
    return {
      local: window.local.entries.find(e => e.id === id),
      remote: (await window.remote.read(id)).entry,
      progress: window.progress,
    }
  }, note.id)
  assert.deepEqual(copies, {local:localEdit, remote:otherEdit, progress:conflict})
  await review.close()
  console.log('RGW · Beide abweichenden Fassungen nach erneutem Öffnen erhalten.')
} finally {
  server.close()
  await context?.close()
  rmSync(profile, {recursive:true})
}
