import {Dialog} from './Dialog'
import {german,t} from './language'
import {useEffect, useLayoutEffect, useRef, useState, type ReactNode} from 'react'
import {LockKeyhole,LockKeyholeOpen,FileText,FileDown,Check, ChevronRight, Copy, Ellipsis, FolderInput, FolderPlus, Pencil, Pin, PinOff, RotateCcw, Share, Trash2} from 'lucide-react'
import {titleOf, type Folder, type Note, type hierarchy} from './model'

export type Item = Folder | Note
export type Task = 'code' | 'lock' | 'unlock' | 'close' | 'unprotect' | 'share' | 'markdown' | 'pdf' | 'create' | 'rename' | 'move' | 'delete' | 'purge' | 'pin' | 'copy' | 'restore'
export type Context = {item: Item; x:number; y:number; editor?:boolean}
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
      // On a hybrid device choose per gesture, even if it reports no touch points.
      const row=(e.target as Element).closest<HTMLButtonElement>('button[data-item]')
      if(row) row.draggable=e.pointerType==='mouse' && e.button===0 && !item.trashed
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
    <button className="more" aria-label={t('Optionen für ') + labelOf(item)} onClick={e => {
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
      onClick={() => setExpanded(!expanded)}>{t('Nach Datum gruppieren')}<ChevronRight className="disclosure"/></button>
    {expanded && <div className="groupOptions" role="group" aria-label={t('Datumsgruppen')}>
      {folderId && <>
        <h3>{t('Dieser Ordner')}</h3>
        {([undefined,true,false] as const).map(option =>
          <button key={String(option)} role={role} aria-pressed={option === setting} onClick={() => choose(option)}>
            {option === setting && <Check/>}
            {option === undefined ? t('Standard (') + (value.default ? t('Ein') : t('Aus')) + ')' : option ? t('Ein') : t('Aus')}
          </button>)}
      </>}
      <h3>{t('Voreinstellung')}</h3>
      <button role={role} aria-pressed={value.default} onClick={() => {
        save({...value,default:!value.default})
        close()
      }}>{value.default && <Check/>}{t('Alle Ordner gruppieren')}</button>
    </div>}
  </>
}

export function ContextMenu({context, close, run, purge, inTrash, grouping, share, guarded, opened, deviceCode}: {
  context:Context; close:()=>void; run:(task:Task)=>void; purge:boolean; inTrash:boolean
  share?:string;guarded:boolean;opened:boolean;deviceCode:boolean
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
      {item.protection ? (inTrash ? <>
        {item.trashed && option('restore',t('Wiederherstellen'),<RotateCcw/>)}
        {purge && option('purge',t('Endgültig löschen …'),<Trash2/>)}
      </> : <>
        {option('move',t('Verschieben …'),<FolderInput/>)}
        {item.kind==='document' && option('delete',t('In den Papierkorb'),<Trash2/>)}
      </>) : <>
      {!inTrash && item.kind === 'document' && (item.pinned ? option('pin',t('Loslösen'),<PinOff/>) : option('pin',t('Anheften'),<Pin/>))}
      {!inTrash && !opened && option('lock',context.editor?t('Notiz sperren'):t('Sperren'),<LockKeyhole/>)}
      {opened && option('close',t('Jetzt sperren'),<LockKeyhole/>)}
      {deviceCode && option('code',t('Sperrcode anzeigen'),<LockKeyholeOpen/>)}
      {opened && option('unprotect',t('Sperre entfernen …'),<LockKeyholeOpen/>)}
      {(!inTrash || guarded) && <hr/>}
      {inTrash ? <>
        {option('restore',t('Wiederherstellen'),<RotateCcw/>)}
        {purge && option('purge',t('Endgültig löschen …'),<Trash2/>)}
      </> : <>
        {option('rename',t('Umbenennen …'),<Pencil/>)}
        {item.kind === 'directory' ? option('create',t('Neuer Unterordner …'),<FolderPlus/>) : option('copy',t('Duplizieren'),<Copy/>)}
        {option('move',t('Verschieben …'),<FolderInput/>)}
        {share && option('share',share,<Share/>)}
        {item.kind==='document' && <>
          {option('markdown',t('Als Markdown exportieren'),<FileText/>)}
          {option('pdf',t('Als PDF exportieren'),<FileDown/>)}
        </>}
        {item.kind === 'directory' && <DateGrouping options={grouping} folderId={item.id} close={close} contextMenu/>}
        <hr/>
        {option('delete',t('In den Papierkorb'),<Trash2/>)}
      </>}
      </>}
    </div>
  </>
}

export function EmptyTrashDialog({summary,protectedItems,close,confirm}:{
  summary:string; protectedItems:boolean; close:()=>void; confirm:()=>Promise<void>
}) {
  const ref=useRef<HTMLDialogElement>(null)
  const [busy,setBusy]=useState(false)
  useLayoutEffect(()=>{ref.current!.showModal()},[])
  return <Dialog ref={ref} aria-label={t('Papierkorb leeren?')} onCancel={e=>{
    e.preventDefault()
    if(!busy) close()
  }}>
    <h2>{t('Papierkorb leeren?')}</h2>
    <p>{summary}</p>
    {protectedItems && <p>{t('Gesperrte Einträge und ihre übergeordneten Ordner bleiben im Papierkorb.')}</p>}
    <p>{t('Das lässt sich nicht rückgängig machen.')}</p>
    <div>
      <button disabled={busy} onClick={close}>{t('Abbrechen')}</button>
      <button className="danger" disabled={busy} onClick={()=>{setBusy(true);void confirm()}}>
        {busy?t('Bitte warten …'):t('Endgültig löschen')}
      </button>
    </div>
  </Dialog>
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
  const [name, setName] = useState(move ? current : item && task !== 'create' ? labelOf(item) : t('Neuer Ordner'))
  const heading = task === 'create' ? item ? t('Neuer Unterordner') : t('Neuer Ordner') :
    german ? (folder ? 'Ordner' : 'Notiz') + (move ? ' verschieben' : remove ? ' löschen?' : ' umbenennen') :
    (move ? 'Move ' : remove ? 'Delete ' : 'Rename ') + (folder ? 'Folder' : 'Note') + (remove ? '?' : '')
  useLayoutEffect(() => {
    ref.current!.showModal()
    ref.current!.querySelector('input')?.select()
  }, [])
  return <Dialog ref={ref} aria-label={heading} onCancel={close}>
    <form onSubmit={e => {
      e.preventDefault()
      if (move || remove || name.trim()) apply(name.trim())
    }}>
      <h2>{heading}</h2>
      {remove ? <p>{task === 'purge' ? (german?'„':'“')+name+t('“ wird endgültig gelöscht. Das lässt sich nicht rückgängig machen.') :
        (german?'„':'“')+name+t('“ wird mit allen Unterordnern und Notizen in den Papierkorb verschoben.')}</p>
        : move ? <select aria-label={t('Zielordner')} value={name} onChange={e => setName(e.target.value)}>
          {folder && <option value="">{t('Auf diesem Gerät')}</option>}
          {tree.live.filter(({folder:f}) => !folder || !tree.within(f.id,item!.id)).map(({folder:f,depth}) =>
            <option key={f.id} value={f.id}>{'　'.repeat(depth)+f.name}</option>)}
        </select> : <input aria-label={folder ? t('Ordnername') : t('Notiztitel')}
          value={name} onChange={e => setName(e.target.value)}/>}
      <div><button type="button" onClick={close}>{t('Abbrechen')}</button>
        <button className={remove ? 'danger' : 'primary'} disabled={move ? name === current : !name.trim()}>
          {move ? t('Verschieben') : task === 'purge' ? t('Endgültig löschen') : remove ? t('In den Papierkorb') : 'OK'}
        </button>
      </div>
    </form>
  </Dialog>
}
