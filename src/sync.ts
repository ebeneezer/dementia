import {t} from './language'
import {MediaQueue,prepareFiles} from './media'
import { changeDevice, createAccount, createCodec, parse, recovery, resetOwner, unlock, type Connection, type Grant } from './access'
import { allocate, issue, proofFor } from './cloud'
import { Gateway, readRecords, RgwStore, type Access, type RemoteRecord } from './rgw'
import { hierarchy, trashContents, upgrade, type Entry } from './model'
import { Replica, type Conflict } from './replica'
import type { Writer } from './storage'

export function explanation(error: unknown) {
  const reason = String(error)
  if (reason.includes('already-joined')) return t('Dieses Gerät ist bereits das Hauptgerät dieses Bestands.')
  if (reason.includes('qr-expired')) return t('Dieser QR-Code ist abgelaufen oder wurde schon verwendet. Bitte einen neuen anzeigen.')
  if (reason.includes('invalid-qr')) return t('Das ist kein gültiger Dementia-QR-Code.')
  if (reason.includes('qr-source')) return t('Bitte mit einem bereits verbundenen Gerät scannen.')
  if (reason.includes('invalid-folder-tree')) return t('Der Zielbestand ist unvollständig. Bitte zuerst das andere Gerät abgleichen.')
  if (reason.includes('cloud-busy')) return t('Die Vergabe ist ausgelastet. Dementia versucht es später erneut.')
  if (reason.includes('cloud-quota')) return t('Das Speicherkontingent ist ausgeschöpft. Lokale Änderungen bleiben erhalten.')
  if (reason.includes('other-account')) return t('Dieses Gerät enthält bereits Daten eines anderen Bestands. Verwenden Sie ein leeres Profil.')
  if (/no-grant|invalid-code/.test(reason)) return t('Freigabe fehlt oder Code ungültig. Prüfen Sie die Freigabe am Hauptgerät.')
  if (/bucket-in-use|access-conflict/.test(reason)) return t('Der Speicher ist belegt oder die Freigaben wurden geändert. Bitte prüfen Sie den aktuellen Stand.')
  if (/rgw-http-40[13]/.test(reason)) return t('Zugang abgelehnt. Bitte S3-Zugang und Gerätezeit prüfen.')
  if (/rgw-settings|rgw-endpoint|Invalid URL/.test(reason)) return t('Bitte HTTPS-Adresse, Bucket und Zugangsdaten prüfen.')
  if (/invalid-grant|decryption|unsupported/.test(reason)) return t('Der Stand im Speicher konnte nicht geprüft werden. Die lokale Kopie bleibt erhalten.')
  if (reason.includes('profile-in-use')) return t('Schließen Sie die anderen Dementia-Tabs und laden Sie die Seite neu.')
  if (reason.includes('profile-lock')) return t('Dieser Browser unterstützt keine sichere Sperre für den Abgleich.')
  if (reason.includes('not-clean')) return t('Es gibt noch unbestätigte Änderungen. Bitte zuerst den Abgleich abschließen.')
  if (reason.includes('conflict-changed')) return t('Der Stand hat sich geändert. Prüfen Sie beide Fassungen erneut.')
  if (reason.includes('missing-account')) return t('Die Gerätefreigabe fehlt im Speicher. Die lokale Kopie bleibt erhalten.')
  if (/storage|QuotaExceeded/.test(reason)) return t('Zu wenig lokaler Speicher. Änderungen bleiben ausstehend.')
  return t('Abgleich unterbrochen. Dementia versucht es automatisch erneut.')
}

export class Sync {
  connection?: Connection
  devices?: {id:string; name:string}[]
  replica?: Replica
  problem = ''
  ready = false
  enrolling = false
  progress = ''
  reserved = false
  revoked = false
  usage?: {bytes:number; objects:number}
  private onChange = () => {}
  subscribe = (listener:()=>void) => {
    this.onChange = listener
    return () => {this.onChange = () => {}}
  }
  snapshot = () => JSON.stringify([this.status,this.problem,this.devices,this.connection?.generation,this.enrolling,this.reserved,this.usage,this.progress,this.revoked,
    this.replica?.blocked.size,Array.from(this.replica?.conflicts.values() ?? [],c => [c.etag,c.local.revision])])
  private gateway?: Gateway
  private remote?: RgwStore
  private codec?: Awaited<ReturnType<typeof createCodec>>
  private grantTag?: string
  private timer?: ReturnType<typeof setTimeout>
  private deadline = 0
  private typingUntil = 0
  private checkpoint = 0
  private fastUntil = 0
  private pollDelay = 1500
  private running?: Promise<void>
  private again = false
  private backoff = 0
  private stopped = false
  private retrySetup?: ReturnType<typeof setTimeout>
  private setupCode?: string
  private lastRead = 0
  private initial?: Map<string,RemoteRecord>
  private inserting=0

  constructor(readonly writer: Writer) {}

  // Persist every edit immediately. Only the automatic network round waits
  // for a pause in typing, including polls already queued before this edit.
  // Never starve incoming changes or grant checks during continuous input.
  edit(entry:Entry) {
    const now=performance.now()
    if(now>=this.typingUntil) this.checkpoint=now+5000
    this.typingUntil=this.insertingFiles ? 0 : Math.min(now+500,this.checkpoint)
    this.writer.write(entry)
  }

  get insertingFiles() {return this.inserting>0}

  fileActivity(delta:number) {
    this.inserting+=delta
    this.onChange()
  }

  // The status indicator and both backup controls must agree, in every language.
  get canBackup() {
    return !!this.connection && !!this.replica && this.ready && navigator.onLine &&
      !this.enrolling && !this.reserved && !this.problem && !this.revoked &&
      !this.inserting && this.clean
  }

  get status() {
    if (this.enrolling) return t('Speicher wird verbunden …')
    if (this.reserved && !this.problem) return t('Bereit')
    if (!this.connection) return this.problem ? t('Abgleich prüfen') : t('Abgleich einrichten')
    if (this.problem || !navigator.onLine) return t('Abgleich unterbrochen')
    if (this.replica?.conflicts.size) return t('Konflikt prüfen')
    if (this.replica?.blocked.size) return t('Änderungen ausstehend')
    if(this.replica?.media?.failed) return t('Anhang ausstehend')
    if(this.replica?.media?.busy) return t('Anhänge werden abgeglichen …')
    return this.canBackup ? t('Abgeglichen') : t('Wird abgeglichen …')
  }

  async start() {
    try {
      const stored = await this.writer.store.readState('account')
      const state=stored && JSON.parse(stored)
      if (state?.access) return await this.activate(state)
      if (state && !state.pending) throw new Error('invalid-grant')
      if (state?.pending) this.setupCode=state.pending
      else if (!this.pristine || this.writer.store.localOnly) return
      await this.automatic()
    } catch (error) {
      this.problem = explanation(error)
      this.onChange()
    }
  }

  get pristine() {
    const first=this.writer.saved.values().next().value
    return this.writer.saved.size===1 && first?.kind==='directory' && first.revision===1 &&
      ['Notizen','Notes'].includes(first.name) && !first.parent && !first.trashed
  }

  private retry = () => { void this.automatic() }
  private cancelSetup() {
    clearTimeout(this.retrySetup)
    window.removeEventListener('online',this.retry)
  }
  async invitationProof() {
    if(this.revoked) throw new Error('no-grant')
    if(this.connection?.access.proof) return this.connection.access.proof
    if(this.reserved && this.setupCode) return proofFor(this.setupCode)
    throw new Error('qr-source')
  }
  async automatic(promote=false) {
    if (this.connection || this.enrolling) return
    this.cancelSetup()
    this.enrolling=true
    this.problem=''
    this.onChange()
    try {
      await this.writer.store.alone?.()
      // Commit the only recovery secret before the first network request.
      // A retry after a crash must claim exactly the same slot.
      if (!this.setupCode) {
        const pending=recovery()
        await this.writer.store.writeState('account',JSON.stringify({pending}))
        this.setupCode=pending
      }
      if (!navigator.onLine) throw new Error('cloud-offline')
      if (!promote && this.pristine) {
        const {provisional}=await issue('reserve',await proofFor(this.setupCode))
        if (provisional && this.pristine) {
          this.reserved=true
          this.writer.onCommit=()=>queueMicrotask(()=>{
            if (this.reserved && !this.pristine && !this.backoff) void this.automatic(true)
          })
          this.backoff=0
          return
        }
      }
      const access=await allocate(this.setupCode,true)
      await this.connect(access,this.setupCode,true)
    } catch (error) {
      this.problem=explanation(error)
      if (!/invalid-grant|no-grant|profile-|bucket-in-use/.test(String(error))) {
        this.backoff=Math.min(60000,this.backoff*2 || 2000)
        this.retrySetup=setTimeout(this.retry,this.backoff)
        window.addEventListener('online',this.retry)
      }
    } finally {
      this.enrolling=false
      this.onChange()
    }
  }

  async pair(code:string,consent=false) {
    parse(code)
    if(this.enrolling || this.writer.dirty) throw new Error('not-clean')
    this.enrolling=true
    this.cancelSetup()
    this.onChange()
    try {
      const access=await allocate(code,false)
      const gateway=new Gateway(access)
      const same=this.connection?.access.bucket===access.bucket
      const {grant,etag}=await unlock(gateway,code,same?this.connection:undefined)
      if(same) {
        if(this.connection && parse(this.connection.code).id==='owner' && parse(code).id!=='owner') {
          throw new Error('already-joined')
        }
        await this.connect(access,code,false)
        return 'joined'
      }
      if(this.connection && !this.connection.access.proof) throw new Error('other-account')
      if((!this.pristine || this.connection) && !consent) return 'confirm'
      if(this.connection) await this.flush()
      await this.pause()
      await this.writer.store.alone?.()
      if(this.connection && (!this.ready || this.problem || !this.clean)) throw new Error('not-clean')
      // Check the whole remote copy while the old account is still intact.
      // Reuse only records whose ETags still match on the first sync.
      const codec=await createCodec(grant.keys,grant.account)
      let initial:Map<string,RemoteRecord>
      const imports:NonNullable<Connection['imports']>=[]
      try {
        const remote=new RgwStore(access,codec)
        const ids:string[]=[]
        for await(const {id} of gateway.list(1000,true)) {
          if(id==='claim' || id==='account') continue
          if(this.writer.saved.has(id)) throw new Error('other-account')
          ids.push(id)
        }
        initial=await readRecords(remote,ids,done=>{
          this.progress=t('Notizen und Ordner werden geprüft … ')+done+t(' von ')+ids.length
          this.onChange()
        })
        const entries=Array.from(initial.values(),r=>upgrade(r.entry))
        const tree=hierarchy(entries.filter(e=>e.kind==='directory'))
        if(!tree.live.length || entries.some(e=>e.kind==='document' && !tree.byId.has(e.folder))) {
          throw new Error('invalid-folder-tree')
        }
        if(!this.pristine) {
          const names=new Set(tree.live.filter(e=>!e.depth).map(e=>e.folder.name))
          for(const local of this.writer.saved.values()) {
            if(local.kind!=='directory' || local.protection || local.parent || local.trashed || !names.has(local.name)) continue
            const base=['Notizen','Notes'].includes(local.name)?t('Übernommen'):local.name+t(' (übernommen)')
            let to=base
            for(let i=2;names.has(to);i++) to=base+' '+i
            names.add(to)
            imports.push({id:local.id,from:local.name,to})
          }
        }
        if((await gateway.access()).etag!==etag) throw new Error('access-conflict')
      } finally {codec.close()}
      if(this.writer.dirty || !this.writer.canReceive()) throw new Error('not-clean')
      if(!this.pristine && !consent) return 'confirm'
      const connection:Connection={access,code,account:grant.account,generation:grant.generation,
        imports:imports.length ? imports : undefined,
        placeholder:this.pristine ? this.writer.saved.keys().next().value : this.connection?.placeholder,
        release:this.setupCode ? await proofFor(this.setupCode) : this.connection?.release}
      await this.writer.store.writeState('account',JSON.stringify(connection))
      this.progress=t('Notizen werden auf diesem Gerät gesichert …')
      await this.activate(connection,initial,{grant,etag})
      await this.flush()
      return 'joined'
    } finally {
      this.progress=''
      this.enrolling=false
      if(this.stopped) this.resume()
      if(this.setupCode && !this.reserved && this.backoff) this.retrySetup=setTimeout(this.retry,this.backoff)
      this.onChange()
    }
  }

  private get clean() {
    return !this.writer.dirty && !this.replica?.media?.busy && !this.replica?.pending.size && !this.replica?.conflicts.size && !this.replica?.blocked.size
  }

  noteRead() {
    const cloud=this.gateway?.cloud
    if(!cloud || document.hidden || Date.now()-this.lastRead<60000) return
    this.lastRead=Date.now()
    void issue('active',cloud.proof,{bucket:cloud.bucket}).catch(()=>{this.lastRead=0})
  }

  async connect(access:Access, code:string, create:boolean) {
    if (this.writer.dirty && !create) throw new Error('not-clean')
    await this.writer.store.alone?.()
    const gateway = new Gateway(access)
    const switching = !!this.connection && this.connection.access.bucket!==access.bucket
    if (switching && !this.pristine) throw new Error('other-account')
    const grant = create ? await createAccount(gateway,code) : (await unlock(gateway,code,switching ? undefined : this.connection)).grant
    if (switching && (!this.pristine || this.writer.dirty)) throw new Error('other-account')
    const first = this.writer.saved.values().next().value
    const empty = !create && this.pristine
    const connection:Connection = {access,code,account:grant.account,generation:grant.generation,
      placeholder:this.connection?.placeholder ?? (empty ? first?.id : undefined),
      release:this.connection?.release}
    await this.pause()
    try {
      if (switching && (!this.pristine || this.writer.dirty)) throw new Error('other-account')
      await this.writer.store.writeState('account',JSON.stringify(connection))
      await this.activate(connection)
    } catch (error) {
      this.resume()
      throw error
    }
  }

  private async activate(connection:Connection,initial?:Map<string,RemoteRecord>,verified?:{grant:Grant;etag:string}) {
    this.cancelSetup()
    this.reserved=false
    this.revoked=false
    this.initial=initial
    this.setupCode=undefined
    this.usage=undefined
    this.lastRead=0
    this.fastUntil=0
    this.pollDelay=1500
    this.replica = undefined
    this.connection = connection
    this.gateway = new Gateway(connection.access)
    this.grantTag = undefined
    this.devices = undefined
    this.remote = undefined
    this.codec?.close()
    this.codec = undefined
    this.ready = false
    const media=new MediaQueue(this.writer.store,this.gateway,()=>{
      // Local verification and downloads need no extra LIST. Only wake the
      // writer early to publish completed uploads or release a reservation.
      if(media.failed) this.schedule(2500)
      else if(this.replica?.pending.size || this.connection?.release) this.schedule(0)
      this.onChange()
    })
    const replica = new Replica(this.writer,connection.account,connection.placeholder,media)
    await replica.load()
    this.replica = replica
    // The following LIST still checks for a concurrent change or revocation.
    if(verified) await this.refresh(verified.grant,verified.etag)
    this.backoff = 0
    this.problem = ''
    this.writer.onCommit = () => {
      if (!this.backoff) this.schedule(Math.max(70,this.typingUntil-performance.now()))
      this.onChange()
    }
    window.addEventListener('online',this.wake)
    window.addEventListener('offline',this.offline)
    document.addEventListener('visibilitychange',this.wake)
    this.resume()
    this.onChange()
  }

  private async refresh(grant:Grant,etag:string) {
    const connection = this.connection!
    if (grant.generation > connection.generation) {
      const next = {...connection,generation:grant.generation}
      await this.writer.store.writeState('account',JSON.stringify(next))
      this.connection = next
    }
    const codec = await createCodec(grant.keys,grant.account)
    this.codec?.close()
    this.codec = codec
    this.remote = new RgwStore(connection.access,codec)
    this.grantTag = etag
    this.devices = grant.devices?.map(({id,name}) => ({id,name}))
  }

  get deviceLocks() {
    return this.connection && !this.revoked && this.ready && !this.problem && !this.enrolling &&
      !this.stopped && navigator.onLine ? this.codec?.locks : undefined
  }

  private async round() {
    // Rename colliding roots only on the new account. Persist this small
    // migration with the switch so a restart cannot send two "Notizen" roots.
    if(this.connection!.imports) {
      for(const {id,from,to} of this.connection!.imports!) {
        const folder=this.writer.saved.get(id)
        if(folder?.kind==='directory' && folder.name===from &&
            !await this.writer.receive(folder,{...folder,name:to})) throw new Error('not-clean')
      }
      const next={...this.connection!,imports:undefined}
      await this.writer.store.writeState('account',JSON.stringify(next))
      this.connection=next
    }
    // Never publish edits made after we started checking the grant. An
    // intervening revocation may require a new key for those edits.
    const candidates = this.replica!.pending
    const index = new Map<string,string>()
    let bytes=0
    const uploaded=new Set<string>()
    const addPart=(key:string,size?:number)=>{
      uploaded.add(key)
      bytes+=size===undefined ? NaN : Math.ceil(size/4096)*4096
    }
    const gateway=this.gateway!, account=this.connection!
    const list=async()=>{
      for await (const {id,etag,size} of gateway.list(1000,true,addPart)) {
        index.set(id,etag)
        bytes+=size===undefined ? NaN : Math.ceil(size/4096)*4096
      }
    }
    // On cold start both requests are required. A concurrent change of
    // permissions invalidates the prefetched grant before any record I/O.
    const [listing,access]=await Promise.allSettled([
      list(),this.grantTag ? undefined : unlock(gateway,account.code,account)
    ])
    if (listing.status==='rejected') throw listing.reason
    if (!index.has('account')) throw new Error('missing-account')
    if (access.status==='rejected') throw access.reason
    if (Number.isSafeInteger(bytes)) this.usage={bytes,objects:index.size+uploaded.size}
    const grantChanged=index.get('account') !== this.grantTag
    if (grantChanged) {
      const {grant,etag} = access.value && access.value.etag===index.get('account')
        ? access.value : await unlock(gateway,account.code,account)
      await this.refresh(grant,etag)
    }
    index.delete('account')
    index.delete('claim')
    const received=await this.replica!.round(this.remote!,index,candidates,this.initial)
    // Keep active peers responsive. A lone owner need not scan the bucket
    // at typing speed after each local edit.
    if(received || (this.devices?.length!==0 && grantChanged)) {
      this.fastUntil=performance.now()+4000
    }
    this.initial=undefined
    this.replica!.media?.update(this.writer.saved.values(),uploaded)
    const connection=this.connection!
    if(connection.release && this.gateway!.cloud && this.clean && [...index.keys()].some(id=>{
      const folder=this.writer.saved.get(id)
      return folder?.kind==='directory' && !folder.parent && !folder.trashed
    })) {
      await issue('release',this.gateway!.cloud.proof,{reservation:connection.release})
      const next={...connection,release:undefined}
      await this.writer.store.writeState('account',JSON.stringify(next))
      this.connection=next
    }
  }

  private nextPoll() {
    if(document.hidden) return 15000
    const delay=performance.now()<this.fastUntil ? 350 : this.pollDelay
    this.pollDelay=Math.min(3000,delay*2)
    return delay
  }

  private schedule(ms:number) {
    if (this.stopped || !this.replica) return
    if (this.running) { this.again = true; return }
    const deadline=performance.now()+ms
    if (this.timer && ms && this.deadline <= deadline) return
    this.deadline = deadline
    clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer=undefined
      const wait=this.typingUntil-performance.now()
      if(wait>0 && !document.hidden) this.schedule(Math.ceil(wait))
      else void this.flush()
    },ms)
  }

  private wake = () => {
    this.pollDelay=1500
    this.schedule(0)
  }
  private offline = () => {
    this.ready=false
    this.onChange()
  }
  async flush() {
    if (this.stopped || !this.replica) return
    if (this.running) { this.again = true; return this.running }
    clearTimeout(this.timer)
    this.timer = undefined
    this.running = this.round().then(() => {
      this.problem = ''
      this.revoked=false
      this.backoff = 0
      this.ready = navigator.onLine
    },error => {
      if(this.gateway?.cloud && String(error).includes('no-grant')) this.revoked=true
      this.problem = this.revoked ? t('Die Freigabe wurde entzogen oder der Cloud-Bestand ist abgelaufen. Ihre lokale Kopie bleibt erhalten.') : explanation(error)
      this.backoff = Math.min(60000,this.backoff * 2 || 1000)
    }).finally(() => {
      this.running = undefined
      this.schedule(this.backoff || (this.again ? 0 : this.nextPoll()))
      this.again = false
      this.onChange()
    })
    return this.running
  }

  private async pause() {
    this.stopped = true
    clearTimeout(this.timer)
    await this.running
    await this.replica?.media?.pause()
  }
  private resume() {
    this.stopped = false
    this.replica?.media?.resume()
    this.wake()
  }
  async emptyTrash(confirmed:ReturnType<typeof trashContents>) {
    await this.pause()
    try {
      if(this.writer.dirty || this.replica?.conflicts.size || this.enrolling || this.insertingFiles)
        throw Error('not-clean')
      const {entries}=trashContents(this.writer.saved.values())
      if(!entries.length || entries.length!==confirmed.entries.length ||
         entries.some((item,i)=>item!==confirmed.entries[i] || this.replica?.blocked.has(item.id)))
        throw Error('trash-changed')
      // One local transaction, preserving the sync receipts for offline conflicts.
      const modified=Date.now()
      await this.writer.replace(entries.map(({id,revision})=>({id,revision,modified,kind:'deleted',version:2})))
    } finally { this.resume() }
  }

  async protect(entries:Entry[],valid=()=>true) {
    await this.pause()
    try {
      if(!valid() || this.writer.dirty || this.replica?.conflicts.size || this.enrolling) throw Error('not-clean')
      await this.writer.store.alone?.()
      for(const entry of entries) {
        if(this.replica) await this.replica.forgetBase(entry.id)
        else if(await this.writer.store.readState(entry.id)) await this.writer.store.writeState(entry.id,'{}')
      }
      if(!valid()) throw Error('not-clean')
      return await this.writer.replace(entries)
    } finally { this.resume() }
  }

  async manage(operation:{add:string}|{remove:string}) {
    if(this.reserved) await this.automatic(true)
    if(!this.connection) throw new Error('cloud-offline')
    if('add' in operation && this.gateway?.cloud) {
      await this.flush()
      if(!this.ready || this.problem || !this.clean) throw new Error('not-clean')
    }
    await this.pause()
    try { return await changeDevice(this.connection!,operation) }
    finally { this.resume() }
  }
  async renew(code:string) {
    await this.pause()
    try {
      const connection = await resetOwner(this.connection!,code)
      await this.writer.store.writeState('account',JSON.stringify(connection))
      await this.activate(connection)
    } finally { this.resume() }
  }
  // Only an explicit user action can publish a former offline copy. A new
  // recovery secret and account ID keep old grants and receipts separate.
  async rebuild() {
    await this.pause()
    try {
      if (!this.gateway?.cloud || !this.revoked || this.writer.dirty || !this.writer.canReceive() ||
          this.replica?.conflicts.size || this.replica?.blocked.size) throw new Error('not-clean')
      const {proof}=this.gateway.cloud
      try {
        await issue('open',proof)
        throw new Error('access-conflict')
      } catch(error) {
        if(!String(error).includes('no-grant')) throw error
      }
      const pending=recovery()
      await this.writer.store.writeState('account',JSON.stringify({pending}))
      // Reuse the durable setup path even across a crash or a lost response.
      location.reload()
    } catch (error) {
      this.resume()
      throw error
    }
  }
  async resolve(conflict:Conflict, choice:'local'|'remote'|'both',encode?:(entry:Entry)=>Entry) {
    await this.pause()
    try {
      const chosen=choice==='local'?conflict.local:conflict.remote
      if(conflict.installed && chosen.kind==='document' && !chosen.protection) await prepareFiles(this.writer.store,chosen)
      await this.replica!.resolve(conflict,choice,encode)
    }
    finally { this.resume() }
  }
  async restore(install:(store:Writer['store'],empty:string)=>Promise<void>) {
    if(!this.pristine || this.connection || this.writer.dirty || this.enrolling) throw Error('not-empty')
    this.cancelSetup()
    this.enrolling=true
    try {
      await this.writer.store.alone?.()
      const empty=this.writer.saved.keys().next().value!
      await install(this.writer.store,empty)
    } catch(error) {
      this.enrolling=false
      if(this.setupCode && !this.reserved) this.retrySetup=setTimeout(this.retry,2000)
      throw error
    }
  }

  async logout() {
    await this.flush()
    await this.pause()
    try {
      if (!this.replica || !this.clean || (!this.revoked && (!this.ready || this.problem))) throw new Error('not-clean')
      await this.writer.store.logout!()
      this.codec?.close()
      document.documentElement.hidden = true
      location.reload()
    } catch (error) {
      this.resume()
      throw error
    }
  }
}
