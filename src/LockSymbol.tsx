/** The shackle moves independently. Only the verified, open state lifts it. */
export function LockSymbol({open=false,pending=false}:{open?:boolean;pending?:boolean}) {
  return <svg className="lockIcon" data-state={open?'open':pending?'pending':'closed'}
    viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path className="shackle" d="M7.5 11V7.5a4.5 4.5 0 0 1 9 0V10"/>
    <rect x="4" y="10" width="16" height="12" rx="3"/>
    <path d="M12 15v2"/>
  </svg>
}
