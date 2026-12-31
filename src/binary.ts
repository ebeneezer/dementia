export function base64(bytes:Uint8Array) {
  // WebViews can have a smaller call stack than desktop Chromium.
  const step=4096
  let text=''
  for(let i=0;i<bytes.length;i+=step) text+=String.fromCharCode(...bytes.subarray(i,i+step))
  return btoa(text)
}

export function unbase64(value:string) {
  const text=atob(value), out=new Uint8Array(text.length)
  for(let i=0;i<text.length;i++) out[i]=text.charCodeAt(i)
  return out
}
