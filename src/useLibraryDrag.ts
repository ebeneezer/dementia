import {useCallback,useEffect,useRef,useState,type DragEvent} from 'react'
import type {Item} from './Library'

const format='application/x-dementia-move'

export function useLibraryDrag({lookup,canDrag,canDrop,move,collapsed,expand,mobile}:{
  lookup:(id:string)=>Item|undefined
  canDrag:(item:Item)=>boolean
  canDrop:(item:Item,id:string)=>boolean
  move:(item:Item,id:string)=>void
  collapsed:Set<string>
  expand:(id:string)=>void
  mobile:boolean
}) {
  const active=useRef<{item:Item;workspace:HTMLElement}>(undefined)
  const [preview,setPreview]=useState<'root'|'folders'>()
  const target=useRef<HTMLElement|null>(null)
  const timer=useRef<number>(undefined)
  // Moving across rows must not re-render the tree, list and editor on every dragover.
  const clear=useCallback(()=>{
    clearTimeout(timer.current)
    if(target.current) delete target.current.dataset.drop
    target.current=null
  },[])
  const cancel=useCallback(function cancel() {
    if(!active.current) return
    clear()
    delete active.current.workspace.dataset.drag
    active.current=undefined
    window.removeEventListener('blur',cancel)
    setPreview(undefined)
  },[clear])
  useEffect(()=>cancel,[cancel])

  function onDragStart(e:DragEvent<HTMLElement>) {
    const row=e.target as HTMLElement
    if(!row.dataset.item) return
    const item=lookup(row.dataset.item)
    if(!row.draggable || !item || !canDrag(item)) {e.preventDefault();return}
    // Keep IDs and note contents inside this instance, even on a drag outside the window.
    e.dataTransfer.effectAllowed='move'
    e.dataTransfer.setData(format,'move')
    active.current={item,workspace:e.currentTarget}
    e.currentTarget.dataset.drag=item.kind
    if(item.kind==='directory' && item.parent) setPreview('root')
    if(item.kind==='document' && mobile) setPreview('folders')
    window.addEventListener('blur',cancel)
  }

  function drag(e:DragEvent) {
    const item=active.current?.item
    if(!item || !e.dataTransfer.types.includes(format)) return
    // Only intercept a local library move. File and text drops belong to the editor.
    e.stopPropagation()
    e.preventDefault()
    const row=(e.target as Element).closest<HTMLElement>('.folderRows .folder[data-item], [data-drop-root]')
    const destination=row?.dataset.item ?? ''
    const allowed=row && canDrop(item,destination)
    if(e.type==='drop') {
      cancel()
      if(allowed && lookup(item.id)===item && canDrag(item)) move(item,destination)
      return
    }
    e.dataTransfer.dropEffect=allowed?'move':'none'
    if(target.current===row) return
    clear()
    if(!row) return
    // A note's current folder cannot receive it, but a collapsed child can.
    if(!allowed && !(item.kind==='document' && destination===item.folder)) return
    target.current=row
    if(allowed) row.dataset.drop='true'
    if(collapsed.has(destination)) timer.current=window.setTimeout(()=>expand(destination),550)
  }
  function onDragLeave(e:DragEvent) {
    const row=target.current
    if(row?.contains(e.target as Node) && !(e.relatedTarget instanceof Node && row.contains(e.relatedTarget))) clear()
  }
  return {active,preview,cancel,handlers:{onDragStart,onDragEnd:cancel,onDragLeave,
    onDragEnterCapture:drag,onDragOverCapture:drag,onDropCapture:drag}}
}
