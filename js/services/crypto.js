const utf8=new TextEncoder()
const encode=bytes=>{
  let raw=''
  for(let i=0;i<bytes.length;i+=8192) raw+=String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(raw).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
}
function decode(s) {
  if(typeof s!=='string'||!/^[\w-]+$/.test(s)) throw Error()
  const data=Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
  if(encode(data)!==s) throw Error()
  return data
}

async function parameters(header,password) {
  const {v,kdf,iter,salt,iv}=header
  if(typeof password!=='string'||!password.length||v!==1||kdf!=='PBKDF2-SHA256'||
     !Number.isSafeInteger(iter)||iter<600000||iter>5000000||
     decode(salt).length!==16||decode(iv).length!==12) throw Error()
  const material=await crypto.subtle.importKey('raw',utf8.encode(password),'PBKDF2',false,['deriveKey'])
  const key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:decode(salt),iterations:iter},
    material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
  const additionalData=utf8.encode(JSON.stringify({v,kdf,iter,salt,iv}))
  return [{name:'AES-GCM',iv:decode(iv),additionalData,tagLength:128},key]
}

export async function encrypt(value,password) {
  if(!strong(password))throw Error("password")
  const random=n=>encode(crypto.getRandomValues(new Uint8Array(n)))
  const header={v:1,kdf:'PBKDF2-SHA256',iter:600000,salt:random(16),iv:random(12)}
  const args=await parameters(header,password)
  const data=await crypto.subtle.encrypt(...args,utf8.encode(JSON.stringify(value)))
  return {...header,ct:encode(new Uint8Array(data))}
}

export async function decrypt(envelope,password) {
  try {
    if(Object.keys(envelope).sort().join()!=='ct,iter,iv,kdf,salt,v') throw Error()
    const args=await parameters(envelope,password)
    const data=await crypto.subtle.decrypt(...args,decode(envelope.ct))
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data))
  } catch { throw Error('backup') }
}

export function strength(password) {
  const groups=[/[a-z]/,/[A-Z]/,/\d/,/[^\w\s]/].filter(r=>r.test(password)).length
  return password.length<8?0:Math.min(4,Math.floor(password.length/8)+(groups>=3?1:0))
}

export function validateEnvelope(e){
 if(!e||Object.keys(e).sort().join()!=='ct,iter,iv,kdf,salt,v'||e.v!==1||e.kdf!=='PBKDF2-SHA256'||
   !Number.isSafeInteger(e.iter)||e.iter<600000||e.iter>5000000||decode(e.salt).length!==16||
   decode(e.iv).length!==12||decode(e.ct).length<16)throw Error('backup')
}
export const strong=p=>typeof p==='string'&&p.trim().length>=12&&new Set(p).size>=5
