import {marked} from 'marked'
import {parseMetadata} from 'obsidian-importer/web/obsidian/metadata'
import {parentTreePath,resolveTreePath} from 'obsidian-importer/src/imported-path-index'
import {parseFrontMatterBlock} from 'obsidian-importer/src/util'

const mime={
  png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',bmp:'image/bmp',webp:'image/webp',
  pdf:'application/pdf',mp3:'audio/mpeg',m4a:'audio/mp4',wav:'audio/wav',mp4:'video/mp4',
  mov:'video/quicktime',txt:'text/plain',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
}
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const basename=path=>path.split('/').pop()
const stem=name=>name.replace(/\.[^.]+$/,'')
const notePath=path=>path.replace(/^Import\//,'')

// The web vault can emit ![[photo]] even for photo.png and can omit
// directories. Only resolve a short name if it is unambiguous in this vault.
function assets(vault) {
  const aliases=new Map(),files=[]
  const remember=(key,file)=>{
    const folded=key.toLowerCase()
    aliases.set(folded,aliases.has(folded)&&aliases.get(folded)!==file?null:file)
  }
  for(const [path,data] of vault.contents) {
    if(typeof data==='string') continue
    const name=basename(path),type=mime[name.split('.').pop().toLowerCase()]||'application/octet-stream'
    const file={name,type,index:files.length}
    files.push(new Blob([data],{type}))
    for(const alias of [path,notePath(path),name]) {
      remember(alias,file)
      remember(stem(alias),file)
    }
  }
  function lookup(parent,link) {
    const path=link.split('#')[0].toLowerCase()
    return aliases.get(resolveTreePath(parent,path).toLowerCase())??aliases.get(path)
  }
  return {files,lookup}
}

function noteHtml(text,path,lookup) {
  const parsed=parseFrontMatterBlock(text)
  const fields=parsed?.frontMatter??{}
  const body=parsed?.body??text
  const {links,embeds}=parseMetadata(body)
  let md='',at=0
  for(const ref of [...links,...embeds].sort((a,b)=>a.position.start.offset-b.position.start.offset)) {
    const {link,original,position}=ref
    const embed=original.startsWith('!')
    const file=lookup(parentTreePath(path),link)
    if(!file && !embed) continue
    md+=body.slice(at,position.start.offset)
    if(file) {
      md+='<img src="local:'+file.index+'" data-src-type="'+file.type+'" data-attachment="'+escape(file.name)+'">'
    } else {
      // Preserve the text of an unresolved embed. Never fetch its target.
      md+='<span data-unknown>'+escape(original)+'</span>'
    }
    at=position.end.offset
  }
  md+=body.slice(at)
  // A raw HTML image or an unresolved Markdown image must never turn
  // into an external download or prevent saving the rest of the text.
  const template=document.createElement('template')
  template.innerHTML=marked.parse(md,{gfm:true,breaks:true})
  for(const node of template.content.querySelectorAll('img,object')) {
    if(node.hasAttribute('data-attachment') && /^local:\d+$/.test(node.getAttribute('src')??'')) continue
    const placeholder=document.createElement('span')
    placeholder.setAttribute('data-unknown','')
    placeholder.textContent=node.getAttribute('alt')||node.getAttribute('src')||node.getAttribute('data')||''
    node.replaceWith(placeholder)
  }
  let html=Array.from(template.content.childNodes,n=>n.outerHTML??escape(n.textContent??'')).join('')
  // Tags and other properties survive as editable text. No HTML from a
  // property is interpreted as document structure.
  for(const [key,value] of Object.entries(fields)) {
    if(/^(notion-id|bear-id|tomboy-id|roam-uid|logseq-source)$/.test(key)) continue
    const values=Array.isArray(value)?value:[value]
    const display=values.map(v=>typeof v==='object'?JSON.stringify(v):String(v??''))
    const line=key==='tags'?display.map(v=>'#'+v.replace(/^#/,'')).join(' '):key+': '+display.join(', ')
    html+='<p>'+escape(line)+'</p>'
  }
  return {html:'<article>'+html+'</article>',fields}
}

export function renderVault(vault,id,language) {
  const {files,lookup}=assets(vault)
  const folders=new Map()
  const key=parts=>JSON.stringify(['obsidian',id,...parts])
  for(const entry of vault.getMarkdownFiles()) {
    const path=notePath(entry.path)
    const parts=path.split('/').slice(0,-1)
    const names=parts.length?parts:[language==='de'?'Notizen':'Notes']
    const folder=key(parts)
    if(!folders.has(folder)) folders.set(folder,{path:names.map((name,i)=>({name,id:key(parts.slice(0,i+1))})),pages:[]})
    const {html,fields}=noteHtml(vault.contents.get(entry.path),entry.path,lookup)
    const external=fields['notion-id']||fields['bear-id']||fields['tomboy-id']||fields['roam-uid']
    const {mtime,ctime}=entry.stat
    const identity=typeof external==='string' && external?['id',external]:['path',path]
    folders.get(folder).pages.push({id:key(identity),title:entry.basename,html,
      modified:Number.isFinite(mtime)?mtime:0,created:ctime,pinned:fields.pinned===true})
  }
  return {sections:[...folders.values()],files}
}
