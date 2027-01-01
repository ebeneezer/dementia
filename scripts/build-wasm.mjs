import {execFileSync} from 'node:child_process'
import {join} from 'node:path'

const target='wasm32-unknown-unknown'
const crates=['dementia-core','dementia-onenote']
const opts={stdio:'inherit'}
execFileSync('cargo',['build','--locked','--release','--target',target,...crates.flatMap(c=>['-p',c])],opts)
for(const name of crates) {
  const file=join(process.env.CARGO_TARGET_DIR||'target',target,'release',name.replaceAll('-','_')+'.wasm')
  execFileSync('wasm-bindgen',['--target','web','--out-dir','src/wasm',file],opts)
}
