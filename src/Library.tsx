import {useEffect, useLayoutEffect, useRef, useState, type ReactNode} from 'react'
import {Copy, Ellipsis, FolderInput, FolderPlus, Pencil, Pin, PinOff, RotateCcw, Trash2} from 'lucide-react'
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

export function ContextMenu({context, close, run, purge, inTrash}: {
  context:Context; close:()=>void; run:(task:Task)=>void; purge:boolean; inTrash:boolean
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
    menu.querySelector('button')?.focus({preventScroll:true})
    window.visualViewport?.addEventListener('resize',fit)
    return () => window.visualViewport?.removeEventListener('resize',fit)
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
      const items = Array.from(e.currentTarget.querySelectorAll('button'))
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
