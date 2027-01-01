import {useEffect,useRef,type ComponentPropsWithRef,type MouseEvent} from 'react'

function backdrop(e:MouseEvent<HTMLDialogElement>) {
  if(e.target!==e.currentTarget || e.button!==0) return false
  const {left,right,top,bottom}=e.currentTarget.getBoundingClientRect()
  return e.clientX<left || e.clientX>=right || e.clientY<top || e.clientY>=bottom
}

// ::backdrop targets the dialog, just like its padding. Wait for a complete
// outside click so drags and the controls behind the dialog stay untouched.
export function Dialog(props:ComponentPropsWithRef<'dialog'>) {
  const outside=useRef(false)
  return <dialog {...props}
    onPointerDown={e=>{outside.current=e.isPrimary && backdrop(e)}}
    onPointerCancel={()=>{outside.current=false}}
    onClick={e=>{
      const dismiss=outside.current && backdrop(e)
      outside.current=false
      if(!dismiss || e.currentTarget.dataset.view==='system') return
      e.stopPropagation()
      // Same busy guards and cleanup as Escape, including nested dialogs.
      e.currentTarget.dispatchEvent(new Event('cancel',{cancelable:true}))
    }}/>
}

export function Notice({dismiss,...props}:ComponentPropsWithRef<'aside'> & {dismiss:()=>void}) {
  const ref=useRef<HTMLElement>(null)
  useEffect(()=>{
    function outside(e:globalThis.MouseEvent) {
      if(!ref.current?.contains(e.target as Node)) dismiss()
    }
    function escape(e:KeyboardEvent) {
      if(e.key==='Escape' && !document.querySelector('dialog[open]')) dismiss()
    }
    // A synchronous WebAuthn failure can show this notice before the
    // opening click finishes bubbling. Only dismiss on a subsequent click.
    document.addEventListener('click',outside,true)
    document.addEventListener('keydown',escape)
    return ()=>{
      document.removeEventListener('click',outside,true)
      document.removeEventListener('keydown',escape)
    }
  },[dismiss])
  return <aside {...props} ref={ref}/>
}
