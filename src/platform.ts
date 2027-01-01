import {isTauri} from '@tauri-apps/api/core'

interface AndroidFiles {
  postMessage(data:string):void
  onmessage:(event:MessageEvent<string>)=>void
}
export const android=(window as Window & {DementiaFiles?:AndroidFiles}).DementiaFiles
export const windowsApp=isTauri() && !android && (/^Win/.test(navigator.platform) || /Windows NT/.test(navigator.userAgent))
// iPadOS can request desktop sites and identify itself as a Mac.
export const iosApp=isTauri() && !android && (/iPhone|iPad|iPod/.test(navigator.userAgent+' '+navigator.platform)
  || navigator.maxTouchPoints>1 && /^Mac/.test(navigator.platform))
if(iosApp) document.documentElement.classList.add('ios')
export const macApp=isTauri() && !android && !iosApp && (/^Mac/.test(navigator.platform) || /Macintosh/.test(navigator.userAgent))
