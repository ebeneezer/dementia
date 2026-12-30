export function base64(bytes:Uint8Array) {
  let text=''
  for(let i=0;i<bytes.length;i+=32768) text+=String.fromCharCode(...bytes.subarray(i,i+32768))
  return btoa(text)
}

export function unbase64(value:string) {
  const text=atob(value), out=new Uint8Array(text.length)
  for(let i=0;i<text.length;i++) out[i]=text.charCodeAt(i)
  return out
}
