import { AwsClient } from 'aws4fetch'
import { validate as isUuid } from 'uuid'
import { endpoint as cloudEndpoint, issue } from './cloud'
import type { Stored } from './model'
export interface Codec {
  seal(json: string): Uint8Array | Promise<Uint8Array>
  open(id: string, bytes: Uint8Array): string | Promise<string>
}

// The caller supplies short-lived, bucket-scoped credentials and a separate
// data key. Neither belongs in a build-time environment variable or S3 object.
export interface GatewayAccess {
  endpoint: string
  bucket: string
  region: string
  accessKeyId: string
  secretAccessKey: string
  sessionToken?: string
  proof?: never
}
export interface CloudAccess {
  endpoint:string
  bucket:string
  region:string
  proof:string
}
export type Access = GatewayAccess | CloudAccess
export interface RemoteRecord { entry: Stored; etag: string }
export interface Revision { id: string; etag: string; size?: number }

// Bound both HTTPS requests and native decryption jobs. All readers must
// finish before the caller can release a vault or change accounts.
export async function readRecords(remote: RgwStore, ids: string[], progress?: (done: number) => void) {
  const records: RemoteRecord[] = []
  let next=0, done=0
  // Refill each free slot immediately. On failure drain all in-flight reads
  // before the caller can close the codec. Preserve the original listing order.
  async function worker() {
    try {
      while (next<ids.length) {
        const i=next++
        records[i]=await remote.read(ids[i])
        done++
        if (done%4===0 || done===ids.length) progress?.(done)
      }
    } catch (error) {
      next=ids.length
      throw error
    }
  }
  const results=await Promise.allSettled(Array.from({length:Math.min(4,ids.length)},worker))
  for (const result of results) if (result.status==='rejected') throw result.reason
  return new Map(ids.map((id,i)=>[id,records[i]]))
}

const root = 'dementia/v1/'
const prefix = root + 'records/'
const media = root + 'media/'
function partPath(id:string,part:number) {
  if(!isUuid(id) || !Number.isSafeInteger(part) || part<0 || part>=1048576) throw Error('invalid-part')
  return '/'+media+id+'/'+part
}
const manifest = root + 'access'
const tag = (s: string | null) => {
  if (!s || !/^"[a-f0-9]{32}(-[0-9]+)?"$/i.test(s)) throw new Error('rgw-etag')
  return s
}

function objectKey(id: string) {
  if (!isUuid(id) || id !== id.toLowerCase()) throw new Error('rgw-id')
  return prefix + id
}

export class Gateway {
  readonly scope: string
  private readonly client?: AwsClient
  readonly cloud?: CloudAccess

  constructor(access: Access) {
    const { endpoint, bucket } = access
    for (const field of [endpoint,bucket,access.region]) {
      if (typeof field !== 'string' || !field.trim()) throw new Error('rgw-settings')
    }
    const url = new URL(endpoint)
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if ((url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) ||
        url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
        !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) || bucket.includes('..')) {
      throw new Error('rgw-endpoint')
    }
    this.scope = url.origin + '/' + bucket
    if (access.proof !== undefined) {
      if (endpoint!==cloudEndpoint || !/^dementia-auto-[a-f0-9]{24}$/.test(bucket) ||
          !/^[a-f0-9]{64}$/.test(access.proof)) throw new Error('rgw-settings')
      this.cloud=access
    } else {
      if (!access.accessKeyId?.trim() || !access.secretAccessKey?.trim()) throw new Error('rgw-settings')
      this.client = new AwsClient({ ...access, service: 's3', retries: 0 })
    }
  }

  protected async request(path: string, init?: RequestInit) {
    const options:RequestInit = {
      ...init, credentials: 'omit', cache: 'no-store', redirect: 'error',
      referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20000),
    }
    if(this.cloud) {
      const headers=new Headers(init?.headers)
      const signature=await issue('sign',this.cloud.proof,{
        bucket:this.cloud.bucket,path,method:init?.method ?? 'GET',
        condition:headers.get('if-none-match') ?? headers.get('if-match'),
        digest:headers.get('x-amz-content-sha256'),
      })
      for (const name of ['authorization','x-amz-date','x-amz-content-sha256']) {
        const value=signature.headers?.[name]
        if(typeof value!=='string') throw new Error('cloud-invalid')
        headers.set(name,value)
      }
      options.headers=headers
    }
    const result = this.client ? await this.client.fetch(this.scope+path,options) : await fetch(this.scope+path,options)
    if (!result.ok && !(init?.method === 'PUT' && [409, 412].includes(result.status))) {
      if (init?.method === 'PUT' && [400,403,413,507].includes(result.status)) {
        const code = new DOMParser().parseFromString(await result.text(),'application/xml')
          .querySelector('Error > Code')?.textContent
        if (code === 'QuotaExceeded' || code === 'UserQuotaExceeded' || result.status === 507) {
          throw new Error('cloud-quota')
        }
      }
      throw new Error('rgw-http-' + result.status)
    }
    return result
  }

  // LIST is paginated, and is not a transaction. A later GET supplies its
  // own ETag. Never interpret a missing listing entry as a deletion.
  async *list(pageSize = 1000, includeAccess = false, onPart?:(key:string,size?:number)=>void): AsyncGenerator<Revision> {
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 1000) throw new Error('rgw-page')
    const query = new URLSearchParams({'list-type': '2', prefix:includeAccess ? root : prefix, 'max-keys': String(pageSize)})
    const tokens = new Set<string>()
    for (;;) {
      const result = await this.request('?' + query.toString())
      const page = new DOMParser().parseFromString(await result.text(), 'application/xml')
      const more = page.querySelector('IsTruncated')?.textContent
      if (page.documentElement.localName !== 'ListBucketResult' || page.querySelector('parsererror') ||
          (more !== 'true' && more !== 'false')) throw new Error('rgw-list')
      for (const item of page.querySelectorAll('Contents')) {
        const key = item.querySelector('Key')?.textContent ?? ''
        const raw = item.querySelector('Size')?.textContent
        const size = raw && /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : undefined
        if (this.cloud && includeAccess && key===root+'claim') {
          yield {id:'claim',size,etag:tag(item.querySelector('ETag')?.textContent ?? null)}
          continue
        }
        if (includeAccess && key === manifest) {
          yield {id:'account', size, etag:tag(item.querySelector('ETag')?.textContent ?? null)}
          continue
        }
        if (includeAccess && key.startsWith(media)) {
          onPart?.(key.slice(media.length),size)
          continue
        }
        if (!key.startsWith(prefix)) continue
        const id = key.slice(prefix.length)
        if (key !== objectKey(id)) throw new Error('rgw-path')
        yield {id, size, etag: tag(item.querySelector('ETag')?.textContent ?? null)}
      }
      if (more === 'false') return
      const next = page.querySelector('NextContinuationToken')?.textContent
      if (!next || tokens.has(next)) throw new Error('rgw-pagination')
      tokens.add(next)
      query.set('continuation-token', next)
    }
  }

  protected async put(path: string, bytes: Uint8Array<ArrayBuffer>, base: string | null) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    const headers = new Headers({
      'Content-Type': 'application/octet-stream',
      'X-Amz-Content-Sha256': Array.from(digest, b => b.toString(16).padStart(2, '0')).join(''),
    })
    if (base === null) headers.set('If-None-Match', '*')
    else headers.set('If-Match', tag(base))
    const result = await this.request(path, {method: 'PUT', headers, body: bytes})
    return result
  }

  async createPart(id:string,part:number,bytes:Uint8Array<ArrayBuffer>) {
    const result=await this.put(partPath(id,part),bytes,null)
    if(result.ok) tag(result.headers.get('etag'))
    return result.ok
  }
  async getPart(id:string,part:number,length:number) {
    const result=await this.request(partPath(id,part))
    if(result.headers.has('content-length') && Number(result.headers.get('content-length'))!==length) throw Error('invalid-part')
    return new Uint8Array(await result.arrayBuffer())
  }

  async access() {
    const result = await this.request('/' + manifest)
    return {etag:tag(result.headers.get('etag')), data:await result.json()}
  }

  async publish(data: unknown, base: string | null) {
    if(this.cloud) return tag((await issue('publish',this.cloud.proof,{bucket:this.cloud.bucket,data,base})).etag)
    const bytes = new TextEncoder().encode(JSON.stringify(data))
    const result = await this.put('/' + manifest, bytes, base)
    if (!result.ok) throw new Error('access-conflict')
    return tag(result.headers.get('etag'))
  }
}

export class RgwStore extends Gateway {
  constructor(access: Access, private readonly vault: Codec) { super(access) }

  private async download(id: string) {
    const result = await this.request('/' + objectKey(id))
    const etag = tag(result.headers.get('etag'))
    const bytes = new Uint8Array(await result.arrayBuffer())
    return {json: await this.vault.open(id, bytes), etag}
  }

  async read(id: string): Promise<RemoteRecord> {
    const {json, etag} = await this.download(id)
    return {entry: JSON.parse(json), etag}
  }

  // Null means "create". Every replacement requires the ETag that was
  // actually read by the caller, including replacements by a tombstone.
  async write(entry: Stored, base: string | null): Promise<
    {status: 'saved'; etag: string} | {status: 'conflict'; remote: RemoteRecord}
  > {
    const path = '/' + objectKey(entry.id)
    const bytes = new Uint8Array(await this.vault.seal(JSON.stringify(entry)))
    const result = await this.put(path,bytes,base)
    if (!result.ok) {
      // A lost response followed by a retry can also produce a 412. Compare
      // the authenticated records in the Rust codec's canonical field order.
      const {json, etag} = await this.download(entry.id)
      if (await this.vault.open(entry.id, bytes) !== json) {
        return {status: 'conflict', remote: {entry: JSON.parse(json), etag}}
      }
      return {status: 'saved', etag}
    }
    return {status: 'saved', etag: tag(result.headers.get('etag'))}
  }
}
