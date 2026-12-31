import {expect} from '@playwright/test'
import {createHash,randomBytes} from 'node:crypto'
import {once} from 'node:events'
import QRCode from 'qrcode'
import {storage,http} from '../server/issuer.mjs'
import {action} from './desktop.ts'
import {scanPixels} from './qr.mjs'

// Real short-lived QR session against the issuer. Its only bucket is a
// simulated empty reservation. No account or permanent grant is created.
export async function pairing(page) {
  const service=storage({buckets:['dementia-auto-'+randomBytes(12).toString('hex')]},{
    fetch:async()=>new Response('<Code>NoSuchKey</Code>',{status:404})
  })
  const proof=randomBytes(32).toString('hex')
  const value='D2.A.'+randomBytes(32).toString('base64url')
  const hash=s=>createHash('sha256').update(s).digest('hex')
  const ticket=hash(hash('dementia/qr/v1/'+value))
  await service.execute({op:'reserve',proof})
  const request=action=>service.execute({op:'qr',proof,ticket,action})
  await request('offer')
  const server=http(service).listen(0,'127.0.0.1')
  await once(server,'listening')
  try {
    await page.route('https://dementia.mraus.de/.dementia/v1/storage',async route=>{
      const response=await route.fetch({url:'http://127.0.0.1:'+server.address().port+'/v1/storage'})
      await route.fulfill({response})
    })
    await action(page,'Abgleich').click()
    await scanPixels(page,await QRCode.toDataURL(value,{scale:8,margin:4}))
    await expect.poll(()=>request('pending')).toMatchObject({scanned:true,device:'Windows'})
    await action(page,'Abbrechen').click()
    await expect.poll(()=>request('pending')).toMatchObject({pending:false})
    await page.evaluate(()=>Object.defineProperty(navigator,'mediaDevices',{value:undefined}))
    if(!await action(page,'Code scannen').count()) await action(page,'Abgleich').click()
    await action(page,'Code scannen').click()
    await action(page,'Code eingeben').click()
    await expect(page.getByLabel('Geräte- oder Wiederherstellungscode')).toBeEditable()
    await action(page,'Abbrechen').click()
    console.log('Windows am Vergabedienst, Abbruch und Gerätecode ohne Kamera OK')
  } finally {
    server.close()
    server.closeAllConnections()
  }
}
