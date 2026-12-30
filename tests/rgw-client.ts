import { Replica } from '../src/replica'
import { RgwStore } from '../src/rgw'
import { Writer, type Store } from '../src/storage'
export { RgwStore }
export { openBrowserStore } from '../src/browser'

// The transport fixture shares its bucket with unrelated test keys. Exercise
// only writes and conditional reads here. Full replicas use isolated buckets.
export async function connectReplica(local:Store,remote:RgwStore,status:(s:unknown)=>void) {
  const writer = new Writer(local)
  const replica = new Replica(writer,remote.scope)
  await replica.load()
  let timer: ReturnType<typeof setTimeout>
  let offline = false
  function report() { status({offline,pending:replica.pending.size,conflicts:[...replica.conflicts.keys()]}) }
  async function flush() {
    clearTimeout(timer)
    try { await replica.round(remote); offline = false }
    catch { offline = true; timer = setTimeout(flush,1000) }
    report()
  }
  window.addEventListener('online',flush)
  report()
  return {flush, store:{async save(entry:Parameters<Store['save']>[0]) {
    await local.save(entry)
    writer.saved.set(entry.id,entry)
    report()
  }}}
}
