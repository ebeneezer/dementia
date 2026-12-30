// Report only. Missing timestamps never make an account eligible for removal.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

export function afterMonth(last) {
  const d=new Date(last)
  const day=d.getUTCDate()
  d.setUTCMonth(d.getUTCMonth()+1,1)
  const end=new Date(d)
  end.setUTCMonth(end.getUTCMonth()+1,0)
  d.setUTCDate(Math.min(day,end.getUTCDate()))
  return d.getTime()
}

export function review(buckets,timestamps,now=Date.now()) {
  return buckets.map(bucket=>{
    const last=timestamps[bucket]
    if (!Number.isSafeInteger(last) || last<=0 || last>now) return {bucket,status:'unknown'}
    const expires=afterMonth(last)
    return {bucket,last:new Date(last).toISOString(),expires:new Date(expires).toISOString(),
      status:now>=expires?'review':'active'}
  })
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const {buckets,activityPath}=JSON.parse(readFileSync(process.argv[2],'utf8'))
  console.log(JSON.stringify(review(buckets,JSON.parse(readFileSync(activityPath,'utf8'))),null,2))
}
