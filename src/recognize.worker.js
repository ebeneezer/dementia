// Runs in a disposable worker after the bundled LSTM engine. All inputs are
// transferred as bytes. The worker has no need for URLs or network access.
self.onmessage = async ({data:{languages,image}}) => {
  try {
    const engine = await TesseractCore({TesseractProgress() {}, printErr() {}})
    for (const [name,bytes] of Object.entries(languages))
      engine.FS.writeFile(name+'.traineddata',new Uint8Array(bytes))
    engine.FS.writeFile('/input',new Uint8Array(image))
    const api = new engine.TessBaseAPI()
    if (api.Init(null,Object.keys(languages).join('+'),1) !== 0 || api.SetImageFile(1,0) === 1)
      throw Error('init')
    api.Recognize(null)
    self.postMessage(api.GetUTF8Text())
    api.End()
  } catch {
    self.postMessage(null)
  }
}
