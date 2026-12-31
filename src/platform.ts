import {isTauri} from '@tauri-apps/api/core'

interface AndroidFiles {
  postMessage(data:string):void
  onmessage:(event:MessageEvent<string>)=>void
}
export const android=(window as Window & {DementiaFiles?:AndroidFiles}).DementiaFiles
export const macApp=isTauri() && !android && (/^Mac/.test(navigator.platform) || /Macintosh/.test(navigator.userAgent))
