import {t} from './language'
import {macApp} from './platform'
import {fileNode,type FileActions} from './Attachments'
import { Editor, Mark, Node, InputRule, isMacOS, isiOS } from '@tiptap/core'
import Document from '@tiptap/extension-document'
import Text from '@tiptap/extension-text'
import Bold from '@tiptap/extension-bold'
import Italic from '@tiptap/extension-italic'
import Underline from '@tiptap/extension-underline'
import Strike from '@tiptap/extension-strike'
import Highlight from '@tiptap/extension-highlight'
import UniqueID from '@tiptap/extension-unique-id'
import { Table, TableCell, TableRow, TableHeader } from '@tiptap/extension-table'
import { TrailingNode, UndoRedo } from '@tiptap/extensions'
import { closeHistory, redoDepth, undoDepth } from '@tiptap/pm/history'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view'
import type { Node as PMNode } from '@tiptap/pm/model'
import { colors, fonts, sizes, textColors, type Block, type List, type Note, type Style } from './model'
import { asDocument, readBlocks } from './document'

// Only named presets are portable between clients. Never persist pasted CSS.
function textMark(name: string, key: string, choices: Record<string,string>) {
  const attr = 'data-text-' + key
  return Mark.create({
    name,
    addAttributes() {
      return {[key]: {default: null, rendered: false, parseHTML: el => el.getAttribute(attr)}}
    },
    parseHTML() {
      return [{tag: 'span[' + attr + ']', getAttrs: (el: HTMLElement) =>
        Object.hasOwn(choices, el.getAttribute(attr) ?? '') ? {} : false}]
    },
    renderHTML({mark}) {
      const value = mark.attrs[key]
      const attrs = {[attr]: value}
      if (key === 'color') attrs.style = 'color: var(--text-' + value + ')'
      return ['span', attrs, 0]
    },
  })
}

function check(view: EditorView, position: number) {
  const { doc, selection } = view.state
  const item = doc.nodeAt(position)
  if (item?.attrs.kind !== 'task') return
  const checked = !item.attrs.checked
  const tr = closeHistory(view.state.tr)
  const updated = item.type.create({ ...item.attrs, checked }, item.content)
  let end = position + item.nodeSize
  // Only siblings belong to the same checklist. Keep nested groups intact.
  if (checked && localStorage.getItem('sortCompleted') !== 'manual') {
    while (end < doc.content.size) {
      const next = doc.nodeAt(end)
      if (next?.attrs.kind !== 'task' || next.attrs.checked || next.attrs.indent !== item.attrs.indent) break
      const following = doc.nodeAt(end + next.nodeSize)
      if (following && following.attrs.indent > item.attrs.indent) break
      end += next.nodeSize
    }
  }
  if (end === position + item.nodeSize) {
    tr.setNodeMarkup(position, undefined, updated.attrs)
  } else {
    tr.delete(position, position + item.nodeSize).insert(end - item.nodeSize, updated)
    if (selection instanceof TextSelection) {
      const move = (p: number) => {
        if (p <= position || p >= end) return p
        return p < position + item.nodeSize ? p + (end - position - item.nodeSize) : p - item.nodeSize
      }
      tr.setSelection(TextSelection.create(tr.doc, move(selection.anchor), move(selection.head)))
    }
  }
  view.dispatch(tr)
  view.focus()
}

function widget(pos: number, node: PMNode, fold: boolean) {
  const {checked, folded} = node.attrs
  return Decoration.widget(pos + 1, (view, getPos) => {
    const button = document.createElement('button')
    button.className = fold ? 'fold' : 'check'
    button.type = 'button'
    if (fold) {
      button.setAttribute('aria-expanded', String(!folded))
      button.setAttribute('aria-label', folded ? t('Abschnitt ausklappen') : t('Abschnitt einklappen'))
    } else {
      button.setAttribute('role', 'checkbox')
      button.setAttribute('aria-checked', String(checked))
      button.setAttribute('aria-label', node.textContent || t('Eintrag'))
    }
    button.onmousedown = e => e.preventDefault()
    button.onclick = () => {
      const at = getPos()
      if (at === undefined) return
      if (!fold) return check(view, at - 1)
      const current = view.state.doc.nodeAt(at - 1)
      if (!current) return
      const tr = view.state.tr.setNodeMarkup(at - 1, undefined, {...current.attrs, folded: !folded})
      if (!folded && tr.selection.to > at + current.content.size) {
        tr.setSelection(TextSelection.create(tr.doc, at + current.content.size))
      }
      view.dispatch(tr)
    }
    return button
  }, {key: JSON.stringify([fold, pos, checked, folded, node.textContent]), side: -1,
    stopEvent: () => true, ignoreSelection: true})
}

function outlineLevel(node: PMNode) {
  const {style} = node.attrs
  return style === 'title' ? 1 : style === 'heading' ? 2 : style === 'subheading' ? 3 : Infinity
}

function decorations(doc: PMNode, query: string, cursor: number | null) {
  const marks: Decoration[] = []
  // Numbering is derived from the surrounding list and never stored in the text.
  const numbers: number[] = []
  let hiddenBelow = 0
  doc.descendants((node, pos, parent, index) => {
    const {folded, kind, indent} = node.attrs
    if (parent === doc) {
      const level = outlineLevel(node)
      if (level <= hiddenBelow) hiddenBelow = 0
      if (hiddenBelow && !query) {
        marks.push(Decoration.node(pos, pos + node.nodeSize, {class: 'folded'}))
        return false
      }
      const next = level === 2 || level === 3 ? doc.maybeChild(index + 1) : null
      if (next && outlineLevel(next) > level) {
        marks.push(widget(pos, node, true))
        if (folded) hiddenBelow = level
      }
    }
    if (!node.isTextblock) {
      numbers.length = 0
      return true
    }
    // WKWebView can miss the native caret until a scroll repaints the empty
    // line. Decorate only the actual insertion point, never the saved text.
    if (macApp && cursor === pos + 1 && !node.content.size && kind === 'text' &&
        node.attrs.style === 'text' && parent && index > 0) {
      const previous = parent.child(index - 1)
      if (outlineLevel(previous) < Infinity || previous.lastChild?.type.name === 'attachment') {
        marks.push(Decoration.node(pos, pos + node.nodeSize, {class: 'macCaret'}))
      }
    }
    numbers.length = indent + 1
    numbers[indent] = kind === 'number' ? (numbers[indent] ?? 0) + 1 : 0
    if (kind === 'number') marks.push(Decoration.node(pos, pos + node.nodeSize, {'data-number': String(numbers[indent])}))
    if (kind === 'task') marks.push(widget(pos, node, false))
    if (query) {
      const text = node.textBetween(0,node.content.size,'','\ufffc').toLocaleLowerCase()
      for (let i = text.indexOf(query); i !== -1; i = text.indexOf(query, i + query.length)) {
        marks.push(Decoration.inline(pos + 1 + i, pos + 1 + i + query.length, {class: 'match'}))
      }
    }
    return false
  })
  return DecorationSet.create(doc, marks)
}

export function changeIndent(editor: Editor, delta: number) {
  const {state, view} = editor
  const tr = state.tr
  state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
    if (node.type.name !== 'paragraph') return
    const indent = Math.min(8, Math.max(0, node.attrs.indent + delta))
    if (indent !== node.attrs.indent) tr.setNodeMarkup(pos, undefined, {...node.attrs, indent})
  })
  if (tr.docChanged) view.dispatch(tr)
  return true
}

export function setStyle(editor: Editor, style: Style) {
  return editor.commands.updateAttributes('paragraph', {style, kind:'text', folded:false, checked:false, indent:0})
}

// Apple Notes and the common Windows/Linux bindings use different digits.
export const appleKeys = isMacOS() || isiOS()
export const listKeys = appleKeys ? {bullet:7, dash:8, number:9} : {bullet:8, dash:9, number:7}

export function toggleList(editor: Editor, kind: List) {
  const active = editor.isActive('paragraph', {kind})
  return editor.commands.updateAttributes('paragraph', {
    kind: active ? 'text' : kind, checked: false, style:'text', folded:false, ...(active && {indent: 0}),
  })
}

const Paragraph = Node.create({
  name: 'paragraph', group: 'block', content: 'inline*',
  addAttributes() {
    return {
      kind: {default: 'text', rendered: false, parseHTML: el =>
        ['text','dash','bullet','number','task'].includes(el.dataset.kind ?? '') ? el.dataset.kind : null},
      style: {default: 'text', keepOnSplit: false, rendered: false, parseHTML: el =>
        ['title','heading','subheading','text','mono','quote'].includes(el.dataset.style ?? '') ? el.dataset.style : null},
      checked: {default: false, keepOnSplit: false, rendered: false, parseHTML: el =>
        el.dataset.kind === 'task' && el.dataset.checked === 'true'},
      folded: {default: false, keepOnSplit: false, rendered: false, parseHTML: () => false},
      indent: {default: 0, rendered: false, parseHTML: el =>
        /^[0-8]$/.test(el.dataset.indent ?? '') ? Number(el.dataset.indent) : 0},
    }
  },
  parseHTML() {
    return [
      {tag:'p'}, {tag:'div'}, {tag:'li', attrs:{kind:'bullet'}},
      {tag:'h1', attrs:{style:'title'}}, {tag:'h2', attrs:{style:'heading'}},
      {tag:'h3', attrs:{style:'subheading'}}, {tag:'blockquote', attrs:{style:'quote'}},
    ]
  },
  renderHTML({node}) {
    const {style, kind, indent} = node.attrs
    return ['p', {'data-kind': kind, 'data-style': style,
      ...(node.attrs.checked && {'data-checked': 'true'}),
      ...(indent && {'data-indent': indent, style: 'margin-inline-start:' + indent * 1.4 + 'em'})}, 0]
  },
  addInputRules() {
    return [new InputRule({
      find: /^(-|\*|1\.) $/,
      handler: ({state, range, match}) => {
        const {tr, selection: {$from}} = state
        if ($from.parent.type !== this.type) return null
        const kind = match[1] === '-' ? 'dash' : match[1] === '*' ? 'bullet' : 'number'
        tr.delete(range.from, range.to).setNodeMarkup($from.before(), undefined,
          {...$from.parent.attrs, kind, style:'text', checked:false, folded:false})
      },
    })]
  },
  addKeyboardShortcuts() {
    const editor = this.editor
    const leaveList = (onlyIfEmpty: boolean) => {
      const {selection} = editor.state
      const {$from} = selection
      if (!selection.empty || !$from.depth || $from.parentOffset !== 0 ||
          $from.parent.attrs.kind === 'text' || (onlyIfEmpty && $from.parent.content.size)) return false
      if ($from.parent.attrs.indent) return changeIndent(editor, -1)
      return editor.commands.updateAttributes('paragraph', {kind:'text', checked:false})
    }
    const indent = (delta: number) => !editor.isActive('table') &&
      editor.state.selection.$from.parent.attrs.kind !== 'text' && changeIndent(editor, delta)
    return {
      Enter: () => leaveList(true),
      Backspace: () => leaveList(false),
      Tab: () => indent(1),
      'Shift-Tab': () => indent(-1),
      'Mod-Home': () => editor.commands.setTextSelection(1),
      'Shift-Enter': () => editor.commands.splitBlock(),
      'Mod-Shift-l': () => toggleList(editor, 'task'),
      ['Mod-Shift-' + listKeys.bullet]: () => toggleList(editor, 'bullet'),
      ['Mod-Shift-' + listKeys.dash]: () => toggleList(editor, 'dash'),
      ['Mod-Shift-' + listKeys.number]: () => toggleList(editor, 'number'),
      'Mod-Alt-1': () => setStyle(editor, 'title'),
      'Mod-Alt-2': () => setStyle(editor, 'heading'),
      'Mod-Alt-3': () => setStyle(editor, 'subheading'),
      'Mod-Alt-0': () => setStyle(editor, 'text'),
    }
  },
  addProseMirrorPlugins() {
    const key = new PluginKey<string>('search')
    return [new Plugin({
      key,
      state: {init: () => '', apply: (tr, previous) => tr.getMeta('search') ?? previous},
      props: {decorations: state => decorations(state.doc, key.getState(state) ?? '',
        state.selection instanceof TextSelection && state.selection.empty ? state.selection.head : null)},
      // Reveal a paragraph split off a folded heading before the DOM selection
      // lands in a hidden block. This also covers soft keyboards without keydown.
      appendTransaction(transactions, before, after) {
        const from = before.selection.$from
        if (from.depth !== 1 || !from.parent.attrs.folded || !transactions.some(tr => tr.docChanged) ||
            transactions.some(tr => tr.getMeta('preventUpdate'))) return
        const cursor = after.selection.$from
        if (cursor.depth !== 1 || cursor.index(0) !== from.index(0) + 1) return
        const heading = after.doc.child(from.index(0))
        if (heading.attrs.folded && heading.attrs.id === from.parent.attrs.id) {
          return after.tr.setNodeAttribute(cursor.before() - heading.nodeSize, 'folded', false)
        }
      },
    })]
  },
})

export const tools = (editor: Editor) => ({
  undo: undoDepth(editor.state) > 0,
  redo: redoDepth(editor.state) > 0,
  kind: editor.state.selection.$from.parent.attrs.kind as List,
  table: editor.isActive('table'),
})

export function createEditor(element: HTMLElement, note: Note, update: (blocks: Block[]) => void, actions:FileActions) {
  return new Editor({
    element,
    extensions: [
      Document, Paragraph, Text, fileNode(actions), UndoRedo, TrailingNode, Bold, Italic, Underline, Strike,
      Highlight.configure({multicolor:true, HTMLAttributes: {style:'background-color:' + colors.yellow}}),
      textMark('textColor','color',textColors), textMark('textFont','font',fonts), textMark('textSize','size',sizes),
      Table.configure({renderWrapper:true, cellMinWidth:92}), TableRow,
      TableCell.extend({content:'paragraph+'}), TableHeader.extend({content:'paragraph+'}),
      UniqueID.configure({types: ['paragraph', 'table']}),
    ],
    injectCSS: false,
    editable: !note.trashed,
    content: asDocument(note.blocks),
    editorProps: {
      // Keep the new line clear of the lower edge when typing at the bottom.
      scrollThreshold: macApp ? {top: 0, right: 0, bottom: 20, left: 0} : undefined,
      scrollMargin: macApp ? {top: 5, right: 5, bottom: 24, left: 5} : undefined,
      // The persisted grid has one cell per position. Let ProseMirror pad
      // uneven rows instead of retaining unsupported merged cells.
      transformPastedHTML(html) {
        if (!/<table[\s>]/i.test(html)) return html
        const template = document.createElement('template')
        template.innerHTML = html
        for (const cell of template.content.querySelectorAll('td,th')) {
          cell.removeAttribute('colspan')
          cell.removeAttribute('rowspan')
        }
        return template.innerHTML
      },
      attributes: {role:'textbox', 'aria-label':t('Notiz'), 'aria-multiline':'true', spellcheck:'true'},
    },
    onUpdate({editor}) { update(readBlocks(editor.state.doc)) },
  })
}

// Apply only the changed slice. A checklist can move an entire paragraph,
// so anchor both ends of a text selection to its persistent paragraph ID.
export function receiveBlocks(editor: Editor, blocks: Block[], page: HTMLElement) {
  const {state,view} = editor
  const next = state.schema.nodeFromJSON(asDocument(blocks))
  const start = state.doc.content.findDiffStart(next.content)
  if (start === null) return
  const end = state.doc.content.findDiffEnd(next.content)!
  const overlap = Math.max(0,start - Math.min(end.a,end.b))
  const tr = state.tr.replace(start,end.a+overlap,next.slice(start,end.b+overlap))
    .setMeta('preventUpdate',true).setMeta('addToHistory',false)
  const {selection} = state
  if (selection instanceof TextSelection) {
    const locate = (pos:number) => {
      const prior = state.doc.resolve(pos)
      let found: number | undefined
      tr.doc.descendants((node, at) => {
        if (node.type.name !== 'paragraph' || node.attrs.id !== prior.parent.attrs.id) return
        const before = prior.parent.textBetween(0,prior.parent.content.size,'','\ufffc')
        const after = node.textBetween(0,node.content.size,'','\ufffc')
        let prefix = 0, suffix = 0
        while (prefix < Math.min(before.length,after.length) && before[prefix] === after[prefix]) prefix++
        while (suffix < Math.min(before.length,after.length)-prefix &&
          before.at(-suffix-1) === after.at(-suffix-1)) suffix++
        const offset = prior.parentOffset
        const mapped = offset <= prefix ? offset : offset >= before.length-suffix
          ? offset + after.length-before.length : Math.min(offset,after.length-suffix)
        found = at+1+mapped
      })
      return found
    }
    const anchor = locate(selection.anchor), head = locate(selection.head)
    if (anchor !== undefined && head !== undefined) tr.setSelection(TextSelection.create(tr.doc,anchor,head))
    if (state.storedMarks) tr.setStoredMarks(state.storedMarks)
  }
  const top = page.getBoundingClientRect().top
  const offset = page.scrollTop
  const visible = Array.from(view.dom.children).find(el => el.getBoundingClientRect().bottom > top)
  const y = visible?.getBoundingClientRect().top
  view.dispatch(tr)
  if (visible?.isConnected && y !== undefined) page.scrollTop += visible.getBoundingClientRect().top - y
  else page.scrollTop = offset
}
