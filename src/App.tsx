import {LockDialog} from './LockDialog'
import {systemUnlockEnabled,unlockLabel,unlockSetting} from './biometry'
import {Notice} from './Dialog'
import {forgetDevice,hasDeviceCode} from './deviceLock'
import {v4 as uuid} from 'uuid'
import {Locks,layer,lockTitle,type Layer,type LockRequest} from './protection'
import {LockKeyhole} from 'lucide-react'
import {LockSymbol} from './LockSymbol'
import {Capture,type CaptureMode} from './Capture'
import {AndroidShare} from './AndroidShare'
import {android,iosApp,windowsApp} from './platform'
import {isTauri} from '@tauri-apps/api/core'
import {macCamera} from './macCamera'
import {t,locale} from './language'
import {Backup} from './Backup'
import {saveFile} from './files'
import {pdf,markdown} from './export'
import {Attach,insertFiles,watchFileDrops,FileDialog,Thumbnail,type FileActions,type SelectedFile} from './Attachments'
import {AttachmentTools} from './AttachmentTools'
import {attachments} from './model'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { explanation, Sync } from './sync'
import { SyncDialog } from './SyncDialog'
import { SharedMove, SharingDialog, shareLabel, sharingEnabled, useSharing } from './SharingDialog'
import { Share, UsersRound } from 'lucide-react'
import type { Editor } from '@tiptap/core'
import {
  Cloud, Check, ChevronLeft, ChevronRight, CircleEllipsis, CirclePlus, Folder as FolderIcon, FolderClosed,
  FolderPlus, ListMinus, ListChecks, PanelLeft, Pin, Trash2, RotateCcw, Table, Table2, Redo2, Search, SquarePen, Undo2, X,
} from 'lucide-react'
import { createEditor, receiveBlocks, toggleList, tools } from './editor'
import { duplicate, hierarchy, isEmpty, matches, newFolder, newNote, paragraph, previewOf, titleOf, trashContents, type Folder, type Note } from './model'
import { Writer, type Store } from './storage'
import { OfflineNotice } from './OfflineNotice'
import { FormatPanel, insertTable, TableHandles } from './Formatting'
import { ContextMenu, DateGrouping, EmptyTrashDialog, LibraryDialog, LibraryItem, type Grouping, type Prompt, type Context, type Item, type Task } from './Library'
import {useLibraryDrag} from './useLibraryDrag'

const ImportDialog=lazy(()=>import('./onenote/ImportDialog'))

// Keep the editor in one column when a phone is turned sideways.
const narrow = matchMedia('(max-width:720px), (pointer:coarse) and (max-width:1100px) and (max-height:540px)')
const browser = !isTauri() && !android
const folderViewKey = 'dementia.folderView'

// Keep only the selected ID and the open pane in this tab, never names,
// search text or unlock state. A bare ID represents the note list.
function readFolderView() {
  if (!browser) return
  try {
    const value = sessionStorage.getItem(folderViewKey)
    if (value) {
      const [id,pane] = value.split('/')
      return {id,pane,value}
    }
  } catch { /* Storage may be disabled. */ }
}

const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' })
const clock = new Intl.DateTimeFormat(locale, { timeStyle: 'short' })
const shortDate = new Intl.DateTimeFormat(locale, { dateStyle: 'short' })
function countLabel(notes: number, folders: number) {
  const label = notes === 1 ? t('1 Notiz') : notes + t(' Notizen')
  if (!folders) return label
  return (folders===1?t('1 Ordner'):folders + t(' Ordner')) + (notes ? ' · ' + label : '')
}

function dateGroup(time: number) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  if (time >= +today) return t('Heute')
  if (time >= today.setDate(today.getDate() - 1)) return t('Gestern')
  if (time >= today.setDate(today.getDate() - 6)) return t('Vorherige 7 Tage')
  return t('Älter')
}

type ActionProps = {
  label: string
  children: ReactNode
  onClick: () => void
  disabled?: boolean
  pressed?: boolean
}

function Action({ label, children, ...props }: ActionProps) {
  return <button className="action" title={label} aria-label={label} aria-pressed={props.pressed}
    onMouseDown={e => e.preventDefault()} onClick={props.onClick} disabled={props.disabled}>{children}</button>
}

type Pane = 'folders' | 'list' | 'editor'
type Sort = 'modified' | 'title'
const byDate = (a: Note, b: Note) => b.modified - a.modified
const byTitle = (a: Note, b: Note) => titleOf(a).localeCompare(titleOf(b), locale)
const pinnedFirst = (sort: Sort) => (a: Note, b: Note) =>
  Number(b.pinned) - Number(a.pinned) || (sort === 'title' ? byTitle : byDate)(a,b)

export default function App({ store }: { store: Store }) {
  const [writer] = useState(() => new Writer(store))
  const [sync] = useState(() => new Sync(writer))
  const [showSync,setShowSync] = useState(false)
  useSyncExternalStore(sync.subscribe, sync.snapshot)
  const sharing=useSharing(sync)
  const [sharingId,setSharingId]=useState<string>()
  const [sharedMove,setSharedMove]=useState<{id:string;folder:string}>()
  const [importing,setImporting]=useState(false)
  const [backup,setBackup]=useState<'save'|'restore'>()
  const [attachment,setAttachment]=useState<SelectedFile>()
  const [file,setFile]=useState<SelectedFile>()
  const [capture,setCapture]=useState<{mode:CaptureMode;editor:Editor;pos:number}>()
  const [fileError,setFileError]=useState('')
  const actions:FileActions={store,select:setAttachment,error:setFileError,busy:delta=>sync.fileActivity(delta)}
  const [problem, setProblem] = useState('')
  const [locks]=useState(()=>new Locks())
  const [request,setRequest]=useState<LockRequest>()
  const [moving,setMoving]=useState(false)
  const [systemUnlock,setSystemUnlock]=useState(systemUnlockEnabled)
  useEffect(()=>{
    function changed(e:StorageEvent) {
      if(e.key!==unlockSetting && e.key!==null) return
      setRequest(undefined)
      setSystemUnlock(systemUnlockEnabled())
    }
    window.addEventListener('storage',changed)
    return ()=>window.removeEventListener('storage',changed)
  },[])
  function toggleSystemUnlock() {
    setMenu(false)
    try {
      // Save the preference synchronously, including immediately before an
      // offline reload. Only consult the authenticator for a lock operation.
      localStorage.setItem(unlockSetting,systemUnlock?'off':'on')
      setSystemUnlock(!systemUnlock)
    } catch {setFileError(t('Die Systemfreigabe konnte nicht geändert werden.'))}
  }
  const [epoch,refreshLocks]=useState(0)
  const [rawFolders, setFolders] = useState(() => store.entries.filter(r => r.kind === 'directory')
    .sort((a, b) => a.modified - b.modified))
  const [rawNotes, setNotes] = useState(() => store.entries.filter(r => r.kind === 'document').sort(pinnedFirst('modified')))
  const access=useMemo(()=>locks.view(rawFolders,rawNotes),[rawFolders,rawNotes,epoch])
  const {folders,notes}=access
  const tree = useMemo(() => hierarchy(folders), [folders])
  const [savedView] = useState(readFolderView)
  const [folderId, setFolderId] = useState(() => {
    const id = savedView?.id
    return id === 'all' || (id && tree.byId.has(id) && !tree.hidden.has(id)) ? id : tree.live[0].folder.id
  })
  const folder = (!tree.hidden.has(folderId) && tree.byId.get(folderId)) || tree.live[0].folder
  const [trash, setTrash] = useState(savedView?.id === 'trash')
  // The aggregate is a view only. New notes still need a real destination.
  const allNotes = !trash && folderId === 'all'
  const [collapsed, setCollapsed] = useState(new Set<string>())
  const [search, setSearch] = useState('')
  const [searchScope, setSearchScope] = useState<'notes' | 'folders' | 'subtree'>('notes')
  const [sort, setSort] = useState<Sort>(() => localStorage.getItem('sortNotes') === 'title' ? 'title' : 'modified')
  const [grouping,setGrouping] = useState<Grouping>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('dateGrouping') ?? 'null')
      if (typeof saved?.default === 'boolean' && saved.folders && typeof saved.folders === 'object') return saved
    } catch { /* Invalid view settings must not prevent opening notes. */ }
    return {default:true,folders:{}}
  })
  const [automatic, setAutomatic] = useState(() => localStorage.getItem('sortCompleted') !== 'manual')
  const [previewSize,setPreviewSize]=useState(()=>localStorage.getItem('attachmentSize'))
  const [menu, setMenu] = useState(false)
  const indicatedSize=useMemo(()=>{
    if(!menu || previewSize) return previewSize
    // Older builds stored individual sizes. Mixed notes have no single choice
    // until the user sets a device-wide preference.
    const sizes=new Set<boolean>()
    for(const note of notes) {
      for(const file of attachments(note)) sizes.add(file.small)
      if(sizes.size>1) return
    }
    return sizes.has(true)?'small':'large'
  },[menu,notes,previewSize])
  const [format, setFormat] = useState(false)
  const [context, setContext] = useState<Context>()
  const [prompt, setPrompt] = useState<Prompt>()
  const [emptying,setEmptying]=useState<ReturnType<typeof trashContents>>()
  const [mobile, setMobile] = useState(narrow.matches)
  const web = browser && !mobile
  const inlineParent = !mobile && prompt?.task === 'create' ? prompt.item : undefined
  const [sidebar, setSidebar] = useState(() => !browser || localStorage.getItem('pinFolders') === '1')
  const [pane, setPane] = useState<Pane>(!web || (!sidebar && savedView?.pane === 'folders') ? 'folders' : 'list')
  const browsingFolders = web && !sidebar && pane === 'folders'
  const viewId = trash ? 'trash' : allNotes ? 'all' : folder.id
  const folderView = browsingFolders ? viewId+'/folders' : viewId
  const lastView = useRef(savedView?.value)
  useLayoutEffect(() => {
    if (!browser || lastView.current === folderView) return
    try {
      sessionStorage.setItem(folderViewKey,folderView)
      lastView.current = folderView
    } catch { /* Navigation still works when browser storage is unavailable. */ }
  }, [folderView])
  const folderRows = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (web && (sidebar || browsingFolders))
      folderRows.current?.querySelector('[aria-current="true"]')?.scrollIntoView({block:'nearest'})
  }, [web,sidebar,browsingFolders])
  const [folderSearch,setFolderSearch] = useState(false)
  const [toolbar, setToolbar] = useState<ReturnType<typeof tools>>()
  const editor = useRef<Editor | null>(null)
  const host = useRef<HTMLDivElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const listOffset = useRef(0)
  const searchField = useRef<HTMLInputElement>(null)
  const folderField = useRef<HTMLInputElement>(null)
  const focusNew = useRef(false)
  const draft = useRef<string | undefined>(undefined)
  const term = search.trim().toLocaleLowerCase()
  const query = searchScope === 'folders' ? '' : term
  const folderQuery = searchScope === 'notes' ? '' : term
  const scoped = searchScope === 'subtree'
  const listTitle = query && !scoped ? t('Suchergebnisse') : trash ? t('Papierkorb') : allNotes ? t('Alle Notizen') : folder.name
  const groupOptions = {
    value:grouping, disabled:sort === 'title',
    save(next:Grouping) {
      localStorage.setItem('dateGrouping',JSON.stringify(next))
      setGrouping(next)
    },
  }
  const activeFolder = query || trash || allNotes ? undefined : folder.id
  const grouped = sort === 'modified' && ((activeFolder ? grouping.folders[activeFolder] : undefined) ?? grouping.default)
  const inTrash = (n: Note) => n.trashed || tree.hidden.has(n.folder)
  // Only explicitly trashed folders have their own row. Their children
  // return with the parent when the folder is restored.
  const trashedFolders = folders.filter(f => f.trashed)
  const visibleFolders = trash ? trashedFolders.filter(f => !query || f.name.toLocaleLowerCase().includes(query)) : []
  // Count each matching note once at its root. Only opening that root reveals
  // the individual hits, even if a branch had been collapsed before searching.
  const {counts,activeNotes} = useMemo(() => {
    const counts = new Map<string,number>()
    let activeNotes = 0
    for (const note of notes) {
      if (inTrash(note)) continue
      activeNotes++
      if (folderQuery && !matches(note,folderQuery)) continue
      const id = folderQuery ? tree.path(note.folder)[0]?.id : note.folder
      if (id) counts.set(id,(counts.get(id) ?? 0)+1)
    }
    return {counts,activeNotes}
  }, [notes,tree,folderQuery])
  const trashCount = trashedFolders.length + (notes.length - activeNotes)
  const collect = (term: string, root?: string, deleted = trash) => notes.filter(n => inTrash(n) === deleted &&
    (term ? (!root || tree.within(n.folder,root)) && matches(n,term) : deleted || allNotes || n.folder === folder.id)).sort(pinnedFirst(sort))
  const visible = useMemo(() => collect(query,scoped ? folder.id : undefined), [notes,folder,allNotes,query,scoped,sort,tree,trash])
  const [selected, setSelected] = useState(() => mobile ? undefined :
    web ? visible[0]?.id : notes.find(n => n.folder === folder.id && !n.trashed)?.id)
  const pinned = !trash && visible[0]?.pinned
  const section = (n: Note) => n.pinned && !trash ? t('Angeheftet')
    : grouped ? dateGroup(n.modified) : pinned ? t('Notizen') : ''
  const summary = countLabel(visible.length, visibleFolders.length)
  const chosen = notes.find(n => n.id === selected && inTrash(n) === trash)
  const offlineConflict=chosen && !chosen.protection && sync.replica?.conflicts.get(chosen.id)?.installed
  const current = chosen?.protection || offlineConflict ? undefined : chosen
  const closed = chosen?.protection ? chosen : !current && activeFolder && folder.protection ? folder : undefined
  const lookup=(id:string)=>notes.find(n=>n.id===id) ?? tree.byId.get(id)
  function canMove(item:Item) {
    return !item.trashed && item.id!==draft.current &&
      !tree.hidden.has(item.kind==='document'?item.folder:item.id) && !sync.replica?.conflicts.get(item.id)?.installed
  }
  function canDrop(item:Item,id:string) {
    if(!id) return item.kind==='directory' && !!item.parent
    return tree.byId.has(id) && !tree.hidden.has(id) && !sync.replica?.conflicts.get(id)?.installed &&
      (item.kind==='document' ? item.folder!==id : item.parent!==id && !tree.within(id,item.id))
  }
  const drag=useLibraryDrag({
    lookup,mobile,collapsed,expand:id=>setCollapsed(prev=>{const next=new Set(prev);next.delete(id);return next}),
    canDrag:canMove,canDrop,
    move:(item,id)=>apply('move',item,id),
  })
  const latest = useRef(current)
  latest.current = current
  // The editor survives React renders. Its input callback must always use
  // the current ancestry, including protection just received from a peer.
  const currentAccess=useRef(access)
  currentAccess.current=access
  function dismissPrivateViews() {
    setAttachment(undefined);setFile(undefined);setCapture(undefined);setMenu(false);setSharingId(undefined)
    setContext(undefined);setPrompt(undefined);setRequest(undefined);setSharedMove(undefined)
    setSearch('');setSearchScope('notes');setFormat(false)
    drag.cancel()
  }
  function closeLocks(item?:Item,selectFolder=false) {
    locks.close(item ? id=>access.contains(item,id) : undefined)
    if(item?.kind==='directory' && (selectFolder || activeFolder && tree.within(activeFolder,item.id))) {
      setFolderId(item.id)
      setSelected(undefined)
    }
    dismissPrivateViews()
    refreshLocks(x=>x+1)
  }
  useEffect(()=>{
    let timer:number
    const hide=()=>{if(locks.active || request) flushSync(closeLocks)}
    const hidden=()=>{if(document.hidden) hide()}
    const reset=()=>{
      clearTimeout(timer)
      if(locks.active) timer=window.setTimeout(hide,5*60*1000)
    }
    reset()
    document.addEventListener('visibilitychange',hidden)
    window.addEventListener('pagehide',hide)
    window.addEventListener('pointerdown',reset)
    window.addEventListener('keydown',reset)
    window.addEventListener('wheel',reset)
    return ()=>{
      clearTimeout(timer)
      document.removeEventListener('visibilitychange',hidden)
      window.removeEventListener('pagehide',hide)
      window.removeEventListener('pointerdown',reset)
      window.removeEventListener('keydown',reset)
      window.removeEventListener('wheel',reset)
    }
  },[epoch,request])
  function reloadRecords() {
    const records=[...writer.saved.values()]
    setFolders(records.filter(e=>e.kind==='directory').sort((a,b)=>a.modified-b.modified))
    setNotes(records.filter(e=>e.kind==='document'))
  }
  function currentLock(item:Item) {
    const raw=writer.saved.get(item.id)
    if(!raw || raw.kind==='deleted' || writer.dirty || sync.insertingFiles) throw Error('not-clean')
    const current=locks.read(raw)
    if(!current.protection || current.protection.body!==item.protection?.body ||
      current.trashed!==item.trashed || current.protection.salt!==item.protection.salt) throw Error('lock-changed')
    return current
  }
  async function manageLock() {
    if(!request || document.hidden) return
    const {mode,salt}=request
    const item=currentLock(request.item)
    if(item.kind!=='document' || item.protection?.root!==item.id || tree.hidden.has(item.folder) ||
       (mode!=='delete' && mode!=='restore' && mode!=='purge') || (mode==='purge' && !canPurge(item))) throw Error('lock-changed')
    if(mode==='purge') {
      await sync.protect([{id:item.id,kind:'deleted',version:2,revision:item.revision,modified:Date.now()}])
      void forgetDevice(salt).catch(()=>{})
    } else await sync.protect([access.updateLock(item,{trashed:mode==='delete'})])
    removeSelection(item.id)
    reloadRecords()
    setRequest(undefined)
  }
  async function receiveLock() {
    const grant=sync.deviceLocks
    if(!grant || !request || document.hidden || !systemUnlockEnabled()) throw Error('no-grant')
    const item=currentLock(request.item)
    if(!item.protection?.devices || item.protection.root!==item.id) throw Error('no-grant')
    return grant.open(item.id,request.salt,item.protection.devices)
  }
  function isShared(item:Item) {
    return sharing?.outgoing.some(g=>access.contains(item,g.root) ||
      g.scope?.records.some(id=>access.contains(item,id)) ||
      g.kind==='folder' && tree.within(item.kind==='document'?item.folder:item.id,g.root))
  }
  async function submitLock(bytes:Uint8Array<ArrayBuffer>,method:'system'|'password') {
    if(!request || request.mode==='code') return
    const {mode,item,salt}=request
    const generation=locks.generation
    const valid=()=>generation===locks.generation && !document.hidden
    const key=await layer(item.protection?.root??item.id,salt,bytes,item.protection?.devices)
    let keep=false
    try {
      if(!valid()) return
      if(mode==='delete' || mode==='restore' || mode==='purge') {
        try {locks.verify(item,key)} catch {throw Error('wrong-password')}
        await manageLock()
        return
      }
      if(mode==='open' || mode==='compare') {
        let opened:Item
        try {opened=locks.verify(item,key)} catch {throw Error('wrong-password')}
        if(request.move) {
          currentLock(item)
          await moveProtected(request.move,item.id,key)
          setRequest(undefined)
          return
        }
        if(mode==='compare') {
          locks.compare(key)
          keep=true
          setRequest(undefined)
          refreshLocks(x=>x+1)
          return
        }
        if(item.kind==='directory' && sync.replica) {
          const pending=[...sync.replica.pending.values()]
          const changes=await access.pendingChildren(store,pending,item,key)
          if(!valid()) return
          if(changes.length) {
            await sync.protect(changes)
            reloadRecords()
          }
        }
        // Backfill older titles only after verification. Combine this with
        // device enrollment so one unlock needs at most one metadata update.
        const title=item.protection?.title ? undefined : lockTitle(opened)
        const grant=method==='system' && !key.devices ? sync.deviceLocks : undefined
        if((title || grant) && key.root===item.id && valid() && !sync.replica?.conflicts.size) {
          try {
            const devices=await grant?.seal(item.id,salt,bytes)
            if(valid() && (!grant || grant===sync.deviceLocks)) {
              const change={...(title && {title}),...(devices && {devices})}
              await sync.protect([access.updateLock(currentLock(item),change)])
              if(devices) key.devices=devices
              reloadRecords()
            }
          } catch {
            if(valid() && grant) setFileError(t('Die Systemfreigabe konnte nicht geändert werden.'))
          }
        }
        if(!valid()) return
        locks.unlock(key)
        keep=true
        refreshLocks(x=>x+1)
        if(item.kind==='directory') {
          setFolderId(item.id);setSelected(undefined)
          if(web && !item.trashed) {
            setTrash(false)
            setSearch('')
            setSearchScope('notes')
            navigate('list')
          } else if(!trash) navigate('list')
        } else {setSelected(item.id);navigate('editor')}
      } else {
        if(mode==='set' && isShared(item)) throw Error('shared')
        const raw=[...writer.saved.values()]
        if(writer.dirty || sync.insertingFiles) throw Error('not-clean')
        // The local switch controls prompts on this installation only.
        // Other paired owners can use their own authenticator.
        if(mode==='set' && sync.deviceLocks) {
          key.devices=await sync.deviceLocks.seal(item.id,salt,bytes)
        }
        let changes
        try {changes=await access.change(store,raw,item,key,mode==='remove')}
        catch(e) {if(mode==='remove') throw Error('wrong-password');throw e}
        if(!valid()) return
        if(raw.length!==writer.saved.size || raw.some(e=>writer.saved.get(e.id)!==e)) throw Error('not-clean')
        await sync.protect(changes)
        reloadRecords()
        closeLocks(item,mode==='set')
        if(mode==='remove') void forgetDevice(salt).catch(()=>{})
      }
      setRequest(undefined)
    } finally {if(!keep) key.vault.free()}
  }
  useEffect(() => { store.entries=[];void sync.start() },[sync,store])
  useEffect(() => {
    if (!current || (mobile && pane!=='editor')) return
    const read=()=>sync.noteRead()
    window.addEventListener('pointerdown',read)
    window.addEventListener('keydown',read)
    window.addEventListener('wheel',read,{passive:true})
    window.addEventListener('focus',read)
    window.addEventListener('online',read)
    if (document.hasFocus()) read()
    return () => {
      window.removeEventListener('pointerdown',read)
      window.removeEventListener('keydown',read)
      window.removeEventListener('wheel',read)
      window.removeEventListener('focus',read)
      window.removeEventListener('online',read)
    }
  },[sync,current?.id,mobile,pane,sync.connection?.account])

  writer.canReceive = incoming => !request && !emptying && !moving && (
    !!(incoming && incoming.kind!=='deleted' && incoming.protection && locks.read(incoming).protection) ||
    !editor.current?.view.composing && !context && !prompt && !sharedMove && !drag.active.current && !draft.current && !file && !capture && !sync.insertingFiles)
  writer.onReceive = entry => {
    const old=entry.kind==='directory'?rawFolders.find(f=>f.id===entry.id):rawNotes.find(n=>n.id===entry.id)
    const changed=old?.protection?.salt!==(entry.kind==='deleted'?undefined:entry.protection?.salt) ||
      old && entry.kind!=='deleted' && locks.read(old).protection?.salt!==locks.read(entry).protection?.salt
    const incoming=entry.kind==='document'?locks.read(entry) as Note:undefined
    if (incoming && !incoming.protection && latest.current?.id === entry.id && editor.current && scroll.current) {
      latest.current = incoming
      receiveBlocks(editor.current,incoming.blocks,scroll.current)
    }
    flushSync(() => {
      if(changed && old) closeLocks(old)
      if (entry.kind === 'directory') {
        setFolders(old => [...old.filter(e => e.id !== entry.id),entry].sort((a,b) => a.modified-b.modified))
      } else if (entry.kind === 'document') {
        setNotes(old => [...old.filter(e => e.id !== entry.id),entry])
        if (!selected && !mobile && !trash && !query && (allNotes || entry.folder === folder.id) && !inTrash(entry)) setSelected(entry.id)
      } else {
        setNotes(old => old.filter(e => e.id !== entry.id))
        setFolders(old => old.filter(e => e.id !== entry.id))
        if (entry.id === activeFolder) {
          const fallback = tree.live.find(({folder:f}) => !tree.within(f.id,entry.id))?.folder
          if (fallback) {
            setFolderId(fallback.id)
            setSelected(notes.filter(n => n.folder === fallback.id && !n.trashed).sort(pinnedFirst(sort))[0]?.id)
          }
        }
      }
      if (selected === entry.id && (entry.kind !== 'document' || inTrash(entry) !== trash)) {
        setSelected(undefined)
        if (mobile && pane === 'editor') navigate('list')
      }
    })
  }
  const closeFormat = useCallback((focus:boolean) => {
    setFormat(false)
    if (focus && editor.current) {
      // Restore the selection before WebKit can insert text after a replaced paragraph.
      editor.current.view.focus()
      editor.current.commands.scrollIntoView()
    }
  }, [])
  useEffect(() => {setFormat(false); setContext(undefined)},[pane,selected,mobile])
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    if ((!mobile && !iosApp) || !viewport) return
    const style = document.documentElement.style
    const reset = () => {
      style.removeProperty('--visible-height')
      style.removeProperty('--visible-top')
    }
    // Some mobile browsers pan and shrink only the visual viewport.
    // When Android has already resized the WebView, use its full height.
    const fit = () => {
      if (viewport.scale !== 1 || viewport.height >= window.innerHeight) return reset()
      style.setProperty('--visible-height', viewport.height + 'px')
      style.setProperty('--visible-top', viewport.offsetTop + 'px')
    }
    fit()
    viewport.addEventListener('resize', fit)
    viewport.addEventListener('scroll', fit)
    window.addEventListener('resize', fit)
    return () => {
      viewport.removeEventListener('resize', fit)
      viewport.removeEventListener('scroll', fit)
      window.removeEventListener('resize', fit)
      reset()
    }
  }, [mobile])

  useEffect(() => {
    writer.onChange = () => setProblem(writer.error)
    const guard = (e: BeforeUnloadEvent) => {
      if (writer.dirty || sync.insertingFiles) { e.preventDefault(); e.returnValue = true }
    }
    const resize = () => setMobile(narrow.matches)
    if (narrow.matches) history.replaceState({pane:'folders'},'')
    const back = (event: PopStateEvent) => {
      setMenu(false)
      setFile(undefined)
      setCapture(undefined)
      setPane(event.state?.pane === 'editor' ? 'editor' : event.state?.pane === 'list' ? 'list' : 'folders')
    }
    const retry = () => { if (document.visibilityState === 'hidden') void writer.flush() }
    window.addEventListener('beforeunload', guard)
    window.addEventListener('popstate', back)
    document.addEventListener('visibilitychange', retry)
    narrow.addEventListener('change', resize)
    return () => {
      window.removeEventListener('beforeunload', guard)
      window.removeEventListener('popstate', back)
      document.removeEventListener('visibilitychange', retry)
      narrow.removeEventListener('change', resize)
    }
  }, [writer])
  // Only changing notes mounts a new editor. Saving, typing and filtering must
  // never replace the DOM holding an active selection or IME composition.
  useLayoutEffect(() => {
    const page = scroll.current!
    if (!current) { setToolbar(undefined); return watchFileDrops(page,null,actions) }
    page.scrollTop = 0
    const instance = createEditor(host.current!, {...current, trashed:trash}, blocks => {
      if (trash || latest.current?.id !== current.id) return
      if (draft.current === current.id) draft.current = undefined
      const updated: Note = { ...latest.current, blocks, modified: Date.now() }
      if(updated.version===2 && attachments({...updated,version:3}).length) updated.version=3
      latest.current = updated
      const durable=currentAccess.current.encode(updated) as Note
      sync.edit(durable)
      setNotes(old => old.map(note => note.id === updated.id ? durable : note))
    },actions)
    editor.current = instance
    const stopDrops = watchFileDrops(page,instance,actions)
    // A keyboard resize doesn't produce an editor transaction. Reveal the
    // caret by scrolling only the paper, without disturbing IME composition.
    let height = page.clientHeight
    const observer = new ResizeObserver(() => {
      const smaller = page.clientHeight < height
      height = page.clientHeight
      if (!smaller || !instance.view.hasFocus()) return
      const caret = instance.view.coordsAtPos(instance.state.selection.head)
      const area = page.getBoundingClientRect()
      if (caret.bottom > area.bottom - 12) page.scrollTop += caret.bottom - area.bottom + 12
      else if (caret.top < area.top + 12) page.scrollTop += caret.top - area.top - 12
    })
    observer.observe(page)
    const refresh = () => setToolbar(tools(instance))
    instance.on('transaction', refresh)
    refresh()
    return () => { stopDrops(); observer.disconnect(); editor.current = null; instance.destroy() }
  }, [current?.id, writer, trash])

  useLayoutEffect(() => {
    if (focusNew.current && editor.current && (!mobile || pane === 'editor')) {
      focusNew.current = false
      editor.current.view.focus()
    }
    const empty = draft.current
    if (empty && (current?.id !== empty || (mobile && pane !== 'editor'))) {
      draft.current = undefined
      setNotes(old => old.filter(n => n.id !== empty))
      if (selected === empty) setSelected(undefined)
    }
  }, [pane, mobile, current?.id, selected])

  useLayoutEffect(() => {
    const view = editor.current?.view
    if (view) view.dispatch(view.state.tr.setMeta('search', query))
  }, [current?.id, query])

  useLayoutEffect(() => {
    if (mobile && pane === 'list') list.current!.scrollTop = listOffset.current
  }, [pane, mobile])

  function navigate(next: Pane) {
    if (mobile && next !== pane) {
      if (pane === 'list') listOffset.current = list.current!.scrollTop
      if (history.state?.parent === next) {
        history.back()
      } else if (next === 'folders') {
        history.replaceState({ pane: next }, '')
      } else {
        history.pushState({ pane: next, parent: pane }, '')
      }
    }
    setPane(next)
  }

  // Keep the row that requests verification reachable when the folder
  // tree shares a column with the list, including after automatic locking.
  useLayoutEffect(()=>{
    if(request || !(mobile || web && !sidebar)) return
    if(activeFolder && folder.protection && pane!=='folders') navigate('folders')
    else if(mobile && pane==='editor' && closed) navigate('list')
  },[mobile,web,sidebar,pane,closed,folder.protection,request,activeFolder])

  function showItem(context:Context) {
    if(context.item.protection && tree.hidden.has(context.item.kind==='document'?context.item.folder:context.item.id)) run('unlock',context.item)
    else setContext(context)
  }
  function lockSymbol(item:Item) {
    return item.protection || locks.salt(item.id)
      ? <LockSymbol open={!item.protection} pending={request?.mode==='open' && request.item.id===item.id}/>
      : null
  }

  function chooseFolder(next?: Folder | 'all', destination: 'folders' | 'list' = 'list', filtered = false) {
    const id = next === 'all' ? next : next?.id
    // Returning from the web folder picker must preserve the open note and caret.
    if (browsingFolders && !term && (trash ? !next : id === folderId)) {
      navigate('list')
      return
    }
    setTrash(!next)
    if (id) setFolderId(id)
    if (id && filtered) {
      setSearchScope('subtree')
      setSelected(collect(folderQuery,id,false)[0]?.id)
    } else {
      setSearch('')
      setSearchScope('notes')
      // When restoring a folder, the previous tree still lists it in hidden.
      const candidates = id === 'all' ? notes.filter(n => !inTrash(n))
        : id ? notes.filter(n => n.folder === id && !n.trashed) : notes.filter(inTrash)
      setSelected(candidates.sort(pinnedFirst(sort))[0]?.id)
    }
    listOffset.current = list.current!.scrollTop = 0
    navigate(destination)
  }

  function write(source: Item) {
    const item=access.encode(source)
    writer.write(item)
    const replace = <T extends Item,>(items:T[], next:T) => items.some(i => i.id === next.id)
      ? items.map(i => i.id === next.id ? next : i) : [...items,next]
    if (item.kind === 'directory') setFolders(old => replace(old,item))
    else {
      if (item.id === draft.current) draft.current = undefined
      if (item.id === selected) latest.current = source as Note
      setNotes(old => replace(old,item))
    }
  }

  function removeSelection(id: string) {
    if (selected !== id) return
    setSelected(visible.find(n => n.id !== id)?.id)
    if (mobile && pane === 'editor') navigate('list')
  }

  function sharedFolder(id:string) {
    return sharing?.outgoing.some(g=>g.kind==='folder' && tree.within(id,g.root))
  }

  async function moveProtected(item:Item,destination:string,verified?:Layer) {
    const generation=locks.generation
    const valid=()=>generation===locks.generation && currentAccess.current===access && !document.hidden && !sync.insertingFiles
    setMoving(true)
    try {
      if(!valid() || writer.dirty || lookup(item.id)!==item || !canMove(item) || !canDrop(item,destination))
        throw Error('not-clean')
      const changes=await access.move(store,writer.saved,item,destination,verified)
      if(sharedFolder(destination) && changes.some(e=>e.protection) ||
          access.protectedIds.has(destination) && isShared(item)) throw Error('shared')
      await sync.protect(changes,valid)
      reloadRecords()
      if(!valid()) return
      if(verified) closeLocks(item)
      if(item.kind==='document') {
        if(verified || (scoped ? !tree.within(destination,folder.id) : !query && !allNotes && destination!==folder.id))
          removeSelection(item.id)
      } else if(verified) {
        if(activeFolder && tree.within(activeFolder,item.id)) setFolderId(destination)
      } else if(destination) setCollapsed(prev=>{const set=new Set(prev);set.delete(destination);return set})
    } catch(error) {
      if(sync.replica?.conflicts.size) setShowSync(true)
      else setFileError(String(error).includes('shared')?t('Beenden Sie zuerst alle Freigaben für diesen Inhalt.'):
        /profile-in-use|not-clean/.test(String(error))?explanation(error):t('Verschieben fehlgeschlagen.'))
    } finally {setMoving(false)}
  }

  function apply(task:Task, item?:Item, value = '', confirmed=false) {
    setPrompt(undefined)
    setContext(undefined)
    if(item?.kind==='document' && item.protection && (task==='delete' || task==='restore' || task==='purge')) {
      if(sync.replica?.conflicts.has(item.id)) {setShowSync(true);return}
      setRequest({item,mode:task,salt:item.protection.salt})
      return
    }
    if(item?.protection && task!=='move' || item && sync.replica?.conflicts.get(item.id)?.installed) return
    if (task === 'create') {
      const next = newFolder(value, item?.id)
      write(next)
      if (item) setCollapsed(prev => {const set = new Set(prev); set.delete(item.id); return set})
      chooseFolder(next)
      return
    }
    if (!item) return
    if(task==='move' && (!canMove(item) || !canDrop(item,value))) return
    if(task==='restore' && access.inside(item) && tree.hidden.has(item.kind==='document'?item.folder:item.parent??'')) {
      setFileError(t('Stellen Sie zuerst den geschützten Ordner wieder her.'));return
    }
    // The local tree reflects a just-completed move before the next cloud
    // poll. A previous shared snapshot can still include the moved item.
    const source=item.kind==='document' ? item.folder : item.id
    if(task==='move' && sharedFolder(value) && access.blocked.has(item.id) && !access.inside(item)) {
      setFileError(t('Beenden Sie zuerst alle Freigaben für diesen Inhalt.'));return
    }
    if(!confirmed && task==='move' && value && sharing?.outgoing.some(g=>g.kind==='folder' &&
        tree.within(value,g.root) && !tree.within(source,g.root))) {
      setSharedMove({id:item.id,folder:value})
      return
    }
    if(task==='move' && (item.protection || access.inside(item) || access.protectedIds.has(value))) {
      const target=tree.byId.get(value)
      if(target?.protection) setRequest({item:target,mode:'open',salt:target.protection.salt,move:item})
      else void moveProtected(item,value)
      return
    }
    const modified = Date.now()
    if (task === 'purge') {
      if (!item.trashed || !canPurge(item)) return
      writer.write({id:item.id,kind:'deleted',version:2,revision:item.revision,modified})
      if (item.kind === 'document') {
        setNotes(old => old.filter(n => n.id !== item.id))
        removeSelection(item.id)
      } else setFolders(old => old.filter(f => f.id !== item.id))
      return
    }
    if (item.kind === 'directory') {
      if (task === 'move' && value && tree.within(value,item.id)) return
      const next = {...item, modified}
      if (task === 'rename') next.name = value
      if (task === 'move') next.parent = value || null
      if (task === 'delete') {
        next.trashed = true
        if (tree.within(folder.id, item.id)) {
          const remaining = tree.live.find(({folder:f}) => !tree.within(f.id,item.id))?.folder
          const fallback = remaining ?? newFolder(t('Notizen'))
          if (!remaining) write(fallback)
          if (!allNotes) chooseFolder(fallback, 'folders')
        }
        if (allNotes && chosen && tree.within(chosen.folder,item.id)) {
          setSelected(visible.find(n => !tree.within(n.folder,item.id))?.id)
        }
      }
      if (task === 'restore') {
        next.trashed = false
        if (next.parent && tree.hidden.has(next.parent)) next.parent = null
        chooseFolder(next)
      }
      if (next.parent) setCollapsed(prev => {const set = new Set(prev); set.delete(next.parent!); return set})
      write(next)
      return
    }
    const note = latest.current?.id === item.id ? latest.current : item
    const next = {...note, modified}
    if (task === 'rename') {
      const first = note.blocks[0]
      if (selected === note.id && editor.current) {
        const {state,view} = editor.current
        const title = state.doc.firstChild!
        if (title.type.name === 'paragraph' && first.kind==='paragraph' && !first.runs.some(r=>r.file)) {
          view.dispatch(state.tr.insertText(value,1,1+title.content.size))
        } else {
          view.dispatch(state.tr.insert(0,state.schema.nodes.paragraph.create({style:'title'},state.schema.text(value))))
        }
        return
      }
      next.blocks = first.kind === 'paragraph' && !first.runs.some(r=>r.file)
        ? [{...first,runs:[{...(first.runs[0] ?? {marks:[]}),text:value}]},...note.blocks.slice(1)]
        : [paragraph(value,'title'),...note.blocks]
    }
    if (task === 'copy') {
      const copy = duplicate(note)
      if (!mobile) focusNew.current = true
      write(copy); setSelected(copy.id)
      navigate('editor')
      return
    }
    if (task === 'pin') next.pinned = !next.pinned
    if (task === 'move') {
      next.folder = value
      if (scoped ? !tree.within(value,folder.id) : !query && !allNotes && value !== folder.id) removeSelection(note.id)
    }
    if (task === 'delete') {next.trashed = true;removeSelection(note.id)}
    if (task === 'restore') {
      next.trashed = false
      if (tree.hidden.has(next.folder)) next.folder = folder.id
      chooseFolder(tree.byId.get(next.folder))
      setSelected(note.id)
    }
    write(next)
  }

  function run(task: Task, item?:Item) {
    setMenu(false)
    setContext(undefined)
    if(task==='delete' && item && item.id===draft.current) {
      removeSelection(item.id)
      return
    }
    if(task==='close') { closeLocks(item,true);return }
    if(item && task==='unlock' && item.protection) {
      setRequest({item,mode:'open',salt:item.protection.salt});return
    }
    if(item?.kind==='document' && item.protection && (task==='delete' || task==='restore' || task==='purge')) {
      if(task==='purge') setPrompt({item,task})
      else apply(task,item)
      return
    }
    if(item?.protection && task!=='move') return
    if(item && sync.replica?.conflicts.get(item.id)?.installed) {setShowSync(true);return}
    if(item && task==='code') {
      const salt=locks.salt(item.id)
      if(systemUnlock && salt && hasDeviceCode(salt)) setRequest({item,mode:'code',salt})
      return
    }
    if(item && (task==='lock' || task==='unprotect')) {
      if(item.id===draft.current) {setFileError(t('Schreiben Sie zuerst in die neue Notiz.'));return}
      const salt=locks.salt(item.id)
      if(task==='unprotect' && !salt || task==='lock' && salt) return
      setRequest({item,mode:salt?'remove':'set',salt:salt??uuid()});return
    }
    if(item && task==='copy' && locks.salt(item.id)) {
      setFileError(t('Entfernen Sie vor dem Duplizieren die Notizsperre.'));return
    }
    if(task==='share' && item) {if(!access.blocked.has(item.id)) setSharingId(item.id);return}
    if((task==='markdown' || task==='pdf') && item?.kind==='document') {
      const note=latest.current?.id===item.id ? latest.current : item
      const source=editor.current
      const generation=locks.generation
      void (task==='markdown'?markdown:pdf)(store,note)
        .then(data=>{if(locks.generation===generation) return saveFile(data,titleOf(note).slice(0,170)+(task==='pdf'?'.pdf':'.md'))})
        .catch(()=>setFileError(t('Export fehlgeschlagen. Bitte die lokalen Originale und den Speicherplatz prüfen.')))
        .finally(()=>{
          if(windowsApp && source && source===editor.current && !source.isDestroyed &&
             note.id===latest.current?.id && document.activeElement===document.body) source.view.focus()
        })
      return
    }
    if (!mobile && task === 'create' && item) {
      setCollapsed(prev => {const set = new Set(prev); set.delete(item.id); return set})
    }
    if (task === 'create' || task === 'rename' || task === 'move' || task === 'purge' ||
        (task === 'delete' && item?.kind === 'directory')) setPrompt({item,task})
    else apply(task,item)
  }
  function canPurge(item: Item) {
    return item.trashed && (item.kind === 'document' ||
      (!tree.children.has(item.id) && !notes.some(n => n.folder === item.id)))
  }

  function confirmEmptyTrash() {
    setMenu(false)
    if(writer.dirty || sync.insertingFiles) {setFileError(t('Speichervorgang läuft. Bitte erneut versuchen.'));return}
    if(sync.replica?.conflicts.size) {setShowSync(true);return}
    const plan=trashContents(writer.saved.values())
    if(!plan.entries.length) {setFileError(t('Gesperrte Einträge bitte einzeln löschen.'));return}
    setEmptying(plan)
  }

  async function emptyTrash() {
    if(!emptying) return
    try {
      await sync.emptyTrash(emptying)
      setSelected(undefined)
      reloadRecords()
    } catch (error) {
      setFileError(/profile-in-use|not-clean/.test(String(error)) ? explanation(error) :
        t('Papierkorb konnte nicht geleert werden. Bitte erneut versuchen.'))
    } finally {setEmptying(undefined)}
  }

  function compose() {
    if(folder.protection) {run('unlock',folder);return}
    setMenu(false)
    setSearch('')
    setSearchScope('notes')
    setTrash(false)
    if (!trash && current?.folder === folder.id && isEmpty(current) && !locks.salt(current.id)) {
      if (mobile && pane !== 'editor') focusNew.current = true
      else editor.current?.view.focus()
    } else {
      const next = newNote(folder.id)
      focusNew.current = true
      draft.current = next.id
      setNotes(old => [next,...old])
      setSelected(next.id)
    }
    listOffset.current = list.current!.scrollTop = 0
    navigate('editor')
  }

  function filter(value: string, fromFolders = false) {
    const term = value.trim().toLocaleLowerCase()
    const scope = !value ? 'notes' : scoped && term ? 'subtree' : fromFolders ? 'folders' : 'notes'
    setSearch(value)
    setSearchScope(scope)
    if (scope === 'folders' && !query) return
    const results = collect(scope === 'folders' ? '' : term,scope === 'subtree' ? folder.id : undefined)
    setSelected(results.find(n => n.id === selected)?.id ?? results[0]?.id)
    list.current!.scrollTop = 0
  }

  function focusFolderSearch() {
    setFolderSearch(true)
    requestAnimationFrame(() => folderField.current?.focus())
  }

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (showSync || prompt || file || document.querySelector('dialog[open]') || e.defaultPrevented || e.isComposing) return
      if (e.key === 'Escape') {
        if (context) setContext(undefined)
        else if (menu) setMenu(false)
        else if (search) filter('')
        else if (browsingFolders && folderSearch) setFolderSearch(false)
        else if (browsingFolders) navigate('list')
        return
      }
      const target = e.target as HTMLElement
      const row = target.closest?.('[data-item]')?.getAttribute('data-item')
      const item = row ? notes.find(n => n.id === row) ?? tree.byId.get(row) : current
      if (e.key === 'F2' && item && !trash && !target.matches('input')) {
        e.preventDefault();run('rename',item);return
      }
      if (row && item && !trash && e.key === 'Delete') {
        e.preventDefault();run('delete',item);return
      }
      if (!(e.metaKey || e.ctrlKey)) return
      const key = e.key.toLowerCase()
      if (key === 'n') { e.preventDefault(); if(e.shiftKey) run('create');else compose() }
      if (key === 'd' && item?.kind === 'document' && !trash) {e.preventDefault();run('copy',item)}
      if (key === 'f') {
        e.preventDefault()
        if (browsingFolders || mobile && pane === 'folders') { focusFolderSearch(); return }
        navigate('list')
        requestAnimationFrame(() => searchField.current?.focus())
      }
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })

  const newAction = <Action label={t('Neue Notiz')} onClick={compose}><SquarePen /></Action>
  const folderAction = <Action label={t('Neuer Ordner')} onClick={() => run('create')}><FolderPlus /></Action>
  const syncAction = <button className="syncButton" aria-label={t('Abgleich')} title={sync.status} onClick={() => setShowSync(true)}>
    <Cloud/>{sync.status}
  </button>
  const shareAction=sharingEnabled && current && !trash && !access.blocked.has(current.id) &&
    <Action label={shareLabel(current,sharing)} onClick={()=>run('share',current)}><Share className="shareIcon"/></Action>
  const historyTools = <>
    <Action label={t('Rückgängig')} disabled={!toolbar?.undo || trash} onClick={() => editor.current?.chain().focus().undo().run()}><Undo2 /></Action>
    <Action label={t('Wiederholen')} disabled={!toolbar?.redo || trash} onClick={() => editor.current?.chain().focus().redo().run()}><Redo2 /></Action>
  </>
  const formatTools = <>
    <Action label={t('Formatierung')} disabled={!current || trash} pressed={format}
      onClick={() => format ? closeFormat(true) : setFormat(true)}><b className="aa">Aa</b></Action>
    <Action label={t('Checkliste')} disabled={!current || trash} pressed={toolbar?.kind === 'task'}
      onClick={() => {const ed = editor.current!;toggleList(ed,'task');ed.view.focus()}}>
      {web ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="5" cy="6" r="3.5" fill="currentColor"/>
        <path d="m3.3 6 1.3 1.5 2.2-3.2" stroke="var(--canvas)" strokeWidth="1.2"/>
        <circle cx="5" cy="17" r="3.5"/><path d="M12 6h10M12 17h10"/>
      </svg> : <ListChecks/>}
    </Action>
  </>
  const attachAction = <Attach editor={()=>editor.current} actions={actions} disabled={!current || trash} capture={mode=>{
      const ed=editor.current
      if(!ed || !ed.isEditable) return
      setCapture({mode,editor:ed,pos:ed.state.selection.from})
      ed.view.dom.blur()
      if(history.state?.pane==='editor') history.pushState({...history.state,capture:true},'')
    }}/>
  const tableAction = <Action label={t('Tabelle einfügen')} disabled={!current || trash || toolbar?.table}
    onClick={() => insertTable(editor.current!)}>{web ? <Table/> : <Table2/>}</Action>
  const toolsBar = <>
    {formatTools}
    <Action label={t('Strichliste')} disabled={!current || trash} pressed={toolbar?.kind === 'dash'}
      onClick={() => {const ed = editor.current!;toggleList(ed,'dash');ed.view.focus()}}><ListMinus /></Action>
    {attachAction}{tableAction}
  </>
  const formatPanel = format && editor.current && !trash &&
    <FormatPanel editor={editor.current} mobile={mobile} close={closeFormat}/>
  const moreAction = current && <Action label={t('Notizoptionen')} onClick={() => {
    const anchor = host.current!.closest('.editor')!.querySelector('[aria-label="'+t('Notizoptionen')+'"]')!.getBoundingClientRect()
    setContext({item:current,x:anchor.left,y:anchor.bottom,editor:true})
  }}><CircleEllipsis/></Action>
  const searchBox = <label className="search"><Search />
    <input ref={searchField} placeholder={web && !trash && !scoped ? t('Alle Notizen durchsuchen') : t('Suchen')} type="search" aria-label={t('Notizen durchsuchen')}
      value={searchScope === 'folders' ? '' : search} onChange={e => filter(e.target.value)} />
    {searchScope !== 'folders' && search && <button aria-label={t('Suche löschen')} onClick={() => filter('')}><X /></button>}
  </label>

  const FolderSymbol = web ? FolderClosed : FolderIcon
  const showFolderSearch = !web || sidebar || folderSearch || !!folderQuery
  const rootTarget=drag.preview==='root' || undefined
  const hideFolders=mobile && pane!=='folders' && drag.preview!=='folders'
  return <main className={'workspace' + (web ? ' web' : '') + (sidebar ? '' : ' collapsed')} data-pane={pane} data-previews={previewSize}
    inert={moving} {...drag.handlers}>
    <section className="folders" aria-label={t('Ordner')} inert={hideFolders} aria-hidden={hideFolders}>
      {!web && <header>
        {!mobile && <Action label={t('Seitenleiste ausblenden')} onClick={() => setSidebar(false)}><PanelLeft /></Action>}
        {mobile && !sync.connection && !store.localOnly && sync.pristine &&
          <button disabled={sync.enrolling} onClick={()=>setShowSync(true)}>{t('Gerät verbinden')}</button>}
        <span className="spacer" />
        {folderAction}
      </header>}
      {mobile && <h1>{t('Ordner')}</h1>}
      {showFolderSearch && <label className="search"><Search />
        <input ref={folderField} placeholder={t('Suchen')} type="search" aria-label={t('Ordner durchsuchen')}
          value={searchScope === 'notes' ? '' : search} onChange={e => filter(e.target.value,true)} />
        {searchScope !== 'notes' && search && <button aria-label={t('Ordnersuche löschen')} onClick={() => filter('')}><X /></button>}
      </label>}
      <div className="folderRows" ref={folderRows}>
        {web ? !folderQuery && <button className="allNotes" data-drop-root={rootTarget} aria-current={allNotes && !query}
          aria-labelledby="allNotesLabel" aria-describedby={rootTarget ? undefined : 'allNotesCount'} onClick={() => chooseFolder('all')}>
          <FolderSymbol/><span id="allNotesLabel">{rootTarget ? t('Oberste Ebene') : t('Alle Notizen')}</span>
          {!rootTarget && <small id="allNotesCount">{activeNotes}</small>}
        </button> : <h3 data-drop-root={rootTarget}>{rootTarget ? t('Oberste Ebene') : sync.connection ? 'Dementia Cloud' : t('Auf diesem Gerät')}</h3>}
        {folderQuery && !counts.size && <div className="empty">{t('Keine Treffer')}</div>}
        {tree.live.map(({folder:f,depth}) => {
          if (folderQuery ? depth || !counts.has(f.id) : [...collapsed].some(id => id !== f.id && tree.within(f.id,id))) return null
          const creating = inlineParent?.id === f.id
          const parent = !folderQuery && (creating || tree.children.get(f.id)?.some(c => !c.trashed))
          return <LibraryItem key={f.id} item={f} show={showItem}>
            {parent && <button className="branch" style={{left:depth*(web ? 10 : 14)}} aria-label={collapsed.has(f.id) ? t('Unterordner anzeigen') : t('Unterordner ausblenden')}
              aria-expanded={!collapsed.has(f.id)} onClick={() => {
                const next = new Set(collapsed)
                if (next.has(f.id)) next.delete(f.id); else next.add(f.id)
                setCollapsed(next)
              }}><ChevronRight/></button>}
            <button className="folder" data-item={f.id} draggable={!navigator.maxTouchPoints}
              style={{paddingLeft: web ? 24 + depth*10 : (parent ? 23 : 10) + depth*14}}
              aria-current={!trash && !allNotes && f.id === folder.id && (!term || scoped)} onClick={() => f.protection?run('unlock',f):chooseFolder(f,'list',!!folderQuery)}>
              {lockSymbol(f)??<FolderSymbol/>}
              <span>{f.name}</span><small>{f.protection?'':counts.get(f.id) ?? 0}</small>
              {mobile && <ChevronRight/>}
            </button>
            {creating && <div className="folderDraft" style={{paddingLeft:web ? 34 + depth*10 : 24 + depth*14}}>
              <FolderSymbol/>
              <input aria-label={t('Ordnername')} autoFocus defaultValue={t('Neuer Ordner')} onFocus={e => e.currentTarget.select()}
                onBlur={() => setPrompt(undefined)}
                onKeyDown={e => {
                  if (e.nativeEvent.isComposing) return
                  if (e.key === 'Escape') setPrompt(undefined)
                  const name = e.currentTarget.value.trim()
                  if (e.key === 'Enter' && name) apply('create',f,name)
                }}/>
            </div>}
          </LibraryItem>
        })}
        {sharingEnabled && (sharing || sync.reserved) && !folderQuery && <button className="folder"
          onClick={()=>{setSharingId('inbox');if(sync.reserved) void sync.automatic(true)}}>
          <UsersRound/><span>{t('Mit mir geteilt')}</span><small>{sharing?.incoming.length||''}</small>
        </button>}
        {!folderQuery && <button className="trash" aria-current={trash} onClick={() => chooseFolder()}>
          <Trash2/><span>{t('Papierkorb')}</span><small>{trashCount}</small>
        </button>}
      </div>
      {!web ? syncAction : <footer>
        <button className="newFolder" onClick={() => run('create')}><CirclePlus/>{t('Neuer Ordner')}</button>
        <span className="spacer"/>
        {browsingFolders && syncAction}
        {!sidebar && <Action label={t('Ordner durchsuchen')} pressed={showFolderSearch} onClick={() => {
          if (showFolderSearch) {
            if (folderQuery) filter('')
            setFolderSearch(false)
          } else focusFolderSearch()
        }}><Search/></Action>}
        <Action label={t('Ordnerleiste fixieren')} pressed={sidebar} onClick={() => {
          localStorage.setItem('pinFolders',sidebar ? '0' : '1')
          setSidebar(!sidebar)
          navigate('list')
        }}><PanelLeft/></Action>
      </footer>}
    </section>
    <section className="notes" aria-label={t('Notizenliste')} inert={mobile && pane !== 'list'} aria-hidden={mobile && pane !== 'list'}>
      <header>
        {mobile ? <button className="back" onClick={() => navigate('folders')}><ChevronLeft />{t('Ordner')}</button>
          : <>
            {!sidebar && (web ? <Action label={t('Ordner')} onClick={() => navigate('folders')}><ChevronLeft/></Action>
              : <Action label={t('Seitenleiste einblenden')} onClick={() => setSidebar(true)}><PanelLeft /></Action>)}
            <div className="listTitle"><strong>{web && !sidebar && activeFolder && lockSymbol(folder)}{listTitle}</strong>
              {!(web && activeFolder && folder.protection) && <small>{summary}</small>}</div>
          </>}
        <span className="spacer" />
        {trash && !query && trashCount>0 &&
          <button className="emptyTrash danger" aria-label={t('Papierkorb leeren')} onClick={confirmEmptyTrash}>{t('Leeren')}</button>}
        <Action label={t('Listenoptionen')} onClick={() => setMenu(!menu)}><CircleEllipsis /></Action>
        {menu && <>
          <div className="scrim" onClick={() => setMenu(false)} />
          <div className="menu" role="group" aria-label={t('Listenoptionen')}>
            {locks.active && <button onClick={()=>run('close')}><LockKeyhole/>{t('Jetzt sperren')}</button>}
            {activeFolder && !folder.protection && <button onClick={()=>run(locks.salt(folder.id)?'unprotect':'lock',folder)}>
              <LockKeyhole/>{locks.salt(folder.id)?t('Sperre entfernen …'):t('Ordner sperren')}</button>}
            {sharingEnabled && activeFolder && !access.blocked.has(folder.id) &&
              <button onClick={()=>run('share',folder)}><Share className="shareIcon"/>{shareLabel(folder,sharing)}</button>}
            <button role="checkbox" aria-checked={systemUnlock} onClick={toggleSystemUnlock}>
              {systemUnlock && <Check/>}{unlockLabel}
            </button>
            <hr/>
            <h3>{t('Sortieren nach')}</h3>
            {(['modified', 'title'] as const).map(s =>
              <button key={s} aria-pressed={sort === s} onClick={() => {
                localStorage.setItem('sortNotes',s)
                setSort(s); setMenu(false)
              }}>
                {sort === s && <Check />} {s === 'modified' ? t('Bearbeitungsdatum') : t('Titel')}
              </button>)}
            <hr />
            <DateGrouping options={groupOptions} folderId={activeFolder} close={() => setMenu(false)}/>
            <hr />
            <button onClick={() => {
              localStorage.setItem('sortCompleted', automatic ? 'manual' : 'auto')
              setAutomatic(!automatic); setMenu(false)
            }}>{automatic && <Check />} {t('Erledigtes nach unten')}</button>
            <div className="previewSize" role="group" aria-label={t('Anhänge')}>
              <span>{t('Anhänge')}</span>
              {(['small','large'] as const).map(size=>
                <button key={size} aria-pressed={indicatedSize===size} onClick={()=>{
                  localStorage.setItem('attachmentSize',size)
                  host.current?.querySelectorAll('[data-inline-size]').forEach(el=>el.removeAttribute('data-inline-size'))
                  setPreviewSize(size)
                  setMenu(false)
                }}>{size==='small' ? t('Klein') : t('Groß')}</button>)}
            </div>
            <hr/>
            <button onClick={()=>{
              setMenu(false)
              if(draft.current) setSelected(undefined)
              setImporting(true)
            }}>{t('Notizen importieren …')}</button>
            <button disabled={!sync.canBackup} title={sync.canBackup?undefined:t('Erst verfügbar, wenn der Status „Abgeglichen“ lautet.')}
              onClick={()=>{setMenu(false);setBackup('save')}}>{t('Sicherung erstellen …')}</button>
            <button onClick={()=>{setMenu(false);setBackup('restore')}}>{t('Sicherung wiederherstellen …')}</button>
          </div>
        </>}
      </header>
      {mobile && <><h1>{activeFolder && lockSymbol(folder)}{listTitle}</h1>{searchBox}</>}
      {web && searchBox}
      <div className="rows" ref={list}>
        {visibleFolders.length > 0 && <h2>{t('Ordner')}</h2>}
        {visibleFolders.map(f =>
          <LibraryItem key={f.id} item={f} show={showItem}>
            <button className="folder" onClick={() => run(f.protection?'unlock':'restore',f)} title={t('Ordner wiederherstellen')}>
              <FolderIcon/><span>{f.name}</span><RotateCcw/>
            </button>
          </LibraryItem>)}
        {(!folder.protection || !activeFolder) && !visible.length && !visibleFolders.length &&
          <div className="empty">{query ? t('Keine Treffer') : trash ? t('Papierkorb ist leer') : t('Keine Notizen')}
            {!query && !trash && !sync.connection && !store.localOnly && sync.pristine &&
              <button disabled={sync.enrolling} onClick={()=>setShowSync(true)}>{t('Gerät verbinden')}</button>}
          </div>}
        {visible.map((note, i) => {
          const label = section(note)
          const firstFile=attachments(note)[0]
          return <div key={note.id}>
            {label && (!i || section(visible[i-1]) !== label) && <h2>{label}</h2>}
            <LibraryItem item={note} show={showItem}>
              <button className="row" data-item={note.id} aria-current={note.id === selected}
                draggable={!navigator.maxTouchPoints && !trash} onClick={() => {
                if(note.protection) run('unlock',note)
                else {setSelected(note.id); navigate('editor')}
              }}>
                {firstFile && <Thumbnail key={firstFile.id} file={firstFile} store={store}/>}
                <strong>{lockSymbol(note)}
                  {note.pinned && !trash && <Pin/>}{titleOf(note)}</strong>
                <span><time>{(dateGroup(note.modified) === t('Heute') ? clock : shortDate).format(note.modified)}</time> {note.protection?'':previewOf(note)}</span>
                {(query || trash || allNotes) && <small><FolderSymbol/>{scoped ? tree.path(note.folder).map(f => f.name).join(' › ') : tree.byId.get(note.folder)?.name}</small>}
              </button>
            </LibraryItem>
          </div>
        })}
      </div>
      <footer>
        {web && !browsingFolders && syncAction}
        <small className="buildNumber">Build {import.meta.env.VITE_BUILD_NUMBER}</small>
        {mobile && <span>{summary}</span>}
        {mobile && !trash && newAction}
      </footer>
    </section>
    <section className="editor" aria-label="Editor" inert={mobile && pane !== 'editor'} aria-hidden={mobile && pane !== 'editor'}>
      <header>
        {mobile ? <>
          <button className="back" onClick={() => { editor.current?.commands.blur(); navigate('list') }}>
            <ChevronLeft />{query ? t('Suche') : t('Notizen')}</button>
          <span className="spacer" />
          {current && lockSymbol(current)}{!trash && historyTools}{shareAction}{moreAction}
          {!trash && <button className="done" onClick={() => {setFormat(false);editor.current?.commands.blur()}}>{t('Fertig')}</button>}
        </> : web ? <>
          <div className="editActions">
            {!trash && <>
              <Action label={t('Notiz löschen')} disabled={!current} onClick={() => run('delete',current)}><Trash2/></Action>
              {historyTools}
            </>}
          </div>
          <div className="editActions">{!trash && <>{formatTools}{tableAction}</>}</div>
          <div className="editActions">{!trash && attachAction}{moreAction}{shareAction}{!trash && newAction}</div>
        </> : <>
          {!trash && <>{newAction}<span className="separator"/>{toolsBar}<span className="separator"/>{historyTools}</>}
          {shareAction}{moreAction}<span className="spacer"/>{searchBox}
        </>}
      </header>
      {!mobile && formatPanel}
      {trash && current && <div className="restoreBar">{t('Im Papierkorb')}
        <button onClick={() => run('restore',current)}><RotateCcw/>{t('Wiederherstellen')}</button></div>}
      <div className="page" ref={scroll}>
        {offlineConflict && <div className="lockScreen">
          <button onClick={()=>setShowSync(true)}>{t('Konflikt prüfen')}</button></div>}
        {!mobile && closed && <div className="lockScreen">{lockSymbol(closed)}
          <h2>{closed.kind==='document'?titleOf(closed):closed.name}</h2></div>}
        {current && <time dateTime={new Date(current.modified).toISOString()}>{dateTime.format(current.modified)}</time>}
        <div ref={host} className="paper" inert={trash}/>
        {attachment && !file && !trash && current && (!mobile || pane==='editor') &&
          <AttachmentTools key={attachment.file.id} selected={attachment} store={store} preview={setFile}/>}
      </div>
      {toolbar?.table && editor.current && !attachment && !trash && !format && <TableHandles editor={editor.current} mobile={mobile}/>}
      {mobile && !trash && (formatPanel || <footer>{toolsBar}<span className="spacer" />{newAction}</footer>)}
    </section>
    <AndroidShare current={!!current && !trash && (!mobile || pane==='editor')} attach={(files,newNote)=>{
      if(newNote) flushSync(()=>compose())
      if(editor.current) void insertFiles(editor.current,actions,files)
    }}/>
    {request && <LockDialog key={request.mode+request.salt} request={request} systemUnlock={systemUnlock}
      receive={request.item.protection?.devices && sync.deviceLocks?receiveLock:undefined} manage={manageLock}
      error={setFileError} close={()=>setRequest(undefined)} submit={submitLock}/>}
    {importing && <Suspense fallback={null}><ImportDialog context={{sync,shared:(id,created)=>
      !!sharing && (!created && (!sharing.person || !!sharing.error) || sharing.outgoing.some(g=>g.root===id || g.scope?.records.includes(id)))
    }} close={id=>{
      setImporting(false)
      if(id && tree.byId.has(id)) {
        const path=tree.path(id)
        setCollapsed(old=>{const next=new Set(old);for(const node of path) next.delete(node.id);return next})
        chooseFolder(tree.byId.get(id))
      }
    }}/></Suspense>}
    {backup && <Backup restore={backup==='restore'} sync={sync} close={()=>setBackup(undefined)}/>}
    {capture && <Capture {...capture} close={result=>{
      setCapture(undefined)
      if(history.state?.capture) history.back()
      const {editor:ed,pos}=capture
      if(!result) {
        if(macCamera || windowsApp) requestAnimationFrame(()=>{if(ed===editor.current && !ed.isDestroyed) ed.view.focus()})
        return
      }
      if(ed!==editor.current || ed.isDestroyed || !ed.isEditable) {
        setFileError(t('Einfügestelle nicht mehr vorhanden. Bitte erneut anhängen.'))
      } else if(typeof result==='string') {
        ed.commands.setTextSelection(pos)
        ed.view.pasteText(result)
        ed.view.focus()
      } else void insertFiles(ed,actions,[result],pos)
    }}/>}
    {file && <FileDialog selected={file} store={store} close={()=>{
      setFile(undefined)
      if(history.state?.attachment) history.back()
      if(!mobile && !android) editor.current?.view.focus()
    }}/>}
    {fileError && <Notice role="alert" dismiss={()=>setFileError('')}>{fileError}<button onClick={()=>setFileError('')}>OK</button></Notice>}
    {showSync && <SyncDialog sync={sync} inspect={access.inspect}
      compare={item=>setRequest({item,mode:'compare',salt:item.protection!.salt})}
      encode={entry=>entry.kind==='deleted'?entry:access.encode(entry)} close={() => setShowSync(false)}/>}
    {sharedMove && <SharedMove cancel={()=>setSharedMove(undefined)} move={()=>{
      setSharedMove(undefined)
      if(tree.byId.has(sharedMove.folder)) apply('move',lookup(sharedMove.id),sharedMove.folder,true)
    }}/>}
    {sharingId && (sharingId==='inbox'||lookup(sharingId)) &&
      <SharingDialog key={sharingId} manager={sharing} store={store} item={lookup(sharingId)}
        lookup={lookup} close={()=>setSharingId(undefined)} choose={setSharingId}/>}
    {context && <ContextMenu context={context} close={() => setContext(undefined)} grouping={groupOptions}
      guarded={access.protectedIds.has(context.item.id)} opened={!!locks.salt(context.item.id)}
      deviceCode={systemUnlock && hasDeviceCode(locks.salt(context.item.id))}
      share={sharingEnabled && !access.blocked.has(context.item.id) ? shareLabel(context.item,sharing) : undefined}
      run={task => run(task,context.item)} purge={canPurge(context.item)}
      inTrash={context.item.kind === 'directory' ? tree.hidden.has(context.item.id) : inTrash(context.item)}/>}
    {emptying && <EmptyTrashDialog summary={countLabel(emptying.notes,emptying.folders)}
      protectedItems={emptying.protectedItems} close={()=>setEmptying(undefined)} confirm={emptyTrash}/>}
    {prompt && !inlineParent && <LibraryDialog prompt={prompt} tree={tree} close={() => setPrompt(undefined)}
      apply={value => apply(prompt.task,prompt.item,value)}/>}
    {problem ? <aside role="alert">{problem}
      <button onClick={() => void writer.flush()}>{t('Erneut versuchen')}</button></aside>
      : import.meta.env.PROD && <OfflineNotice />}
  </main>
}
