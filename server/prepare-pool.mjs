// Run once on Dev. The private worker can create buckets with this new
// principal. It has no administrative capabilities or access to legacy data.
import {execFileSync} from 'node:child_process'
import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const path=process.env.HOME+'/.config/dementia/issuer-preview/'
const {group,application}=JSON.parse(readFileSync(path+'setup.json'))
assert(group==='dementia-auto-preview' && application.uid===group+'-app')
const uid=group+'-pool'
const file=path+'pool.json'
if(!existsSync(file)) {
  const info=JSON.parse(execFileSync('ssh',['-oBatchMode=yes','siegfried.oldfire.de','radosgw-admin',
    'user','create','--uid='+uid,'--display-name='+uid,'--max-buckets=0','--op-mask=read,write'],{encoding:'utf8'}))
  assert(info.user_id===uid && info.max_buckets===0 && !info.admin && !info.system && !info.caps.length)
  const {access_key:accessKeyId,secret_key:secretAccessKey}=info.keys[0]
  writeFileSync(file,JSON.stringify({uid,accessKeyId,secretAccessKey,applicationUid:application.uid}),
    {mode:0o600,flag:'wx',flush:true})
}
assert(JSON.parse(readFileSync(file)).uid===uid)
console.log('Vergabekonto eingerichtet')
