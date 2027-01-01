import assert from 'node:assert/strict'
import {runnerImport} from 'vite'
import {readFileSync} from 'node:fs'
import {initSync,Vault} from '../src/wasm/dementia_core.js'
import {randomUUID,randomBytes,webcrypto} from 'node:crypto'
globalThis.crypto??=webcrypto
const {module:{lockKeys}}=await runnerImport('./src/lockKeys.ts',{configFile:false})
initSync({module:readFileSync('src/wasm/dementia_core_bg.wasm')})
const random=()=>new Uint8Array(randomBytes(32))
const account='account/'+randomUUID(),root=randomUUID(),salt=randomUUID()
const grant=random(),material=random(),next=random()
const first=lockKeys(account,[grant])
const box=await first.seal(root,salt,material)
assert.equal(box.length,80)
assert.notEqual(box,await first.seal(root,salt,material))
assert.deepEqual(await lockKeys(account,[next,grant]).open(root,salt,box),material)
for(const [codec,id,s,blob] of [
  [first,root,randomUUID(),box],[first,randomUUID(),salt,box],[lockKeys(account,[next]),root,salt,box],
  [lockKeys('device/'+account,[grant]),root,salt,box],[lockKeys('account/'+randomUUID(),[grant]),root,salt,box],
  [first,root,salt,box.slice(0,-1)],[first,root,salt,(box[0]==='A'?'B':'A')+box.slice(1)],
  [first,root,salt,box.slice(0,-1)+(box.at(-1)==='A'?'B':'A')]]) await assert.rejects(codec.open(id,s,blob))
const v=new Vault(random())
const item={kind:'document',version:4,id:root,revision:1,modified:42,folder:randomUUID(),blocks:[],pinned:false,trashed:true,
  protection:{root,salt,devices:box,sealedTrash:false,files:[],body:randomBytes(72).toString('base64')}}
assert.deepEqual(JSON.parse(v.open(root,v.seal(JSON.stringify(item)))),item)
const named={...item,protection:{...item.protection,title:'Rechnung 🧾'}}
assert.deepEqual(JSON.parse(v.open(root,v.seal(JSON.stringify(named)))),named)
const moved={...named,folder:randomUUID(),protection:{...named.protection,sealedParent:item.folder}}
assert.deepEqual(JSON.parse(v.open(root,v.seal(JSON.stringify(moved)))),moved)
for(const sealedParent of [root,moved.folder,'00000000-0000-0000-0000-000000000000','invalid']) {
  assert.throws(()=>v.seal(JSON.stringify({...moved,protection:{...moved.protection,sealedParent}})))
}
assert.throws(()=>v.seal(JSON.stringify({...moved,protection:{root:randomUUID(),salt,body:item.protection.body,files:[],sealedParent:item.folder}})))
for(const change of [{title:' '},{title:'a'.repeat(257)},{title:'Kind',root:randomUUID(),devices:undefined}]) {
  assert.throws(()=>v.seal(JSON.stringify({...item,protection:{...item.protection,...change}})))
}
for(const change of [{root:randomUUID()},{devices:''},{devices:'='.repeat(80)},{sealedTrash:true},{devices:'A'.repeat(81)}]) {
  assert.throws(()=>v.seal(JSON.stringify({...item,protection:{...item.protection,...change}})))
}
v.free()
console.log('Envelope bindings, wrong account, wrong device, changed root, salt and data, fresh nonces, rotation, Rust metadata validation OK')
