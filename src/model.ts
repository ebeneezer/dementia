import {t} from './language'
import { v4 as uuid, v5 as stableId } from 'uuid'

export type Style = 'title' | 'heading' | 'subheading' | 'text' | 'mono' | 'quote'
export type List = 'text' | 'dash' | 'bullet' | 'number' | 'task'
export const colors = {
  yellow: '#ffda6280', green: '#6edb8e80', blue: '#62b6ff80', pink: '#ff83aa80', purple: '#b696ff80',
}
export type Color = keyof typeof colors
export const textColors = {
  red: t('Rot'), orange: 'Orange', green: t('Grün'), blue: t('Blau'), purple: t('Violett'), pink: t('Rosa'), gray: t('Grau'),
}
export type TextColor = keyof typeof textColors
export const fonts = {serif:'Serif', mono:'Mono'}
export const sizes = {small:t('Klein'), large:t('Groß'), xlarge:t('Sehr groß')}
export type Mark = 'bold' | 'italic' | 'underline' | 'strike' | Color
export type Attachment = {
  id:string; name:string; mime:string; size:number; key:string; small:boolean; rotation?:number
}
export type Run = {
  file?: Attachment
  text: string; marks: Mark[]; color?: TextColor; font?: keyof typeof fonts; size?: keyof typeof sizes
}
export type Paragraph = {
  id: string; style: Style; list: List; indent: number; checked: boolean; folded: boolean; runs: Run[]
}
export type Block = ({kind: 'paragraph'} & Paragraph) | { kind: 'table'; id: string; rows: Paragraph[][][] }

interface Metadata {
  id: string
  revision: number
  modified: number
}
export type ProtectedFile = {id:string;size:number;hashes:string[]}
export type Protection = {root:string;salt:string;body:string;files:ProtectedFile[];title?:string;devices?:string;sealedTrash?:boolean;sealedParent?:string}
type Header = Metadata & {version: 2|4; trashed: boolean;protection?:Protection}
export type Note = Omit<Header,'version'> & { version:2|3|4; kind: 'document'; folder: string; blocks: Block[]; pinned: boolean }
export type Folder = Header & { kind: 'directory'; name: string; parent: string | null }
export type Entry = Note | Folder | (Metadata & {kind: 'deleted'; version: 2})
export type Stored = Entry | (Metadata & {version: 1} & (
  {kind: 'folder'; name: string} |
  {kind: 'note'; folder: string; lines: {kind: 'text' | 'dash' | 'task'; text: string; checked?: boolean}[]}
))

function header(): Header {
  return {id: uuid(), version: 2, revision: 0, modified: Date.now(), trashed: false}
}

export function newFolder(name: string, parent: string | null = null): Folder {
  return { ...header(), kind: 'directory', name, parent }
}

export function paragraph(text = '', style: Style = 'text', id = uuid()): Paragraph & {kind: 'paragraph'} {
  return {kind: 'paragraph', id, style, list: 'text', checked: false, indent: 0, folded: false,
    runs: text ? [{text, marks: []}] : []}
}

export function newNote(folder: string): Note {
  return { ...header(), kind: 'document', folder, pinned: false, blocks: [paragraph('', 'title')] }
}

// Convert in memory only. Reopening an untouched v1 note produces the same block IDs.
export function upgrade(record: Stored): Entry {
  if (record.version !== 1) return record
  const {id, modified, revision} = record
  const base = {id, modified, revision, version: 2 as const, trashed: false}
  if (record.kind === 'folder') return {...base, kind: 'directory', name: record.name, parent: null}
  return {...base, kind: 'document', folder: record.folder, pinned: false,
    blocks: record.lines.map((line, i) => ({
      ...paragraph(line.text, i === 0 && line.kind === 'text' ? 'title' : 'text', stableId(String(i), id)),
      list: line.kind, checked: !!line.checked,
    }))}
}

export const plain = (p: Paragraph) => p.runs.map(r => r.file?.name ?? r.text).join('')
const blockText = (b: Block) => b.kind === 'paragraph' ? plain(b) : b.rows.flat(2).map(plain).join(' ')
export const matches = (n: Note, query: string) => n.protection
  ? !!n.protection.title?.toLocaleLowerCase().includes(query)
  : n.blocks.some(b => blockText(b).toLocaleLowerCase().includes(query))
export const titleOf = (n: Note) => n.protection ? n.protection.title ?? t('Gesperrte Notiz') : n.blocks[0].kind === 'table' ? t('Tabelle') : plain(n.blocks[0]).trim() || t('Neue Notiz')
export const previewOf = (n: Note) => n.blocks.slice(n.blocks[0].kind === 'table' ? 0 : 1)
  .map(blockText).find(s => s.trim())?.trim() ?? t('Kein zusätzlicher Text')
export const isEmpty = (n: Note) => n.blocks.length === 1 && n.blocks[0].kind === 'paragraph'
  && !plain(n.blocks[0]) && n.blocks[0].list === 'text'

export function duplicate(note: Note): Note {
  const copy = (p: Paragraph) => ({...p, id: uuid()})
  const blocks = note.blocks.map((b): Block => b.kind === 'paragraph'
    ? {...b, id: uuid()} : {...b, id: uuid(), rows: b.rows.map(r => r.map(c => c.map(copy)))})
  return {...newNote(note.folder), version:note.version, blocks}
}

// Folder deletion is a single write. Descendants follow their parent into and out of the trash.
export function hierarchy(folders: Folder[]) {
  const byId = new Map(folders.map(f => [f.id, f]))
  const children = new Map<string | null, Folder[]>()
  const hidden = new Set<string>()
  const ordered: {folder: Folder; depth: number}[] = []
  const visit = (parent: string | null, depth: number) => {
    for (const f of children.get(parent) ?? []) {
      if (f.trashed || (parent && hidden.has(parent))) hidden.add(f.id)
      ordered.push({folder: f, depth})
      visit(f.id, depth + 1)
    }
  }
  for (const f of folders) {
    const list = children.get(f.parent) ?? []
    list.push(f)
    children.set(f.parent, list)
  }
  visit(null, 0)
  if (ordered.length !== folders.length) throw new Error('invalid-folder-tree')
  function within(id: string, ancestor: string) {
    let next: string | null = id
    while (next) {
      if (next === ancestor) return true
      next = byId.get(next)?.parent ?? null
    }
    return false
  }
  function path(id: string) {
    const folders: Folder[] = []
    let node = byId.get(id)
    while (node) {
      folders.push(node)
      node = node.parent ? byId.get(node.parent) : undefined
    }
    return folders.reverse()
  }
  return { byId, children, hidden, within, path, live: ordered.filter(({folder}) => !hidden.has(folder.id)) }
}

// Use the stored records, even while a lock is temporarily open. Keep the
// containing folders of protected items so no child loses its parent.
export function trashContents(records:Iterable<Entry>) {
  const items=Array.from(records).filter(e=>e.kind!=='deleted')
  const tree=hierarchy(items.filter(e=>e.kind==='directory'))
  const keep=new Set<string>()
  for(const item of items) {
    if(!item.protection) continue
    keep.add(item.id)
    let parent=item.kind==='document'?item.folder:item.parent
    while(parent && !keep.has(parent)) {
      keep.add(parent)
      parent=tree.byId.get(parent)?.parent??null
    }
  }
  const entries:(Folder|Note)[]=[]
  let folders=0, protectedItems=false
  for(const item of items) {
    if(!item.trashed && !tree.hidden.has(item.kind==='document'?item.folder:item.id)) continue
    // A child created offline can still be awaiting its parent's lock.
    const parent=item.kind==='document'?item.folder:item.parent
    if(parent && tree.path(parent).some(f=>f.protection)) {protectedItems=true;continue}
    if(keep.has(item.id)) {protectedItems=true;continue}
    entries.push(item)
    if(item.kind==='directory') folders++
  }
  return {entries,folders,notes:entries.length-folders,protectedItems}
}

export function paragraphs(note:Note) {
  return note.blocks.flatMap(b=>b.kind==='paragraph' ? [b] : b.rows.flat(2))
}

export function attachments(entry:Entry) {
  if(entry.kind!=='document' || entry.version!==3) return []
  return paragraphs(entry).flatMap(p=>p.runs.flatMap(r=>r.file ? [r.file] : []))
}

// Pending files stay in the local document. Publish independently edited text
// at the same paragraph IDs, without promising an incomplete object to peers.
export function publishable(entry:Entry, ready:(file:Attachment)=>boolean):Entry {
  if(entry.kind!=='document' || !attachments(entry).some(file=>!ready(file))) return entry
  const projected=structuredClone(entry)
  for(const p of paragraphs(projected)) p.runs=p.runs.filter(r=>!r.file || ready(r.file))
  if (!attachments(projected).length) projected.version=2
  return projected
}
