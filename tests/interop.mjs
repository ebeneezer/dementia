import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { initSync, Vault } from '../src/wasm/dementia_core.js'

initSync({ module: readFileSync('src/wasm/dementia_core_bg.wasm') })
const vault = new Vault(new Uint8Array(32).fill(42))
for (const name of ['einkauf','arbeit','media']) {
  const runNative = input => execFileSync('cargo', ['run', '--quiet', '-p', 'dementia-core', '--example', 'interop', '--', name], {input})
  const note = JSON.parse(readFileSync('crates/core/tests/' + name + '.json', 'utf8'))
  assert.deepEqual(JSON.parse(vault.open(note.id, runNative(Buffer.alloc(0)))), note)
  runNative(vault.seal(JSON.stringify(note)))
  console.log('Rust ↔ WASM · Dokumentversion', note.version, 'OK')
}
vault.free()
