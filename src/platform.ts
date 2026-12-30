interface AndroidFiles {
  postMessage(data:string):void
  onmessage:(event:MessageEvent<string>)=>void
}
export const android=(window as Window & {DementiaFiles?:AndroidFiles}).DementiaFiles
