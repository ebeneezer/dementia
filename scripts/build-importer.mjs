// Isolate Obsidian's DOM extensions and Node shims in a dedicated web worker.
// Pin the plugin sources (including the headless web host) in package-lock.json.
import {build} from 'esbuild'
import {readFile,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'

const root=resolve('node_modules/obsidian-importer')
const output='src/wasm/obsidian.worker.js'
const result=await build({
  entryPoints:['src/importer/worker.js'],outfile:output,write:false,
  target:'es2022',platform:'browser',format:'iife',bundle:true,minify:true,charset:'utf8',drop:['console'],
  tsconfigRaw:{compilerOptions:{useDefineForClassFields:false}},
  legalComments:'inline',alias:{obsidian:resolve('src/importer/host.js'),linkedom:'linkedom/worker'},
  plugins:[{name:'dementia-importer',setup(builder){
    // Dementia provides English and German. The English fallback is in en.ts.
    builder.onLoad({filter:/[/\\]i18n[/\\]locales\.ts$/},async({path})=>{
      const text=await readFile(path,'utf8')
      return {contents:text.split('\n').filter(line=>!/^\s*'[^']+': \[/.test(line)||line.startsWith("\t'de':")).join('\n'),loader:'ts'}
    })
  }}],
})
const license=await readFile(root+'/LICENSE','utf8')
const yarle='Evernote conversion adapted from Yarle · MIT License · Copyright (c) 2018 Akos Balasko\n'
const apple=await readFile('crates/apple-notes/LICENSE-Obsidian.txt','utf8')
await writeFile(output,'/*! '+yarle+license+'\n'+apple+' */\n'+result.outputFiles[0].text)
