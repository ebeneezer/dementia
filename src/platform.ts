import {isTauri} from '@tauri-apps/api/core'

interface AndroidFiles {
  postMessage(data:string):void
  onmessage:(event:MessageEvent<string>)=>void
}
export const android=(window as Window & {DementiaFiles?:AndroidFiles}).DementiaFiles
export const windowsApp=isTauri() && !android && (/^Win/.test(navigator.platform) || /Windows NT/.test(navigator.userAgent))
export const macApp=isTauri() && !android && (/^Mac/.test(navigator.platform) || /Macintosh/.test(navigator.userAgent))
