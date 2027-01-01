import {v4 as uuid} from 'uuid'
import {t} from '../language'
import {paragraph,type Block,type Mark,type Paragraph,type Run} from '../model'
import {inkImage} from './ink'
import {imageExtension,safeName} from '../media'

type FileRef={run:Run;url:string;name:string;mime:string;unnamed?:boolean;data?:Blob;render?:()=>Promise<Blob>}
export type Preview={blocks:Block[];files:FileRef[];warnings:string[]}
type Format=Pick<Run,'marks'|'font'>
type Para=Paragraph & {kind:'paragraph'}

function multipart(input:string) {
  input=input.trim()
  if(!input.startsWith('--')) return {html:input,ink:''}
  const boundary=input.split(/\r?\n/,1)[0]
  let html='',ink=''
  for(const part of input.split(boundary).slice(1)) {
    const body=part.trim().replace(/\r\n/g,'\n')
    if(!body || body==='--') continue
    const end=body.indexOf('\n\n')
    if(end<0) throw Error('multipart')
    const header=body.slice(0,end),data=body.slice(end+2)
    if(/content-type:\s*text\/html/i.test(header)) html=data
    else if(/content-type:\s*application\/inkml\+xml/i.test(header)) ink=data
    else throw Error('multipart')
  }
  if(!html) throw Error('multipart')
  return {html,ink}
}

function format(parent:Format,el:HTMLElement):Format {
  const {tagName:tag,style}=el
  const marks=new Set<Mark>(parent.marks)
  if(['B','STRONG','TH'].includes(tag) || /bold|[6-9]00/.test(style.fontWeight)) marks.add('bold')
  if(['I','EM'].includes(tag) || style.fontStyle==='italic') marks.add('italic')
  if(tag==='U' || style.textDecoration.includes('underline')) marks.add('underline')
  if(['DEL','STRIKE','S'].includes(tag) || style.textDecoration.includes('line-through')) marks.add('strike')
  if(tag==='MARK' || style.backgroundColor && style.backgroundColor!=='transparent') marks.add('yellow')
  const mono=['CODE','PRE'].includes(tag) || /consolas|courier|monospace/i.test(style.fontFamily)
  return {...parent,marks:[...marks],...(mono?{font:'mono' as const}:{})}
}

function cellParagraph({id,style,list,indent,checked,folded,runs}:Para):Paragraph {
  return {id,style,list,indent,checked,folded,runs}
}

export function convert(title:string,input:string):Preview {
  const {html,ink}=multipart(input)
  const template=document.createElement('template')
  // An inert template never loads remote images or frames. Only plain runs
  // and whitelisted document attributes leave the template.
  template.innerHTML=html.replace(/<(object|iframe)\b([^>]*?)\/\s*>/gi,'<$1$2></$1>')
  const root=template.content
  const warnings=new Set<string>(),files:FileRef[]=[]
  const unknown=()=>warnings.add(t('Nicht unterstützte Inhalte'))
  if(root.querySelector('[data-layout]') || Array.from(root.querySelectorAll<HTMLElement>('[style]'))
    .some(e=>e.style.position==='absolute')) warnings.add(t('Freie Anordnung vereinfacht'))
  if(root.querySelector('[data-ink],ink,canvas') || /<(?:\w+:)?trace\b/i.test(ink)) warnings.add(t('Handschrift prüfen'))
  if(root.querySelector('[data-unknown],iframe,embed,svg,video,audio,math,script,td[colspan],td[rowspan]')) unknown()

  function read(parent:ParentNode,inCell=false):Block[] {
    const blocks:Block[]=[]
    let current:Para|undefined
    const line=()=>{if(!current) {current=paragraph();blocks.push(current)} return current}
    function text(value:string,style:Format) {
      const parts=value.split(/\r\n?|\n/)
      for(let i=0;i<parts.length;i++) {
        if(i) current=undefined
        if(parts[i]) line().runs.push({...style,text:parts[i]})
      }
    }
    function table(el:HTMLTableElement) {
      const rows=Array.from(el.rows,row=>Array.from(row.cells,cell=>{
        const values=read(cell,true).filter((b):b is Para=>b.kind==='paragraph')
        return (values.length?values:[paragraph()]).map(cellParagraph)
      }))
      const width=rows.reduce((n,r)=>Math.max(n,r.length),0)
      if(!width) {unknown();return}
      if(rows.length*width>100_000) throw Error('large-file')
      for(const row of rows) while(row.length<width) row.push([cellParagraph(paragraph())])
      blocks.push({kind:'table',id:uuid(),rows})
    }
    function visit(node:Node,style:Format,depth:number,level:number) {
      if(depth>100) throw Error('invalid-page')
      if(node.nodeType===Node.TEXT_NODE) {
        const value=node.textContent??''
        if(value.trim() || current && !/[\n\r]/.test(value)) text(value,style)
        return
      }
      if(!(node instanceof HTMLElement)) return
      const tag=node.tagName
      if(['SCRIPT','STYLE','META','LINK','HEAD','TITLE','IFRAME','TEMPLATE','NOSCRIPT'].includes(tag)) return
      if(tag==='TABLE' && !inCell) {current=undefined;table(node as HTMLTableElement);return}
      if(tag==='TABLE') unknown()
      if(tag==='BR') {line();current=undefined;return}
      const list=tag==='UL' || tag==='OL'
      const block=/^(P|LI|H[1-6]|PRE|BLOCKQUOTE|TD|TH)$/.test(tag)
      const separate=block || list || ['DIV','SECTION','ARTICLE','TABLE'].includes(tag)
      if(separate) current=undefined
      if(block) {
        const p=line()
        if(tag==='H1'||tag==='H2') p.style='heading'
        else if(tag.startsWith('H')) p.style='subheading'
        else if(tag==='PRE') p.style='mono'
        else if(tag==='BLOCKQUOTE') p.style='quote'
        if(tag==='LI') {
          const check=node.querySelector(':scope > input[type=checkbox]')
          p.list=check?'task':node.parentElement?.tagName==='OL'?'number':'bullet'
          if(check) p.checked=check.hasAttribute('checked')
        }
        if(node.dataset.list==='bullet'||node.dataset.list==='number') p.list=node.dataset.list
        p.indent=Math.max(0,Math.min(8,parseInt(node.dataset.indent??'',10)||level-1))
      }
      const task=node.dataset.tag?.split(',').map(s=>s.trim()).find(s=>/^to-do(?::|$)/i.test(s))
      if(task) {line().list='task';line().checked=task.toLowerCase()==='to-do:completed'}
      if(tag==='IMG'||tag==='OBJECT') {
        const url=node.dataset.fullresSrc||node.getAttribute(tag==='IMG'?'src':'data')||''
        const mime=node.dataset.fullresSrcType||node.dataset.srcType||node.getAttribute('type')||''
        const given=node.dataset.attachment?.trim()
        const ext=imageExtension(mime) || node.dataset.extension
        const name=safeName(given || (tag==='IMG' && ext?'Image.'+ext:t('Datei')))
        const run:Run={text:name,marks:[]}
        line().runs.push(run)
        files.push({run,url,name,mime,unnamed:!given})
        if(!url) warnings.add(t('Anhang fehlt')+' · '+name)
        return
      }
      const next=format(style,node)
      for(const child of node.childNodes) visit(child,next,depth+1,level+Number(list))
      if(tag==='A') {
        const url=node.getAttribute('href')?.trim()
        if(url && url!==node.textContent) {
          if(/^(https?:|onenote:|applenotes:|mailto:)/i.test(url)) text(' ('+url+')',next)
          else unknown()
        }
      }
      if(separate) current=undefined
    }
    for(const node of parent.childNodes) visit(node,{marks:[]},0,0)
    return blocks
  }
  const blocks:Block[]=[paragraph(title||t('Ohne Titel'),'title'),...read(root)]
  const render=inkImage(root,ink)
  if(render) {
    const name=t('Handschrift')+'.png',p=paragraph(name)
    blocks.push(p)
    files.push({run:p.runs[0],name,mime:'image/png',url:'',render})
  } else if(root.querySelector('[data-ink],ink,canvas') || ink.includes('trace')) warnings.add(t('Handschrift nicht darstellbar'))
  if(/<(?:\w+:)?trace\b/i.test(ink)) {
    const name='OneNote.inkml',mime='application/inkml+xml'
    const p=paragraph(name)
    blocks.push(p)
    files.push({run:p.runs[0],name,mime,url:'',data:new Blob([ink],{type:mime})})
  }
  // Match Tiptap's trailing paragraph so opening a table does not count as an edit.
  if(blocks.at(-1)?.kind==='table') blocks.push(paragraph())
  if(!blocks.slice(1).some(b=>b.kind==='table'||b.runs.length)) warnings.add(t('Kein lesbarer Seiteninhalt'))
  return {blocks,files,warnings:[...warnings]}
}
