import { changeDevice, createAccount, createCodec, parse, recovery, resetOwner, unlock, type Connection, type Grant } from './access'
import { allocate, issue } from './cloud'
import { Gateway, RgwStore, type Access } from './rgw'
import { Replica, type Conflict } from './replica'
import type { Writer } from './storage'

export function explanation(error: unknown) {
  const reason = String(error)
  if (reason.includes('cloud-full')) return 'Alle Plätze sind vergeben. Ihre Notizen bleiben lokal. Sie können einen Gerätecode verwenden.'
  if (reason.includes('cloud-busy')) return 'Die Vergabe ist ausgelastet. Dementia versucht es später erneut.'
  if (reason.includes('cloud-quota')) return 'Das Speicherkontingent ist ausgeschöpft. Lokale Änderungen bleiben erhalten.'
  if (reason.includes('other-account')) return 'Dieses Gerät enthält bereits Daten eines anderen Bestands. Verwenden Sie ein leeres Profil.'
  if (/no-grant|invalid-code/.test(reason)) return 'Freigabe fehlt oder Code ungültig. Prüfen Sie die Freigabe am Hauptgerät.'
  if (/bucket-in-use|access-conflict/.test(reason)) return 'Der Speicher ist belegt oder die Freigaben wurden geändert. Bitte prüfen Sie den aktuellen Stand.'
  if (/rgw-http-40[13]/.test(reason)) return 'Zugang abgelehnt. Bitte S3-Zugang und Gerätezeit prüfen.'
  if (/rgw-settings|rgw-endpoint|Invalid URL/.test(reason)) return 'Bitte HTTPS-Adresse, Bucket und Zugangsdaten prüfen.'
  if (/invalid-grant|decryption|unsupported/.test(reason)) return 'Der Stand im Speicher konnte nicht geprüft werden. Die lokale Kopie bleibt erhalten.'
  if (reason.includes('profile-in-use')) return 'Schließen Sie die anderen Dementia-Tabs und laden Sie die Seite neu.'
  if (reason.includes('profile-lock')) return 'Dieser Browser unterstützt keine sichere Sperre für den Abgleich.'
  if (reason.includes('not-clean')) return 'Es gibt noch unbestätigte Änderungen. Bitte zuerst den Abgleich abschließen.'
  if (reason.includes('conflict-changed')) return 'Der Stand hat sich geändert. Prüfen Sie beide Fassungen erneut.'
  if (reason.includes('missing-account')) return 'Die Gerätefreigabe fehlt im Speicher. Die lokale Kopie bleibt erhalten.'
  if (/storage|QuotaExceeded/.test(reason)) return 'Zu wenig lokaler Speicher. Änderungen bleiben ausstehend.'
  return 'Abgleich unterbrochen. Dementia versucht es automatisch erneut.'
}

export class Sync {
  connection?: Connection
  devices?: {id:string; name:string}[]
  replica?: Replica
  problem = ''
  ready = false
  enrolling = false
  usage?: {bytes:number; objects:number}
  private onChange = () => {}
  subscribe = (listener:()=>void) => {
    this.onChange = listener
    return () => {this.onChange = () => {}}
  }
  snapshot = () => JSON.stringify([this.status,this.problem,this.devices,this.connection?.generation,this.enrolling,this.usage,
    this.replica?.blocked.size,Array.from(this.replica?.conflicts.values() ?? [],c => [c.etag,c.local.revision])])
  private gateway?: Gateway
  private remote?: RgwStore
  private codec?: Awaited<ReturnType<typeof createCodec>>
  private grantTag?: string
  private timer?: ReturnType<typeof setTimeout>
  private deadline = 0
  private running?: Promise<void>
  private again = false
  private backoff = 0
  private stopped = false
  private retrySetup?: ReturnType<typeof setTimeout>
  private setupCode?: string
  private lastRead = 0

  constructor(readonly writer: Writer) {}

  get status() {
    if (this.enrolling) return 'Speicher wird verbunden …'
    if (!this.connection) return this.problem ? 'Abgleich prüfen' : 'Abgleich einrichten'
    if (this.problem) return 'Abgleich unterbrochen'
    if (this.replica?.conflicts.size) return 'Konflikt prüfen'
    if (this.replica?.blocked.size) return 'Änderungen ausstehend'
    if (!this.ready || this.replica?.pending.size || this.writer.dirty) return 'Wird abgeglichen …'
    return 'Abgeglichen'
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
      first.name==='Notizen' && !first.parent && !first.trashed
  }

  private retry = () => { void this.automatic() }
  private cancelSetup() {
    clearTimeout(this.retrySetup)
    window.removeEventListener('online',this.retry)
  }
  async automatic() {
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
      const access=await allocate(this.setupCode,true)
      await this.connect(access,this.setupCode,true)
    } catch (error) {
      this.problem=explanation(error)
      if (!/cloud-full|invalid-grant|no-grant|profile-|bucket-in-use/.test(String(error))) {
        this.backoff=Math.min(60000,this.backoff*2 || 2000)
        this.retrySetup=setTimeout(this.retry,this.backoff)
        window.addEventListener('online',this.retry)
      }
    } finally {
      this.enrolling=false
      this.onChange()
    }
  }

  async pair(code:string) {
    parse(code)
    await this.connect(await allocate(code,false),code,false)
  }

  noteRead() {
    const cloud=this.gateway?.cloud
    if(!cloud || document.hidden || Date.now()-this.lastRead<60000) return
    this.lastRead=Date.now()
    void issue('active',cloud.proof,{bucket:cloud.bucket}).catch(()=>{this.lastRead=0})
  }

  async connect(access:Access, code:string, create:boolean) {
    if (this.enrolling && code!==this.setupCode) throw new Error('not-clean')
    this.cancelSetup()
    if (this.writer.dirty) throw new Error('not-clean')
    await this.writer.store.alone?.()
    const gateway = new Gateway(access)
    const switching = !!this.connection && this.connection.access.bucket!==access.bucket
    if (switching && !this.pristine) throw new Error('other-account')
    const grant = create ? await createAccount(gateway,code) : (await unlock(gateway,code,switching ? undefined : this.connection)).grant
    if (switching && (!this.pristine || this.writer.dirty)) throw new Error('other-account')
    const first = this.writer.saved.values().next().value
    const empty = !create && this.pristine
    const connection:Connection = {access,code,account:grant.account,generation:grant.generation,
      placeholder:this.connection?.placeholder ?? (empty ? first?.id : undefined)}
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

  private async activate(connection:Connection) {
    this.cancelSetup()
    this.setupCode=undefined
    this.usage=undefined
    this.lastRead=0
    this.replica = undefined
    this.connection = connection
    this.gateway = new Gateway(connection.access)
    this.grantTag = undefined
    this.devices = undefined
    this.remote = undefined
    this.codec?.close()
    this.codec = undefined
    this.ready = false
    const replica = new Replica(this.writer,connection.account,connection.placeholder)
    await replica.load()
    this.replica = replica
    this.backoff = 0
    this.problem = ''
    this.writer.onCommit = () => {
      if (!this.backoff) this.schedule(70)
      this.onChange()
    }
    window.addEventListener('online',this.wake)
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
    const codec = await createCodec(grant.keys)
    this.codec?.close()
    this.codec = codec
    this.remote = new RgwStore(connection.access,codec)
    this.grantTag = etag
    this.devices = grant.devices?.map(({id,name}) => ({id,name}))
  }

  private async round() {
    // Never publish edits made after we started checking the grant. An
    // intervening revocation may require a new key for those edits.
    const candidates = this.replica!.pending
    const index = new Map<string,string>()
    let bytes=0
    for await (const {id,etag,size} of this.gateway!.list(1000,true)) {
      index.set(id,etag)
      bytes+=size===undefined ? NaN : Math.ceil(size/4096)*4096
    }
    if (!index.has('account')) throw new Error('missing-account')
    if (Number.isSafeInteger(bytes)) this.usage={bytes,objects:index.size}
    if (index.get('account') !== this.grantTag) {
      const {grant,etag} = await unlock(this.gateway!,this.connection!.code,this.connection)
      await this.refresh(grant,etag)
    }
    index.delete('account')
    index.delete('claim')
    await this.replica!.round(this.remote!,index,candidates)
  }

  private schedule(ms:number) {
    if (this.stopped || !this.replica) return
    if (this.running) { this.again = true; return }
    if (this.timer && ms && this.deadline <= Date.now() + ms) return
    this.deadline = Date.now() + ms
    clearTimeout(this.timer)
    this.timer = setTimeout(() => { void this.flush() },ms)
  }

  private wake = () => this.schedule(0)
  async flush() {
    if (this.stopped || !this.replica) return
    if (this.running) { this.again = true; return this.running }
    clearTimeout(this.timer)
    this.timer = undefined
    this.running = this.round().then(() => {
      this.problem = ''
      this.backoff = 0
      this.ready = true
    },error => {
      this.problem = explanation(error)
      this.backoff = Math.min(60000,this.backoff * 2 || 1000)
    }).finally(() => {
      this.running = undefined
      this.schedule(this.backoff || (this.again ? 0 : document.hidden ? 15000 : 400))
      this.again = false
      this.onChange()
    })
    return this.running
  }

  private async pause() {
    this.stopped = true
    clearTimeout(this.timer)
    await this.running
  }
  private resume() {
    this.stopped = false
    this.wake()
  }
  async manage(operation:{add:string}|{remove:string}) {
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
  async resolve(conflict:Conflict, choice:'local'|'remote'|'both') {
    await this.pause()
    try { await this.replica!.resolve(conflict,choice) }
    finally { this.resume() }
  }
  async logout() {
    await this.flush()
    await this.pause()
    try {
      if (!this.replica || !this.ready || this.problem || this.writer.dirty || this.replica.pending.size ||
          this.replica.conflicts.size || this.replica.blocked.size) throw new Error('not-clean')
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
