import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'

// Precache the exact production build, including the lazy WASM module.
const template = await readFile('scripts/service-worker.js', 'utf8')
const hash = createHash('sha256').update(template)
const urls = []
const dist = process.argv[2] || 'dist'
for (const file of (await readdir(dist, { recursive: true, withFileTypes: true }))) {
  if (!file.isFile() || file.name === 'sw.js') continue
  const path = file.parentPath + '/' + file.name
  const url = path.replaceAll('\\', '/').slice(dist.length)
  hash.update(url).update(await readFile(path))
  urls.push(url)
}
await writeFile(dist+'/sw.js', template
  .replace('__VERSION__', hash.digest('hex').slice(0, 20))
  .replace('__ASSETS__', JSON.stringify(urls)))
