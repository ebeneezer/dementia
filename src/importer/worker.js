// Headless host for the official Obsidian Importer. Like upstream web/app.ts,
// give each run its own memory vault. The worker has no Obsidian account,
// local filesystem or app bridge. Linkedom never loads images or runs scripts.
import './dom'
import 'obsidian-importer/tests/shims/dom'
import {configure,ZipReader} from '@zip.js/zip.js'
import {installNodeShims} from 'obsidian-importer/web/node-shims'
import {MemoryVault} from 'obsidian-importer/web/obsidian/vault'
import {browserApp} from 'obsidian-importer/web/obsidian/metadata'
import {parseFrontMatterBlock,serializeFrontMatter} from 'obsidian-importer/src/util'
import {renderVault} from './render'
import {ImportContext} from 'obsidian-importer/src/import-context'
import {pickedTree,WebPickedFile} from 'obsidian-importer/src/filesystem'
import {DEFAULT_DATA} from 'obsidian-importer/src/plugin-data'
import {setLanguage} from 'obsidian-importer/src/i18n'
import {EvernoteEnexImporter} from 'obsidian-importer/src/formats/evernote-enex'
import {MarkdownImporter} from 'obsidian-importer/src/formats/markdown'
import {HtmlImporter} from 'obsidian-importer/src/formats/html'
import {KeepImporter} from 'obsidian-importer/src/formats/keep-json'
import {NotionImporter} from 'obsidian-importer/src/formats/notion'
import {Bear2bkImporter} from 'obsidian-importer/src/formats/bear-bear2bk'
import {CSVImporter} from 'obsidian-importer/src/formats/csv'
import {parseCSV} from 'obsidian-importer/src/formats/csv/parse'
import {defaultTemplateConfig,defaultNoteTemplate,sanitizeYAMLKey} from 'obsidian-importer/src/formats/csv/convert'
import {RoamJSONImporter} from 'obsidian-importer/src/formats/roam-json'
import {TextbundleImporter} from 'obsidian-importer/src/formats/textbundle'
import {TomboyImporter} from 'obsidian-importer/src/formats/tomboy'
import {AppleJournalImporter} from 'obsidian-importer/src/formats/apple-journal'
import {SamsungNotesImporter} from 'obsidian-importer/src/formats/samsung-notes'
import {LogseqImporter} from 'obsidian-importer/src/formats/logseq'

const importers={
  evernote:EvernoteEnexImporter,markdown:MarkdownImporter,html:HtmlImporter,keep:KeepImporter,
  notion:NotionImporter,bear:Bear2bkImporter,csv:CSVImporter,'roam-json':RoamJSONImporter,
  textbundle:TextbundleImporter,tomboy:TomboyImporter,'apple-journal':AppleJournalImporter,
  'samsung-notes':SamsungNotesImporter,logseq:LogseqImporter
}
installNodeShims()
configure({useWebWorkers:false})
self.fetch=async()=>{throw Error('offline')}

// Count all entries, including nested archives, before a plugin reads them.
const entries=ZipReader.prototype.getEntries
let remaining=256_000_000,count=10000,limit=false
ZipReader.prototype.getEntries=async function(options) {
  const files=await entries.call(this,options)
  for(const entry of files) {
    if(--count<0 || !Number.isSafeInteger(entry.uncompressedSize) || entry.uncompressedSize<0 ||
      (remaining-=entry.uncompressedSize)<0 || entry.filename.split(/[/\\]/).length>100) {
      limit=true
      throw Error('large-file')
    }
  }
  return files
}

async function run({id,items,language}) {
  setLanguage(language)
  const vault=new MemoryVault()
  let data=structuredClone(DEFAULT_DATA)
  const host={sourceEl:null,outputEl:null,optionsEl:null,importerId:id,abortController:new AbortController(),
    plugin:{async loadData(){return data},async saveData(value){data=value},registerAuthCallback(){}}}
  const ctx=new ImportContext()
  const app=browserApp(vault)
  // Bear updates tags and modification times after writing the body.
  vault.append=async(file,text,options)=>vault.modify(file,await vault.read(file)+text,options)
  vault.process=async(file,edit,options)=>vault.modify(file,edit(await vault.read(file)),options)
  app.fileManager.processFrontMatter=async(file,update)=>{
    const text=await vault.read(file)
    const parsed=parseFrontMatterBlock(text)
    const fields=parsed?.frontMatter??{}
    update(fields)
    await vault.modify(file,serializeFrontMatter(fields)+(parsed?.body??text))
  }
  const importer=new importers[id](app,host)
  await importer.ready
  if(importer.notAvailable) throw Error('unsupported')
  const sources=items.map(({file,path})=>({file:new WebPickedFile(file,path),path}))
  importer.files=sources.map(s=>s.file)
  if(items.some(({path})=>path.includes('/'))) importer.chosen=pickedTree(sources)
  importer.outputLocation='Import'
  if(id==='csv') {
    const {headers,rows}=parseCSV(await importer.files[0].readText(),true)
    importer.csvHeaders=headers
    importer.csvRows=rows
    importer.config=defaultTemplateConfig(headers,sanitizeYAMLKey)
    importer.inlineTemplate=defaultNoteTemplate(headers,sanitizeYAMLKey)
  }
  importer.indexImportedNotes()
  await importer.import(ctx)
  await importer.finalizeMarkdownOutput(ctx)
  if(limit) throw Error('large-file')
  return {...renderVault(vault,id,language),failed:ctx.failed,skipped:ctx.skipped}
}

self.onmessage=async({data})=>{
  try {
    self.postMessage(await run(data))
  } catch {
    self.postMessage({error:limit?'large-file':'unreadable'})
  }
}
