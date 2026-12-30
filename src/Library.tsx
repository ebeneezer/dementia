import {useEffect, useLayoutEffect, useRef, useState, type ReactNode} from 'react'
import {Check, ChevronRight, Copy, Ellipsis, FolderInput, FolderPlus, Pencil, Pin, PinOff, RotateCcw, Trash2} from 'lucide-react'
import {titleOf, type Folder, type Note, type hierarchy} from './model'

export type Item = Folder | Note
export type Task = 'create' | 'rename' | 'move' | 'delete' | 'purge' | 'pin' | 'copy' | 'restore'
export type Context = {item: Item; x:number; y:number}
export type Prompt = {item?:Item; task:Task}
type Tree = ReturnType<typeof hierarchy>
const labelOf = (item: Item) => item.kind === 'directory' ? item.name : titleOf(item)

// A single long press opens the same menu as a secondary click. A swipe cancels it.
export function LibraryItem({item, show, children}: {item: Item; show:(value: Context) => void; children:ReactNode}) {
  const timer = useRef<number | undefined>(undefined)
  const pressed = useRef(false)
  const origin = useRef({x:0,y:0})
  const cancel = () => window.clearTimeout(timer.current)
  useEffect(() => cancel, [])
  return <div className="libraryItem"
    onContextMenu={e => {
      e.preventDefault(); cancel()
      show({item,x:e.clientX,y:e.clientY})
    }}
    onPointerDown={e => {
      pressed.current = false
      cancel()
      if (e.pointerType === 'mouse') return
      const {clientX:x,clientY:y} = e
      origin.current = {x,y}
      timer.current = window.setTimeout(() => {pressed.current = true;show({item,x,y})},500)
    }}
    onPointerMove={e => {
      if (Math.hypot(e.clientX-origin.current.x,e.clientY-origin.current.y) > 10) cancel()
    }}
    onPointerCancel={cancel} onPointerUp={cancel} onPointerLeave={cancel}
    onClickCapture={e => { if (pressed.current) {e.stopPropagation();pressed.current = false} }}>
    {children}
    <button className="more" aria-label={'Optionen für ' + labelOf(item)} onClick={e => {
      const r = e.currentTarget.getBoundingClientRect()
      show({item, x:r.right, y:r.bottom})
    }}><Ellipsis/></button>
  </div>
}

export type Grouping = {default:boolean; folders:Record<string,boolean>}
type GroupOptions = {value:Grouping; disabled:boolean; save:(next:Grouping)=>void}

export function DateGrouping({options,folderId,close,contextMenu=false}: {
  options:GroupOptions; folderId?:string; close:()=>void; contextMenu?:boolean
}) {
  const [expanded,setExpanded] = useState(false)
  const {value,disabled,save} = options
  const setting = folderId ? value.folders[folderId] : undefined
  const role = contextMenu ? 'menuitem' : undefined
  const choose = (option?:boolean) => {
    if (!folderId) return
    const folders = {...value.folders}
    if (option === undefined) delete folders[folderId]
    else folders[folderId] = option
    save({...value,folders})
    close()
  }
  return <>
    <button role={role} aria-expanded={expanded} disabled={disabled}
      onClick={() => setExpanded(!expanded)}>Nach Datum gruppieren<ChevronRight className="disclosure"/></button>
    {expanded && <div className="groupOptions" role="group" aria-label="Datumsgruppen">
      {folderId && <>
        <h3>Dieser Ordner</h3>
        {([undefined,true,false] as const).map(option =>
          <button key={String(option)} role={role} aria-pressed={option === setting} onClick={() => choose(option)}>
            {option === setting && <Check/>}
            {option === undefined ? 'Standard (' + (value.default ? 'Ein' : 'Aus') + ')' : option ? 'Ein' : 'Aus'}
          </button>)}
      </>}
      <h3>Voreinstellung</h3>
      <button role={role} aria-pressed={value.default} onClick={() => {
        save({...value,default:!value.default})
        close()
      }}>{value.default && <Check/>}Alle Ordner gruppieren</button>
    </div>}
  </>
}

export function ContextMenu({context, close, run, purge, inTrash, grouping}: {
  context:Context; close:()=>void; run:(task:Task)=>void; purge:boolean; inTrash:boolean
  grouping:GroupOptions
}) {
  const {item,x,y} = context
  const ref = useRef<HTMLDivElement>(null)
  // Releasing the original long press may dispatch a click over the new menu.
  const tapped = useRef(false)
  useLayoutEffect(() => {
    const menu = ref.current!
    const fit = () => {
      const viewport = window.visualViewport
      const top = viewport?.offsetTop ?? 0
      const height = viewport?.height ?? innerHeight
      menu.style.maxHeight = height-16+'px'
      menu.style.left = Math.max(8,Math.min(x,innerWidth-menu.offsetWidth-8))+'px'
      menu.style.top = Math.max(top+8,Math.min(y,top+height-menu.offsetHeight-8))+'px'
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(menu)
    menu.querySelector('button')?.focus({preventScroll:true})
    window.visualViewport?.addEventListener('resize',fit)
    return () => { observer.disconnect(); window.visualViewport?.removeEventListener('resize',fit) }
  }, [x,y])
  const option = (task:Task,label:string,icon:ReactNode) =>
    <button role="menuitem" className={task === 'delete' || task === 'purge' ? 'danger' : ''}
      onClick={() => run(task)}>{icon}{label}</button>
  return <>
    <div className="scrim" onPointerDown={close} onContextMenu={e => e.preventDefault()}/>
    <div className="menu libraryMenu" role="menu" ref={ref} aria-label={labelOf(item)}
      onPointerDownCapture={() => {tapped.current = true}}
      onClickCapture={e => { if (!tapped.current && e.detail) e.stopPropagation() }}
      onKeyDown={e => {
      if (!['ArrowDown','ArrowUp'].includes(e.key)) return
      const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
      items[(items.indexOf(e.target as HTMLButtonElement)+(e.key==='ArrowDown'?1:-1)+items.length)%items.length].focus()
      e.preventDefault()
    }}>
      {inTrash ? <>
        {option('restore','Wiederherstellen',<RotateCcw/>)}
        {purge && option('purge','Endgültig löschen …',<Trash2/>)}
      </> : <>
        {item.kind === 'document' && (item.pinned ? option('pin','Loslösen',<PinOff/>) : option('pin','Anheften',<Pin/>))}
        {option('rename','Umbenennen …',<Pencil/>)}
        {item.kind === 'directory' ? option('create','Neuer Unterordner …',<FolderPlus/>) : option('copy','Duplizieren',<Copy/>)}
        {option('move','Verschieben …',<FolderInput/>)}
        {item.kind === 'directory' && <DateGrouping options={grouping} folderId={item.id} close={close} contextMenu/>}
        <hr/>
        {option('delete','In den Papierkorb',<Trash2/>)}
      </>}
    </div>
  </>
}

export function LibraryDialog({prompt,tree,close,apply}:{
  prompt: Prompt; tree: Tree; close:()=>void; apply:(value:string)=>void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const {task,item} = prompt
  const folder = !item || item.kind === 'directory'
  const move = task === 'move'
  const remove = task === 'delete' || task === 'purge'
  const current = item?.kind === 'document' ? item.folder : item?.parent ?? ''
  const [name, setName] = useState(move ? current : item && task !== 'create' ? labelOf(item) : 'Neuer Ordner')
  const heading = task === 'create' ? item ? 'Neuer Unterordner' : 'Neuer Ordner' :
    (folder ? 'Ordner' : 'Notiz') + (move ? ' verschieben' : remove ? ' löschen?' : ' umbenennen')
  useLayoutEffect(() => {
    ref.current!.showModal()
    ref.current!.querySelector('input')?.select()
  }, [])
  return <dialog ref={ref} aria-label={heading} onCancel={close}>
    <form onSubmit={e => {
      e.preventDefault()
      if (move || remove || name.trim()) apply(name.trim())
    }}>
      <h2>{heading}</h2>
      {remove ? <p>{task === 'purge' ? '„'+name+'“ wird endgültig gelöscht. Das lässt sich nicht rückgängig machen.' :
        '„'+name+'“ wird mit allen Unterordnern und Notizen in den Papierkorb verschoben.'}</p>
        : move ? <select aria-label="Zielordner" value={name} onChange={e => setName(e.target.value)}>
          {folder && <option value="">Auf diesem Gerät</option>}
          {tree.live.filter(({folder:f}) => !folder || !tree.within(f.id,item!.id)).map(({folder:f,depth}) =>
            <option key={f.id} value={f.id}>{'　'.repeat(depth)+f.name}</option>)}
        </select> : <input aria-label={folder ? 'Ordnername' : 'Notiztitel'}
          value={name} onChange={e => setName(e.target.value)}/>}
      <div><button type="button" onClick={close}>Abbrechen</button>
        <button className={remove ? 'danger' : 'primary'} disabled={move ? name === current : !name.trim()}>
          {move ? 'Verschieben' : task === 'purge' ? 'Endgültig löschen' : remove ? 'In den Papierkorb' : 'OK'}
        </button>
      </div>
    </form>
  </dialog>
}
