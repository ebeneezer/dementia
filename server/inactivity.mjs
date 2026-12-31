// Report only. Missing timestamps never make an account eligible for removal.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

export function expiresAt(last) {
  return last+30*86400000
}

export function review(buckets,timestamps,now=Date.now()) {
  return buckets.map(bucket=>{
    const last=timestamps[bucket]
    if (!Number.isSafeInteger(last) || last<=0 || last>now) return {bucket,status:'unknown'}
    const expires=expiresAt(last)
    return {bucket,last:new Date(last).toISOString(),expires:new Date(expires).toISOString(),
      status:now>=expires?'review':'active'}
  })
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const {buckets,activityPath,dynamic}=JSON.parse(readFileSync(process.argv[2],'utf8'))
  console.log(JSON.stringify(review(dynamic?JSON.parse(readFileSync(activityPath+'.pool')).buckets:buckets,JSON.parse(readFileSync(activityPath,'utf8'))),null,2))
}
