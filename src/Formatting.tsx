import {t} from './language'
import {useEffect, useLayoutEffect, useRef, useState, type ReactNode} from 'react'
import type {Editor} from '@tiptap/core'
import {CellSelection, moveTableColumn, moveTableRow, selectedRect, TableMap} from '@tiptap/pm/tables'
import {TextSelection} from '@tiptap/pm/state'
import {Bold, Check, ChevronDown, ChevronUp, Ellipsis, EllipsisVertical, Highlighter, IndentDecrease,
  IndentIncrease, Italic, List, ListChecks, ListMinus, ListOrdered, RotateCcw, Strikethrough, Type, Underline, X} from 'lucide-react'
import {appleKeys, changeIndent, listKeys, setStyle, toggleList} from './editor'
import {colors, fonts, sizes, textColors, type Color, type List as ListType, type Style, type TextColor} from './model'

const styles: [Style | keyof typeof listKeys,string][] = [
  ['title',t('Titel')], ['heading',t('Überschrift')], ['subheading',t('Unterüberschrift')],
  ['text','Text'], ['mono',t('Festbreite')], ['bullet',t('Aufzählungsliste')],
  ['dash',t('Spiegelstrichliste')], ['number',t('Nummerierte Liste')], ['quote',t('Zitat')],
]
const lists: [ListType,string,ReactNode][] = [
  ['bullet',t('Aufzählung'),<List/>], ['dash',t('Strichliste'),<ListMinus/>],
  ['number',t('Nummerierung'),<ListOrdered/>], ['task',t('Checkliste'),<ListChecks/>],
]
const names: Record<Color,string> = {yellow:t('Gelb'),green:t('Grün'),blue:t('Blau'),pink:t('Rosa'),purple:t('Violett')}
const ink = (color?: TextColor) => color ? 'var(--text-' + color + ')' : 'var(--ink)'

export function FormatPanel({editor, mobile, close}: {editor: Editor; mobile: boolean; close: (focus: boolean) => void}) {
  const panel = useRef<HTMLDivElement>(null)
  const [color,setColor] = useState<Color>('yellow')
  const [picker,setPicker] = useState<'text' | 'marker' | 'font'>()
  const {style, kind, indent} = editor.getAttributes('paragraph')
  const selectedColor = editor.getAttributes('highlight').color ?? colors[color]
  const foreground: TextColor | undefined = editor.getAttributes('textColor').color
  useLayoutEffect(() => {
    if (picker === 'font') panel.current?.lastElementChild?.scrollIntoView({block:'nearest'})
  }, [picker])
  useLayoutEffect(() => {
    if (mobile) {
      editor.view.dom.blur()
      panel.current?.querySelector('.styleOptions [aria-pressed=true]')?.scrollIntoView({
        block:'nearest', inline:'nearest',
      })
    }
    const outside = (e: PointerEvent) => {
      const el = e.target as HTMLElement
      if (!panel.current?.contains(el) && !el.closest('[aria-label="'+t('Formatierung')+'"]')) close(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(true) }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape, true)
    }
  }, [editor, mobile, close])
  const tool = (label: string, icon: ReactNode, run: () => void, pressed?: boolean, disabled = false) =>
    <button type="button" key={label} title={label} aria-label={label} aria-pressed={pressed} disabled={disabled}
      onClick={run}>{icon}</button>
  return <div ref={panel} className="formatPanel" role="group" aria-label="Format" onMouseDown={e => e.preventDefault()}>
    {mobile && <div className="panelHeading"><strong>Format</strong><span className="spacer"/>
      {tool(t('Format schließen'), <X/>, () => close(true))}</div>}
    <div className="styleOptions" role="group" aria-label={t('Absatzstile')}>
      {styles.map(([id,label]) => {
        const list = id === 'bullet' || id === 'dash' || id === 'number'
        const selected = list ? kind === id : style === id && kind === 'text'
        return <button key={id} data-style={id} aria-pressed={selected} onClick={() => {
          if (list) toggleList(editor,id)
          else setStyle(editor,id)
          if (!mobile) close(true)
        }}>
          {!mobile && selected && <Check/>}{label}
          {!mobile && list && <kbd aria-hidden="true">{appleKeys ? '⇧⌘' : t('Strg+⇧+')}{listKeys[id]}</kbd>}
        </button>
      })}
    </div>
    <div className="formatRow">
      {tool(t('Fett'),<Bold/>,() => editor.commands.toggleBold(), editor.isActive('bold'))}
      {tool(t('Kursiv'),<Italic/>,() => editor.commands.toggleItalic(), editor.isActive('italic'))}
      {tool(t('Unterstreichen'),<Underline/>,() => editor.commands.toggleUnderline(), editor.isActive('underline'))}
      {tool(t('Durchstreichen'),<Strikethrough/>,() => editor.commands.toggleStrike(), editor.isActive('strike'))}
      <span className="separator"/>
      {tool(t('Schriftfarbe'), <span className="inkButton" style={{borderColor:ink(foreground)}}>A</span>,
        () => setPicker(picker === 'text' ? undefined : 'text'), picker === 'text')}
      {tool(t('Textmarker'),<Highlighter/>,() => editor.isActive('highlight') ? editor.commands.unsetHighlight()
        : editor.commands.setHighlight({color:colors[color]}), editor.isActive('highlight'))}
      {tool(t('Markerfarbe'), <span className="swatch" style={{background:selectedColor}}/>,
        () => setPicker(picker === 'marker' ? undefined : 'marker'), picker === 'marker')}
    </div>
    {picker === 'text' && <div className="inkPicker" role="group" aria-label={t('Schriftfarben')}>
      <div className="panelHeading">
        <strong>{t('Schriftfarbe')}</strong><span className="spacer"/>
        <button type="button" onClick={() => {
          editor.commands.unsetMark('textColor')
          setPicker(undefined)
        }}><RotateCcw/>{t('Automatisch')}</button>
      </div>
      <div className="formatRow swatches">
        {(Object.keys(textColors) as TextColor[]).map(c => tool(textColors[c],
          <span className="swatch" style={{background:ink(c)}}/>, () => {
            editor.commands.setMark('textColor',{color:c})
            setPicker(undefined)
          }, c === foreground))}
      </div>
    </div>}
    {picker === 'marker' && <div className="formatRow swatches" role="group" aria-label={t('Markerfarben')}>
      {(Object.keys(colors) as Color[]).map(c => tool(names[c],
        <span className="swatch" style={{background:colors[c]}}/>, () => {
          setColor(c); setPicker(undefined); editor.commands.setHighlight({color:colors[c]})
        }, colors[c] === selectedColor))}
    </div>}
    <div className="formatRow">
      {lists.map(([id,label,icon]) => tool(label, icon, () => {
        toggleList(editor,id)
        if (!mobile) close(true)
      }, kind === id))}
      <span className="separator"/>
      {tool(t('Einzug verkleinern'),<IndentDecrease/>, () => changeIndent(editor,-1), undefined, !indent)}
      {tool(t('Einzug vergrößern'),<IndentIncrease/>, () => changeIndent(editor,1), undefined, indent >= 8)}
      {tool(t('Schrift'),<Type/>, () => setPicker(picker === 'font' ? undefined : 'font'), picker === 'font')}
    </div>
    {picker === 'font' && <>
      <div className="formatRow" role="group" aria-label={t('Schriftart')}>
        {tool(t('Standardschrift'),t('Standard'),() => editor.commands.unsetMark('textFont'), !editor.isActive('textFont'))}
        {Object.entries(fonts).map(([font,label]) =>
          tool(label, <span data-text-font={font}>{label}</span>, () => editor.commands.setMark('textFont',{font}),
            editor.isActive('textFont',{font})))}
      </div>
      <div className="formatRow" role="group" aria-label={t('Schriftgröße')}>
        {Object.entries({small:sizes.small, normal:t('Standardgröße'), large:sizes.large, xlarge:sizes.xlarge}).map(([size,label]) =>
          tool(label, <span data-text-size={size}>A</span>,
            () => size === 'normal' ? editor.commands.unsetMark('textSize') : editor.commands.setMark('textSize',{size}),
            size === 'normal' ? !editor.isActive('textSize') : editor.isActive('textSize',{size})))}
      </div>
    </>}
  </div>
}

type Axis = 'row' | 'column'

function focusCell(editor: Editor, tablePos: number, row: number, column: number) {
  const {doc,tr} = editor.state
  const table = doc.nodeAt(tablePos)
  if (table?.type.name !== 'table') return
  const map = TableMap.get(table)
  const at = tablePos + 1 + map.positionAt(Math.min(row,map.height-1), Math.min(column,map.width-1), table)
  tr.setSelection(TextSelection.near(doc.resolve(at + 1)))
  editor.view.dispatch(tr.scrollIntoView())
  editor.view.focus()
}

export function insertTable(editor: Editor) {
  if (editor.isActive('table')) return
  const from = editor.state.selection.from
  editor.chain().focus().insertTable({rows:2,cols:2,withHeaderRow:false}).run()
  let inserted = -1
  editor.state.doc.forEach((node, pos) => {
    if (node.type.name === 'table' && pos >= from - 1 && inserted < 0) inserted = pos
  })
  if (inserted >= 0) focusCell(editor, inserted, 0, 0)
}

type Position = {x:number; y:number; top:number; left:number; width:number; height:number}

export function TableHandles({editor, mobile}: {editor: Editor; mobile:boolean}) {
  const [pos, setPos] = useState<Position>()
  const [menu, setMenu] = useState<Axis>()
  const controls = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const view = editor.view
    const page = view.dom.closest('.page')!
    const section = page.closest('.editor')!
    const measure = () => {
      if (!editor.isActive('table')) return setPos(undefined)
      const {tableStart,table,map,left,top} = selectedRect(editor.state)
      const node = view.nodeDOM(tableStart + map.positionAt(top,left,table))
      if (!(node instanceof HTMLElement)) return setPos(undefined)
      const bounds = section.getBoundingClientRect()
      const visible = page.getBoundingClientRect()
      const cell = node.getBoundingClientRect()
      const grid = node.closest('table')!.getBoundingClientRect()
      if (grid.bottom < visible.top || grid.top > visible.bottom) return setPos(undefined)
      const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
      setPos({
        x:clamp(cell.x + cell.width/2 - bounds.x, 34, bounds.width - 22),
        y:clamp(cell.y + cell.height/2, visible.top + 16, visible.bottom - 16) - bounds.y,
        top:Math.max(grid.top - 10, visible.top + 9) - bounds.y,
        left:Math.max(grid.left - 10, visible.left + 10) - bounds.x,
        width:bounds.width,height:visible.bottom - bounds.top,
      })
    }
    const observer = new ResizeObserver(measure)
    observer.observe(page)
    observer.observe(view.dom)
    page.addEventListener('scroll',measure,true)
    editor.on('transaction',measure)
    measure()
    return () => {
      observer.disconnect()
      page.removeEventListener('scroll',measure,true)
      editor.off('transaction',measure)
    }
  }, [editor])
  useEffect(() => {
    if (!menu) return
    const outside = (e: PointerEvent) => {
      if (!controls.current?.contains(e.target as HTMLElement)) setMenu(undefined)
    }
    const escape = (e: KeyboardEvent) => {if (e.key === 'Escape') setMenu(undefined)}
    document.addEventListener('pointerdown',outside)
    document.addEventListener('keydown',escape)
    return () => {
      document.removeEventListener('pointerdown',outside)
      document.removeEventListener('keydown',escape)
    }
  }, [menu])
  if (!pos || editor.isDestroyed || !editor.isActive('table')) return null
  const {top,left,tableStart,map,table} = selectedRect(editor.state)
  const row = menu === 'row'
  const index = row ? top : left
  const size = row ? map.height : map.width
  const select = (axis: Axis, direct: boolean) => {
    if (axis === menu) return setMenu(undefined)
    const {doc,tr,selection:previous} = editor.state
    const cell = doc.resolve(tableStart + map.positionAt(top,left,table))
    const selection = axis === 'row' ? CellSelection.rowSelection(cell) : CellSelection.colSelection(cell)
    editor.view.dispatch(tr.setSelection(selection))
    if (mobile || direct || matchMedia('(pointer:coarse)').matches || selection.eq(previous)) setMenu(axis)
    else {
      setMenu(undefined)
      editor.view.focus()
    }
  }
  const apply = (command: () => boolean, target: number) => {
    setMenu(undefined)
    if (command()) focusCell(editor,tableStart-1,row ? target : 0,row ? 0 : target)
  }
  const move = (delta: number) => {
    const fn = row ? moveTableRow : moveTableColumn
    apply(() => fn({from:index,to:index+delta,select:false})(editor.state,editor.view.dispatch), index+delta)
  }
  return <div ref={controls} className="tableTools" onMouseDown={e => e.preventDefault()}>
    <button className="handle rowHandle" aria-label={t('Zeilenoptionen')} style={{top:pos.y,left:pos.left}}
      aria-expanded={menu === 'row'} onClick={e => select('row',!e.detail)}><EllipsisVertical/></button>
    <button className="handle colHandle" aria-label={t('Spaltenoptionen')} style={{top:pos.top,left:pos.x}}
      aria-expanded={menu === 'column'} onClick={e => select('column',!e.detail)}><Ellipsis/></button>
    {menu && <div className="menu gridMenu" role="group" aria-label={row ? t('Zeile') : t('Spalte')}
      style={{top:Math.max(4, Math.min((row ? pos.y : pos.top)+12, pos.height-224)),
        left:Math.max(6,Math.min(row ? pos.left+10 : pos.x-96,pos.width-225)),maxHeight:pos.height-8}}>
      <button onClick={() => apply(row ? editor.commands.addRowBefore : editor.commands.addColumnBefore, index)}>
        {row ? t('Oberhalb hinzufügen') : t('Links hinzufügen')}</button>
      <button onClick={() => apply(row ? editor.commands.addRowAfter : editor.commands.addColumnAfter,index+1)}>
        {row ? t('Unterhalb hinzufügen') : t('Rechts hinzufügen')}</button>
      <button disabled={!index} onClick={() => move(-1)}><ChevronUp/>{row ? t('Nach oben') : t('Nach links')}</button>
      <button disabled={index === size-1} onClick={() => move(1)}><ChevronDown/>{row ? t('Nach unten') : t('Nach rechts')}</button>
      <hr/>
      <button className="danger" onClick={() => apply(row ? editor.commands.deleteRow : editor.commands.deleteColumn,index)}>
        {row ? t('Zeile löschen') : t('Spalte löschen')}</button>
      <button className="danger" onClick={() => {setMenu(undefined);editor.chain().focus().deleteTable().run()}}>{t('Tabelle löschen')}</button>
    </div>}
  </div>
}
