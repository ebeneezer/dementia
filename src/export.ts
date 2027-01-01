import type {Content,ContentText} from 'pdfmake/interfaces'
import {type Note,type Paragraph,type Run,colors,type Color} from './model'
import type {Store} from './storage'
import {previewType,drawPreview} from './preview'
import {original} from './media'
import {base64} from './binary'

function prefix(p:Paragraph,markdown:boolean) {
  const list=p.list==='task' ? (p.checked?'[x] ':'[ ] ') : p.list==='number'?'1. ':p.list==='text'?'':'- '
  const style={title:'# ',heading:'## ',subheading:'### ',quote:'> ',text:'',mono:''}
  return (markdown ? style[p.style] : '')+'  '.repeat(p.indent)+(markdown && p.list==='task'?'- ':'')+list
}

function escapeMD(value:string) {
  return value.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]!))
    .replace(/[\\*`_~\[\]|#]/g,'\\$&')
}

export async function markdown(store:Store,note:Note) {
  async function line(p:Paragraph) {
    let text=prefix(p,true)
    for(const r of p.runs) {
      if(r.file) {
        const f=r.file
        const blob=await original(store,f)
        const data=base64(new Uint8Array(await blob.arrayBuffer()))
        const image=/^image\/(png|jpeg|gif|webp|avif)$/i.test(blob.type)
        text+=(image?'!':'')+'['+escapeMD(f.name)+'](data:'+(image?blob.type:'application/octet-stream')+';base64,'+data+')'
        continue
      }
      let chunk=escapeMD(r.text)
      if(p.style==='mono' || r.font==='mono') chunk='<code>'+chunk+'</code>'
      for(const [mark,wrap] of [['bold','**'],['italic','_'],['strike','~~']] as const)
        if(r.marks.includes(mark)) chunk=wrap+chunk+wrap
      if(r.marks.includes('underline')) chunk='<u>'+chunk+'</u>'
      if(r.marks.some(m=>Object.hasOwn(colors,m))) chunk='<mark>'+chunk+'</mark>'
      text+=chunk
    }
    return text
  }
  const lines:string[]=[]
  for(const block of note.blocks) {
    if(block.kind==='paragraph') lines.push(await line(block))
    else {
      const rows:string[]=[]
      for(const row of block.rows) {
        const cells=await Promise.all(row.map(async cell=>(await Promise.all(cell.map(line))).join('<br>')))
        rows.push('| '+cells.join(' | ')+' |')
        if(rows.length===1) rows.push('| '+cells.map(()=>'---').join(' | ')+' |')
      }
      lines.push(rows.join('\n'))
    }
  }
  return new Blob([lines.join('\n\n')+'\n'],{type:'text/markdown;charset=utf-8'})
}

function formatted(r:Run):ContentText {
  const palette={red:'#b51c2d',orange:'#a44900',green:'#006837',blue:'#0959b8',purple:'#702bb1',pink:'#ae1160',gray:'#55565c'}
  const highlight=r.marks.find(m=>Object.hasOwn(colors,m)) as Color|undefined
  const decorations:('underline'|'lineThrough')[]=[]
  if(r.marks.includes('strike')) decorations.push('lineThrough')
  if(r.marks.includes('underline')) decorations.push('underline')
  return {text:r.text,bold:r.marks.includes('bold') || undefined,italics:r.marks.includes('italic'),
    decoration:decorations,color:r.color?palette[r.color]:undefined,
    background:highlight?colors[highlight].slice(0,7):undefined,
    fontSize:r.size?{small:9,large:15,xlarge:19}[r.size]:undefined}
}

export async function pdf(store:Store,note:Note) {
  const [{default:make},{default:fonts}]=await Promise.all([import('pdfmake/build/pdfmake'),import('pdfmake/build/vfs_fonts')])
  async function line(p:Paragraph,width=460):Promise<Content> {
    const stack:Content[]=[]
    let text:Content[]=[prefix(p,false)]
    function flush() {
      if(!text.length) return
      stack.push({text,fontSize:{title:23,heading:18,subheading:15,mono:11,text:11,quote:12}[p.style],
        bold:['title','heading','subheading'].includes(p.style),italics:p.style==='quote',margin:[0,1,0,4]})
      text=[]
    }
    for(const r of p.runs) {
      if(!r.file) {text.push(formatted(r));continue}
      const file=r.file
      flush()
      const kind=previewType(file)
      if(kind==='photo' || kind==='pdf') {
        const preview=await drawPreview(store,file,1300).catch(()=>null)
        if(preview) stack.push({image:preview.canvas.toDataURL(),fit:[file.small?Math.min(120,width):width,440]})
      }
      stack.push({text:file.name,fontSize:10,color:'#55565c',margin:[0,3,0,8]})
    }
    flush()
    return {stack}
  }
  const content:Content[]=[]
  for(const block of note.blocks) {
    if(block.kind==='paragraph') content.push(await line(block))
    else {
      const count=block.rows[0].length
      const body=await Promise.all(block.rows.map(row=>Promise.all(row.map(async cell=>({
        stack:await Promise.all(cell.map(p=>line(p,Math.max(16,460/count-10)))),
      })))))
      content.push({table:{widths:Array(count).fill('*'),body},margin:[0,6,0,8]})
    }
  }
  const doc=make.createPdf({content,pageSize:'A4',pageMargins:[52,48,52,48]},undefined,undefined,fonts)
  return new Promise<Blob>((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('pdf-timeout')),30000)
    doc.getBlob(blob=>{clearTimeout(timer);resolve(blob)})
  })
}
