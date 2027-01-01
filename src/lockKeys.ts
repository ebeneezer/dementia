import {base64,unbase64} from './binary'

// The account grant authorizes transfer to another paired owner. The
// offline copy uses a separate key held by that device's authenticator.
// Neither envelope contains the password or the device's recovery code.
export function lockKeys(scope:string,secrets:Uint8Array<ArrayBuffer>[]) {
  const utf8=new TextEncoder()
  const keyFor=async (secret:Uint8Array<ArrayBuffer>,salt:string)=>{
    const source=await crypto.subtle.importKey('raw',secret,'HKDF',false,['deriveKey'])
    return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:utf8.encode(salt),
      info:utf8.encode('dementia/locks/v1/'+scope)},source,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  }
  const cipher=(root:string,salt:string,iv:Uint8Array<ArrayBuffer>)=>({
    name:'AES-GCM',iv,additionalData:utf8.encode(scope+'/'+root+'/'+salt),
  })
  return {
    async seal(root:string,salt:string,key:Uint8Array<ArrayBuffer>) {
      if(key.length!==32) throw Error('invalid-key')
      const iv=crypto.getRandomValues(new Uint8Array(12))
      const sealed=await crypto.subtle.encrypt(cipher(root,salt,iv),await keyFor(secrets[0],salt),key)
      const bytes=new Uint8Array(60)
      bytes.set(iv)
      bytes.set(new Uint8Array(sealed),12)
      return base64(bytes)
    },
    async open(root:string,salt:string,box:string) {
      const bytes=unbase64(box)
      if(bytes.length!==60) throw Error('invalid-key')
      const params=cipher(root,salt,bytes.subarray(0,12))
      for(const secret of secrets) {
        const key=await keyFor(secret,salt)
        try {return new Uint8Array(await crypto.subtle.decrypt(params,key,bytes.subarray(12)))}
        catch { /* Older records may still use an earlier grant. */ }
      }
      throw Error('no-grant')
    },
  }
}
