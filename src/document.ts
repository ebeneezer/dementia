import type { JSONContent } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import { colors, type Block, type Color, type Mark, type Paragraph, type Run } from './model'

function paragraphJSON(p: Paragraph): JSONContent {
  const {id, list, style, checked, folded, indent} = p
  return {
    type: 'paragraph', attrs: {id, kind: list, style, checked, folded, indent},
    content: p.runs.map(run => ({
      type: 'text', text: run.text, marks: run.marks.map(m => Object.hasOwn(colors, m)
        ? {type: 'highlight', attrs: {color: colors[m as Color]}} : {type: m}),
    })),
  }
}

export function asDocument(blocks: Block[]): JSONContent {
  return {type: 'doc', content: blocks.map(b => b.kind === 'paragraph' ? paragraphJSON(b) : {
    type: 'table', attrs: {id:b.id}, content: b.rows.map(r => ({
      type: 'tableRow', content: r.map(cell => ({type: 'tableCell', content: cell.map(paragraphJSON)})),
    })),
  })}
}

function readParagraph(node: Node): Paragraph {
  const {id, style, kind, checked, folded, indent} = node.attrs
  const runs: Run[] = []
  node.forEach(child => {
    const marks = child.marks.map((mark): Mark => {
      if (mark.type.name !== 'highlight') return mark.type.name as Mark
      return (Object.keys(colors) as Color[]).find(c => colors[c] === mark.attrs.color) ?? 'yellow'
    })
    runs.push({text: child.text!, marks})
  })
  return {id, style, list: kind, checked: kind === 'task' && checked, indent, folded, runs}
}

export function readBlocks(doc: Node): Block[] {
  return doc.content.content.map((block): Block => {
    if (block.type.name === 'paragraph') return {kind:'paragraph', ...readParagraph(block)}
    const rows = block.content.content.map(row =>
      row.content.content.map(cell => cell.content.content.map(readParagraph)))
    return {kind: 'table', id: block.attrs.id, rows}
  })
}
