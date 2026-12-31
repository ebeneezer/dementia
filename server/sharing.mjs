import {createPublicKey,randomUUID} from 'node:crypto'
import {existsSync,mkdirSync,readdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {read,save} from './retention.mjs'
import {check,uuid} from './validation.mjs'

const identifier=value=>typeof value==='string' && uuid.test(value)
const role=value=>value==='view' || value==='edit'
const ciphertext=/^[\w-]{16}\.[\w-]{22,}$/
function sealed(value,limit=8192) {
  check(typeof value==='string')
  check(value.length<=limit,413)
  check(ciphertext.test(value) && (value.length-17)%4!==1)
  return value
}
function validKey(value) {
  if(typeof value!=='string' || value.length>256) return false
  try {
    const key=createPublicKey({type:'spki',format:'der',key:Buffer.from(value,'base64url')})
    return key.asymmetricKeyType==='ec' && key.asymmetricKeyDetails.namedCurve==='prime256v1' &&
      key.export({type:'spki',format:'der'}).toString('base64url')===value
  } catch {return false}
}

// Only the owner can project a different subset of the encrypted collection.
// No field here is used to sign access to the owner's S3 objects.
function scopeOf({records,attachments}={},root,kind) {
  for(const ids of [records,attachments]) {
    check(Array.isArray(ids) && ids.every(identifier) && new Set(ids).size===ids.length)
  }
  check(records.includes(root) && (kind==='folder' || records.length===1))
  const selected=new Set(records)
  check(!attachments.some(id=>selected.has(id)))
  return {records:[...records].sort(),attachments:[...attachments].sort()}
}
function describe(grant,actor) {
  const {id,owner,recipient,root,kind,role,status,version,rights,scope}=grant
  const info={id,owner,recipient,root,kind,role,status,version,rights}
  if(owner===actor || status==='accepted') info.scope=scope
  return info
}
function identity({person,publicKey,privateBox}) {
  return publicKey ? {person,publicKey,privateBox} : {person}
}

// All calls run inside the issuer's single-writer queue, including device
// revocation and retirement. Each request loads the last committed index.
// Large blobs live separately. A new snapshot is durable before the atomic
// index replacement and losing access takes effect before file cleanup.
export function sharing(activityPath,active,touch) {
  const dir=activityPath+'.shares'
  const index=join(dir,'index.json')
  const space=id=>join(dir,id)
  const snapshot=(g,revision=g.revision)=>join(space(g.id),'snapshot-'+revision)
  const media=(g,file)=>join(space(g.id),file+'-'+g.media[file])
  let recovered=false
  function recover(grants) {
    // A crash between publishing the index and unlinking the old files
    // must not leave retired content behind indefinitely.
    for(const id of readdirSync(dir).filter(identifier)) {
      if(!Object.hasOwn(grants,id)) continue
      const g=grants[id]
      if(g===null) {
        rmSync(space(id),{recursive:true,force:true})
        continue
      }
      const keep=new Set([snapshot(g),...g.scope.attachments.map(file=>media(g,file))])
      if(g.baseRevision) keep.add(snapshot(g,g.baseRevision))
      for(const name of readdirSync(space(id))) {
        if(!name.startsWith('snapshot-') && !identifier(name.slice(0,36))) continue
        const path=join(space(id),name)
        if(!keep.has(path)) rmSync(path,{recursive:true,force:true})
      }
    }
    recovered=true
  }
  function remove(state,grants) {
    // A replay of an old invite cannot resurrect its keys or match an
    // offline write to a new invitation, even after an issuer restart.
    for(const grant of grants) state.grants[grant.id]=null
    save(index,state)
    for(const grant of grants) rmSync(space(grant.id),{recursive:true,force:true})
  }
  function prune() {
    if(!existsSync(index)) return {people:{},grants:{}}
    const state=read(index)
    if(!recovered) recover(state.grants)
    const lost=new Set()
    for(const [bucket,entry] of Object.entries(state.people)) {
      if(active(bucket)===entry.initial) continue
      lost.add(entry.person)
      delete state.people[bucket]
    }
    if(lost.size) remove(state,Object.values(state.grants).filter(g=>g && (lost.has(g.owner)||lost.has(g.recipient))))
    return state
  }
  function publish(state,g,box,actor,previous) {
    sealed(box,8*1024*1024)
    g.revision=g.version
    // Pin the last owner snapshot across any number of edits. Only the
    // authenticated owner can acknowledge a merge and release this base.
    if(actor===g.owner) delete g.baseRevision
    else g.baseRevision=previous.baseRevision ?? previous.revision
    // Keep immutable blocks only while the file remains in this grant.
    // Re-adding an ID cannot restore old data after interrupted cleanup.
    g.media=Object.fromEntries(g.scope.attachments.map(id=>[id,previous?.media[id] ?? g.revision]))
    mkdirSync(space(g.id),{recursive:true,mode:0o700})
    save(snapshot(g),box)
    state.grants[g.id]=g
    save(index,state)
    if(previous) {
      if(previous.revision!==g.baseRevision) rmSync(snapshot(previous),{force:true})
      if(previous.baseRevision && !g.baseRevision) rmSync(snapshot(previous,previous.baseRevision),{force:true})
      for(const file of previous.scope.attachments) {
        if(!g.media[file]) rmSync(media(previous,file),{recursive:true,force:true})
      }
    }
    return describe(g,actor)
  }
  function execute(req) {
    const {bucket,action,id}=req
    const state=prune()
    const {people,grants}=state
    const initial=active(bucket)
    check(initial,403)
    let self=people[bucket]
    if(!self && (action==='identity' || action==='list')) {
      self=people[bucket]={person:randomUUID(),initial}
      mkdirSync(dir,{recursive:true,mode:0o700})
      save(index,state)
    }
    check(self,403)
    const actor=self.person
    const find=person=>Object.values(people).find(p=>p.person===person)
    const all=Object.values(grants).filter(Boolean)
    if(action==='identity') {
      if(req.publicKey!==undefined || req.privateBox!==undefined) {
        check(validKey(req.publicKey))
        sealed(req.privateBox)
        if(!self.publicKey) {
          check(!Object.values(people).some(p=>p.publicKey===req.publicKey),409)
          self.publicKey=req.publicKey
          self.privateBox=req.privateBox
          touch(bucket)
          save(index,state)
        }
      }
      return identity(self)
    }
    if(action==='lookup') {
      check(identifier(req.person))
      const target=find(req.person)
      check(target?.publicKey,404)
      return {person:target.person,publicKey:target.publicKey}
    }
    if(action==='list') {
      return {person:actor,shares:all.filter(g=>g.owner===actor || g.recipient===actor).map(g=>describe(g,actor))}
    }
    check(self.publicKey,403)
    if(action==='stop') {
      check(identifier(req.root))
      const related=all.filter(g=>g.owner===actor && g.root===req.root)
      if(related.length) {
        touch(bucket)
        remove(state,related)
      }
      return {}
    }
    check(identifier(id))
    if(action==='invite') {
      const {recipient,root,kind,role:permission='view'}=req
      check(req.owner===undefined || req.owner===actor,403)
      check(identifier(recipient) && recipient!==actor && identifier(root))
      check(kind==='note' || kind==='folder')
      check(role(permission))
      check(find(recipient)?.publicKey,404)
      check(!Object.hasOwn(grants,id) && !all.some(g=>g.owner===actor && g.root===root && g.recipient===recipient),409)
      check(req.scope && req.ownerBox!==req.recipientBox)
      const grant={id,owner:actor,recipient,root,kind,role:permission,status:'pending',version:1,rights:1,
        scope:scopeOf(req.scope,root,kind),ownerBox:sealed(req.ownerBox),recipientBox:sealed(req.recipientBox)}
      touch(bucket)
      return publish(state,grant,req.box,actor)
    }
    const g=grants[id]
    const owner=g?.owner===actor
    check(owner || g?.recipient===actor,403)
    if(action==='leave' || action==='revoke') {
      check(owner===(action==='revoke'),403)
      touch(bucket)
      remove(state,[g])
      return {}
    }
    if(action==='accept' || action==='role') {
      check(owner===(action==='role'),403)
      if(action==='role') check(role(req.role))
      if(action==='accept' ? g.status!=='accepted' : g.role!==req.role) {
        if(action==='accept') g.status='accepted'
        else {
          g.role=req.role
          g.rights++
        }
        g.version++
        touch(bucket)
        save(index,state)
      }
      return describe(g,actor)
    }
    check(owner || g.status==='accepted',403)
    if(action==='read') {
      touch(bucket)
      const result={...describe(g,actor),box:read(snapshot(g)),envelope:owner?g.ownerBox:g.recipientBox}
      if(owner && g.baseRevision) result.baseBox=read(snapshot(g,g.baseRevision))
      return result
    }
    check(['write','put','get'].includes(action))
    if(action==='write') check(owner || g.role==='edit',403)
    if(action==='put') check(owner,403)
    check(req.base===g.version,409)
    if(action==='write') {
      check(req.scope)
      const scope=scopeOf(req.scope,g.root,g.kind)
      check(owner || JSON.stringify(scope)===JSON.stringify(g.scope),403)
      touch(bucket)
      return publish(state,{...g,scope,version:g.version+1},req.box,actor,g)
    }
    const {attachment,index:part}=req
    check(identifier(attachment) && Number.isInteger(part) && part>=0 && part<1048576)
    check(Object.hasOwn(g.media,attachment),403)
    const path=join(media(g,attachment),String(part))
    touch(bucket)
    if(action==='get') {
      check(existsSync(path),404)
      return {box:read(path)}
    }
    const box=sealed(req.box,1500000)
    if(existsSync(path)) check(read(path)===box,409)
    else {
      mkdirSync(media(g,attachment),{recursive:true,mode:0o700})
      save(path,box)
    }
    return {}
  }
  return {execute,prune}
}
