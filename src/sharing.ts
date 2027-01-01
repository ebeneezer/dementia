import {v4 as uuid,v5 as stable,validate} from 'uuid'
import {unlock,type Connection} from './access'
import {issue} from './cloud'
import {Gateway} from './rgw'
import {decryptPart,fileMap,parts} from './media'
import {openBox,sealBox,shareIdentity,decode,encode,type RequestShare} from './shareKeys'
import {checkEdits,mergeEdits,project,validateProjection,type Original,type Scope} from './shareScope'
import type {Note} from './model'
import type {Writer} from './storage'

export type Role='view'|'edit'
export type Share={
  id:string;owner:string;recipient:string;root:string;kind:'note'|'folder';role:Role
  status:'pending'|'accepted';version:number;rights:number;scope?:Scope
}
type Download=Share & {scope:Scope;box:string;envelope:string;baseBox?:string}
type Received={share:Share;entries:Original[];draft?:Original[]}
type Identity=Awaited<ReturnType<typeof shareIdentity>>
const equal=(a:unknown,b:unknown):boolean=>{
  if(a===b) return true
  if(!a || !b || typeof a!=='object' || typeof b!=='object') return false
  const x=a as Record<string,unknown>,y=b as Record<string,unknown>
  return Object.keys(x).length===Object.keys(y).length && Object.keys(x).every(k=>equal(x[k],y[k]))
}

// Shared originals live outside Writer.saved. They cannot enter a backup, be
// uploaded to the recipient's own bucket or collide with local record IDs.
export class Sharing {
  private identity?:Identity
  private readonly call:RequestShare
  private readonly slot:string
  private received=new Map<string,Received>()
  private published=new Map<string,{version:number;records:Map<string,unknown>;attachments:string[]}>()
  private keys=new Map<string,CryptoKey>()
  private waitingFiles=new Map<string,Set<string>>()
  private controls=0
  private queue=Promise.resolve()
  private saving=Promise.resolve()
  private restored=false
  private stopped=false
  private timer?:number
  private listeners=new Set<()=>void>()
  private change=0
  person=''
  shares:Share[]=[]
  error=''
  subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn)}}
  snapshot=()=>this.change
  private changed() {
    this.change++
    this.listeners.forEach(fn=>fn())
  }
  get code() {return this.identity?.code}
  get incoming() {return this.shares.filter(g=>g.recipient===this.person)}
  get outgoing() {return this.shares.filter(g=>g.owner===this.person)}
  entries(id:string) {
    const view=this.received.get(id)
    return view?.draft ?? view?.entries ?? []
  }

  constructor(private writer:Writer,private connection:Connection,private clean:()=>boolean) {
    const {proof,bucket}=connection.access
    if(!proof) throw Error('missing-cloud')
    this.slot=stable('dementia/shared-originals/v1',connection.account)
    this.call=(action,fields)=> {
      if(this.stopped || !navigator.onLine) throw Error('offline')
      return issue('share',proof,{...fields,action,bucket})
    }
  }

  private async identify() {
    if(!this.identity) {
      const conn=this.connection
      const {grant}=await unlock(new Gateway(conn.access),conn.code,conn)
      const identity=await shareIdentity(this.call,grant.keys)
      if(identity.person!==this.person) throw Error('invalid-identity')
      this.identity=identity
      this.changed()
    }
    return this.identity
  }

  private persist() {
    const data=JSON.stringify({person:this.person,items:[...this.received],outgoing:this.outgoing})
    this.saving=this.saving.catch(()=>{}).then(()=>this.writer.store.writeState(this.slot,data))
    return this.saving
  }
  private async restore() {
    if(this.restored) return
    const saved=await this.writer.store.readState(this.slot)
    if(saved) {
      const data=JSON.parse(saved)
      this.person=data.person
      this.received=new Map(data.items)
      this.shares=[...(data.outgoing??[]),...[...this.received.values()].map(view=>view.share)]
      this.changed()
    }
    this.restored=true
  }
  private async list() {
    const {shares,person}=await this.call<{person:string;shares:Share[]}>('list')
    if(!validate(person) || !Array.isArray(shares) || this.stopped) throw Error('invalid-list')
    const previous=this.shares
    const outgoing=this.outgoing
    if(this.person && this.person!==person) {
      this.identity=undefined
      this.keys.clear()
      this.published.clear()
    }
    this.person=person
    this.shares=shares
    let dirty=!equal(outgoing,this.outgoing)
    // Remove revoked content before processing edits. A transport failure
    // never counts as a successful empty list.
    for(const [id,view] of this.received) {
      const next=shares.find(g=>g.id===id && g.recipient===person && g.status==='accepted')
      if(!next) {
        this.received.delete(id)
        dirty=true
      } else {
        // Even when fetching the replacement fails, an item moved out of a
        // shared folder must disappear as soon as the reduced scope is known.
        const allowed=new Set(next.scope?.records)
        const files=new Set(next.scope?.attachments)
        const keep=(entry:Original)=>allowed.has(entry.id) &&
          [...fileMap([entry]).keys()].every(key=>files.has(key))
        const retained=view.entries.filter(keep)
        if(retained.length!==view.entries.length) {
          view.entries=retained
          view.draft=view.draft?.filter(keep)
          dirty=true
        }
        if(view.share.rights!==next.rights || next.role!=='edit' && view.draft) {
          delete view.draft
          view.share={...view.share,role:next.role,rights:next.rights}
          dirty=true
        }
      }
    }
    for(const id of this.keys.keys()) if(!shares.some(g=>g.id===id)) {
      this.keys.delete(id)
      this.published.delete(id)
    }
    for(const id of this.waitingFiles.keys()) if(!this.received.has(id)) this.waitingFiles.delete(id)
    if(dirty || !equal(shares,previous)) this.changed()
    if(dirty) await this.persist()
  }
  private async read(g:Share) {
    const data=await this.call<Download>('read',{id:g.id})
    if(data.id!==g.id || data.version!==g.version || data.rights!==g.rights || this.stopped)
      throw Error('access-conflict')
    const key=this.keys.get(g.id) ?? await (await this.identify()).open(g,data.envelope)
    this.keys.set(g.id,key)
    const unpack=async(box:string)=>validateProjection(
      await openBox<Original[]>(key,g.id,box),g.root,g.kind,data.scope)
    const entries=await unpack(data.box)
    const base=data.baseBox ? await unpack(data.baseBox) : undefined
    return {key,entries,base}
  }
  private async write(g:Share,key:CryptoKey,scope:Scope,entries:Original[]) {
    const box=await sealBox(key,g.id,entries)
    return this.call<Share>('write',{id:g.id,base:g.version,scope,box})
  }
  private async upload(g:Share,entries:Original[]) {
    for(const file of fileMap(entries).values()) {
      for(let index=0;index<parts(file);index++) {
        // Let a queued revocation take precedence over a long movie upload.
        if(this.controls) throw Error('interrupted')
        const part=await this.writer.store.readPart(file.id,index)
        if(!part) throw Error('missing-part')
        await decryptPart(file,index,part)
        // The original already has a unique, authenticated file key. Reuse
        // its exact ciphertext for idempotent retries after an interruption.
        const box=encode(part.subarray(0,12))+'.'+encode(part.subarray(12))
        await this.call('put',{id:g.id,base:g.version,attachment:file.id,index,box})
      }
    }
  }
  async readPart(id:string,attachment:string,index:number) {
    const g=this.received.get(id)?.share
    if(!g?.scope?.attachments.includes(attachment)) throw Error('no-grant')
    try {
      const {box}=await this.call<{box:string}>('get',{id,base:g.version,attachment,index})
      if(this.stopped || !this.received.get(id)?.share.scope?.attachments.includes(attachment))
        throw Error('no-grant')
      return decode(box.replace('.',''))
    } catch(e) {
      if(!this.stopped && !String(e).includes('no-grant')) {
        const files=this.waitingFiles.get(id)??new Set<string>()
        files.add(attachment)
        this.waitingFiles.set(id,files)
      }
      throw e
    }
  }

  private async publish(g:Share) {
    if(!this.clean()) return
    const previous=this.published.get(g.id)
    const saved=this.writer.saved
    if(previous?.version===g.version && previous.records.size===saved.size &&
        [...saved].every(([id,item])=>previous.records.get(id)===item)) return
    const records=new Map(saved)
    let local
    try {local=await project([...records.values()],g.root)}
    catch(e) {
      if(String(e).includes('unavailable') || String(e).includes('missing-record')) {
        await this.call('revoke',{id:g.id})
        return
      }
      throw e
    }
    const {entries,base,key}=await this.read(g)
    if(base) {
      const next=await mergeEdits(this.writer.store,base,local.entries,entries)
      for(const item of next) {
        const current=records.get(item.id)
        if(item.kind!=='document' || current?.kind!=='document' || equal(current.blocks,item.blocks)) continue
        if(!this.clean() || this.stopped) return
        const update={...current,blocks:item.blocks,modified:item.modified}
        // Wait for this durable change to reach the owner's normal replica
        // before acknowledging the editor's version on the sharing service.
        if(await this.writer.receive(current,update)) this.writer.onCommit()
        return
      }
    }
    if(!this.clean() || this.stopped || records.size!==saved.size ||
       [...records].some(([id,item])=>saved.get(id)!==item)) return
    const next=base || !equal(entries,local.entries) ? await this.write(g,key,local.scope,local.entries) : g
    if(next!==g) {
      this.shares=this.shares.map(share=>share.id===next.id?next:share)
      this.changed()
      await this.persist()
    }
    if(!equal(previous?.attachments,local.scope.attachments))
      await this.upload(next,local.entries)
    this.published.set(g.id,{version:next.version,records,attachments:local.scope.attachments})
  }

  private async receive(g:Share) {
    const old=this.received.get(g.id)
    if(old?.share.version===g.version && !old.draft) return
    const {entries,key}=await this.read(g)
    if(this.stopped) return
    const draft=old?.draft
    let fresh:Received={share:g,entries}
    if(old && draft && g.role==='edit' && old.share.rights===g.rights) {
      const merged=await mergeEdits(this.writer.store,old.entries,entries,draft)
      checkEdits(entries,merged)
      if(!equal(merged,entries)) fresh={share:await this.write(g,key,g.scope!,merged),entries:merged}
    }
    // More typing during the request stays queued against its original base.
    if(this.stopped || old?.draft!==draft) return
    this.received.set(g.id,fresh)
    this.changed()
    await this.persist()
  }

  edit(id:string,note:Note) {
    const view=this.received.get(id)
    if(!view || view.share.role!=='edit' || this.stopped) throw Error('no-grant')
    const next=(view.draft ?? view.entries).map(item=>item.id===note.id ? note : item)
    checkEdits(view.entries,next)
    view.draft=next
    this.changed()
    void this.persist().catch(()=>{this.error='storage';this.changed()})
    this.schedule(500)
  }

  pending(id:string) {return !!this.received.get(id)?.draft}

  private run<T>(fn:()=>Promise<T>) {
    const task=this.queue.then(async()=>{
      if(this.stopped) throw Error('stopped')
      await this.restore()
      await this.list()
      return fn()
    })
    this.queue=task.then(()=>{},()=>{})
    return task
  }
  connect() {
    return this.run(()=>this.identify())
  }
  invite(root:string,code:string,role:Role='view') {
    return this.run(async()=>{
      const [version,recipient,check,...rest]=code.trim().split('.')
      if(version!=='D3' || !validate(recipient) || !check || rest.length || recipient===this.person)
        throw Error('invalid-contact')
      if(!this.clean()) throw Error('not-clean')
      const identity=await this.identify()
      const records=new Map(this.writer.saved)
      const {entries,scope}=await project([...records.values()],root)
      const kind=entries.find(x=>x.id===root)?.kind==='document'?'note' as const:'folder' as const
      const g={id:uuid(),owner:this.person,recipient,root,kind}
      const {key,ownerBox,recipientBox}=await identity.invite(g,code.trim())
      const box=await sealBox(key,g.id,entries)
      if(!this.clean() || records.size!==this.writer.saved.size ||
          [...records].some(([id,item])=>this.writer.saved.get(id)!==item)) throw Error('not-clean')
      const share=await this.call<Share>('invite',{...g,role,ownerBox,recipientBox,scope,box})
      this.keys.set(g.id,key)
      await this.list()
      this.schedule(0)
      return share
    })
  }
  manage(action:'accept'|'leave'|'role'|'revoke'|'stop',id:string,role?:Role) {
    this.controls++
    return this.run(async()=>{
      await this.call(action,action==='stop'?{root:id}:{id,role})
      await this.list()
      this.schedule(0)
    }).finally(()=>{this.controls--})
  }
  refresh() {
    return this.run(async()=>{
      let failure:unknown
      for(const g of this.shares) {
        try {
          if(g.owner===this.person) await this.publish(g)
          else if(g.status==='accepted') await this.receive(g)
        } catch(e) {failure=e}
      }
      // Publication of an original precedes the last media upload. Recheck
      // only requested previews that were still missing, after checking ACLs.
      for(const [id,files] of this.waitingFiles) {
        const scope=this.received.get(id)?.share.scope
        this.waitingFiles.delete(id)
        for(const file of files) if(scope?.attachments.includes(file))
          window.dispatchEvent(new CustomEvent('media-ready',{detail:file}))
      }
      if(failure) throw failure
    })
  }
  private tick=async()=>{
    if(this.stopped) return
    this.timer=undefined
    const previous=this.error
    try {await this.refresh();this.error=''}
    catch(error) {this.error=String(error)}
    if(this.error!==previous) this.changed()
    // An edit or a wake event during the request already scheduled its own tick.
    if(this.timer===undefined) this.schedule(this.error?6000:document.hidden?15000:this.shares.length?2000:6000)
  }
  private schedule(delay:number) {
    window.clearTimeout(this.timer)
    if(!this.stopped) this.timer=window.setTimeout(this.tick,delay)
  }
  private wake=()=>this.schedule(0)
  start() {
    this.stopped=false
    window.addEventListener('online',this.wake)
    document.addEventListener('visibilitychange',this.wake)
    this.wake()
    return ()=>{
      this.stopped=true
      clearTimeout(this.timer)
      window.removeEventListener('online',this.wake)
      document.removeEventListener('visibilitychange',this.wake)
    }
  }
}
