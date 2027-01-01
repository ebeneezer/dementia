import workerUrl from '../wasm/obsidian.worker.js?url'
import {german,t} from '../language'
import type {Source,Section} from '../onenote/source'

export const formats={
  markdown:['Obsidian / Markdown','.md · .txt · .zip'],
  evernote:['Evernote','.enex'],
  keep:['Google Keep','.json · .zip'],
  notion:['Notion','HTML · .zip'],
  bear:['Bear','.bear2bk · .zip'],
  'apple-journal':['Apple Journal','.html'],
  'samsung-notes':['Samsung Notes','.sdocx · .zip'],
  logseq:['Logseq','.md'],
  'roam-json':['Roam Research','.json'],
  textbundle:['TextBundle','.textpack · .zip'],
  tomboy:['Tomboy / Gnote','.note'],
  csv:['CSV','.csv'],
  html:['HTML','.html · .zip']
} as const
export type Format=keyof typeof formats
export type Provider='onenote'|'apple'|Format
export function rootName(id:Provider) {
  switch(id) {
    case 'onenote':return 'OneNote'
    case 'apple':return t('Apple Notizen')
    case 'markdown':return 'Obsidian'
    case 'tomboy':return 'Tomboy'
    default:return formats[id][0]
  }
}

type Output={sections:Section[];files:Blob[];skipped:string[];failed:string[]}
export async function obsidian(id:Format,files:File[],signal:AbortSignal):Promise<Source> {
  signal.throwIfAborted()
  const items=files.map(file=>({file,path:file.webkitRelativePath||file.name}))
  if(files.length>10000||items.some(x=>x.path.split('/').length>100)||
    files.reduce((total,file)=>total+file.size,0)>256_000_000) throw Error('large-file')
  const worker=new Worker(workerUrl,{type:'module'})
  try {
    const data=await new Promise<Output>((resolve,reject)=>{
      signal.addEventListener('abort',()=>reject(signal.reason),{once:true})
      worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data)
      worker.onmessageerror=worker.onerror=()=>reject(Error('unreadable'))
      worker.postMessage({id,items,language:german?'de':'en'})
    })
    const errors=(title:string,names:string[])=>names.map(name=>title+' · '+name)
    const fileErrors=[...errors(t('Fehlgeschlagen'),data.failed),...errors(t('Übersprungen'),data.skipped)]
    if(!data.sections.length && !fileErrors.length) fileErrors.push(t('Keine lesbaren Notizen gefunden.'))
    return {sections:data.sections,warnings:0,fileErrors,batch:true,
      pages:async section=>section.pages!,content:async page=>page.html!,
      async resource(url,signal) {
        signal.throwIfAborted()
        const index=/^local:(\d+)$/.exec(url)?.[1]
        const blob=index && data.files[Number(index)]
        if(!blob) throw Error('missing')
        if(blob.size>128_000_000) throw Error('large-file')
        return blob
      }}
  } finally {worker.terminate()}
}
