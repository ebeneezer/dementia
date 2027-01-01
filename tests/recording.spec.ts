import {test,expect} from '@playwright/test'
import {readFileSync} from 'node:fs'
import {recordingTimeline} from '../src/recording'
import {webm} from './recording-fixture.mjs'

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
