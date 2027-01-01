import {test,expect} from '@playwright/test'
import {readFileSync} from 'node:fs'
import {recordingTimeline} from '../src/recording'

// A synthetic 440 Hz tone, 60 ms per Opus packet. The first cluster holds
// one silent packet. The two following clusters share the same clock jump.
function webm(jump:number,includeLast=false) {
  const hex=(s:string)=>Buffer.from(s,'hex')
  function element(id:string,...body:Buffer[]) {
    const bytes=Buffer.concat(body)
    const length=Buffer.alloc(2)
    length.writeUInt16BE(0x4000+bytes.length)
    return Buffer.concat([hex(id),length,bytes])
  }
  function ms(n:number) {
    const buf=Buffer.alloc(4)
    buf.writeUInt32BE(n)
    return buf
  }
  const tone=Buffer.from('W0ED4LiXWvaKF7BOdOdMVGgC+1nfD9Y11sSSu/3AIaDqHnPZsVX3CFxLIUWj6ANclAKHj6GyBslWFtW/J0C0z6ftRRKaotXNTjliOA0I3/g6ekzR996IAAAA','base64')
  const header=element('1a45dfa3',hex('4286810142f7810142f2810442f381084282847765626d4287810442858102'))
  const duration=Buffer.alloc(4)
  duration.writeFloatBE(jump+3420+(includeLast?60:0))
  const info=element('1549a966',hex('2ad7b1830f4240'),element('4489',duration),
    element('4d80',Buffer.from('Chrome')),element('5741',Buffer.from('Chrome')))
  const tracks=element('1654ae6b',element('ae',hex('d7810173c58101838102'),element('86',Buffer.from('A_OPUS')),
    element('63a2',Buffer.from('OpusHead'),hex('0101000080bb0000000000')),hex('e18db584473b80009f810162648120')))
  const clusters:Buffer[]=[],points:Buffer[]=[]
  let pos=info.length+tracks.length
  for(const [stamp,packets] of [[0,1],[jump+60,28],[jump+1740,29]]) {
    const blocks=Array.from({length:packets},(_,i)=>{
      const block=hex('81000080')
      block.writeInt16BE(i*60,1)
      return element('a3',block,stamp?tone:hex('fb03fffefffefffe'))
    })
    const cluster=element('1f43b675',element('e7',ms(stamp)),...blocks)
    clusters.push(cluster)
    points.push(element('bb',element('b3',ms(stamp)),element('b7',hex('f78101'),element('f1',ms(pos)))))
    pos+=cluster.length
  }
  return Buffer.concat([header,element('18538067',info,tracks,...clusters,element('1c53bb6b',...points))])
}

const broken=webm(11_727_844),correct=webm(0,true)
const recording=(data:Buffer,type='audio/webm')=>new File([Uint8Array.from(data)],'Audio.webm',{type})

test('D-12 · Zeitversatz nur einmal in Dauer, allen Clustern und Sprungmarken korrigieren',async()=>{
  const fixed=await recordingTimeline(recording(broken,'audio/webm;codecs=opus'))
  expect(Buffer.from(await fixed.arrayBuffer()).equals(correct)).toBe(true)
  for(const file of [fixed,recording(webm(0)),recording(webm(150)),recording(broken,'video/webm'),
    recording(broken.subarray(0,-2)),recording(Buffer.alloc(0)),recording(Buffer.from('not a WebM'))])
    expect(await recordingTimeline(file)).toBe(file)
})

for(const record of [false,true]) test('D-12 · Android-Zeitsprung bei '+(record?'neuer Aufnahme':'vorhandenem Anhang'),async({page})=>{
  test.skip(!await page.evaluate(()=>new Audio().canPlayType('audio/webm;codecs=opus')),'WebM-Decoder fehlt')
  if(record) await page.addInitScript(base64=>{
    Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:async()=>new MediaStream()}})
    Object.assign(window,{MediaRecorder:class {
      mimeType='audio/webm;codecs=opus'
      state='recording'
      ondataavailable!:(event:{data:Blob})=>void
      onstop!:()=>void
      constructor(public stream:MediaStream) {}
      start() {}
      stop() {
        this.ondataavailable({data:new Blob([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))])})
        this.onstop()
      }
    }})
  },broken.toString('base64'))
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await page.goto('/')
  await button('Neue Notiz').click()
  await button('Anhängen').click()
  if(record) {
    await page.getByRole('menuitem',{name:'Audio aufnehmen'}).click()
    await button('Aufnahme beenden').click()
  } else {
    const chooser=page.waitForEvent('filechooser')
    await page.getByRole('menuitem',{name:'Datei anhängen'}).click()
    await (await chooser).setFiles({name:'Audio.webm',mimeType:'audio/webm',buffer:broken})
  }
  await page.locator('.attachment').click()
  const audio=page.locator('.fileDisplay audio')
  await expect.poll(()=>audio.evaluate(node=>(node as HTMLAudioElement).duration)).toBeCloseTo(3.48,2)
  const playback=await audio.evaluate(async node=>{
    const response=await fetch((node as HTMLAudioElement).src)
    return Array.from(new Uint8Array(await response.arrayBuffer()))
  })
  expect(Buffer.from(playback).equals(correct)).toBe(true)
  const saving=page.waitForEvent('download')
  const share=page.locator('.viewerTools').getByRole('button',{name:'Teilen',exact:true})
  if(await share.isVisible()) {
    await share.click()
    await button('Auf Gerät sichern').click()
  } else await button('Original sichern').click()
  const original=readFileSync(await (await saving).path())
  expect(original.equals(record?correct:broken)).toBe(true)
})
