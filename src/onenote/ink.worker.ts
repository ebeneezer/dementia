// Chromium can defer PNG encoding to idle time on the UI thread.
// The bitmap belongs to this worker after transfer. No drawing leaves the app.
self.onmessage=async({data}:MessageEvent<ImageBitmap>)=>{
  try {
    const canvas=new OffscreenCanvas(data.width,data.height)
    canvas.getContext('bitmaprenderer')!.transferFromImageBitmap(data)
    self.postMessage(await canvas.convertToBlob({type:'image/png'}))
  } catch {
    self.postMessage(null)
  }
}
