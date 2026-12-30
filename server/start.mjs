import {readFileSync} from 'node:fs'
import {http,storage} from './issuer.mjs'
const config=JSON.parse(readFileSync(process.argv[2],'utf8'))
const service=storage(config)
await service.load()
if(config.retention===true) {
  const review=async()=>{
    try {
      const result=await service.maintain()
      if(result?.waiting || result?.finished) console.log('Aufbewahrung',result)
    } catch {console.error('Aufbewahrungsprüfung fehlgeschlagen')}
  }
  await review()
  setInterval(review,60000).unref()
}
http(service).listen(config.port || 8080,config.bind || '127.0.0.1')
