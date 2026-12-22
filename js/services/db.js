import {encrypt,decrypt} from './crypto.js'
import {blank,merge,migrate,validate} from '../core/user.js'

export function openDB() {
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('portfolio-os-v3:'+new URL('./',location.href).pathname,1)
    req.onupgradeneeded=()=>req.result.createObjectStore('private')
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
    req.onblocked=()=>reject(Error('blocked'))
  })
}

export function read(db,key) {
  return new Promise((resolve,reject)=>{
    const req=db.transaction('private').objectStore('private').get(key)
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
}

function commit(db,entries,expected) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('private','readwrite')
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(Error('transaction'))
    const store=tx.objectStore('private')
    const save=()=>{ for(const [k,v] of entries) store.put(v,k) }
    if(!expected) return save()
    const req=store.get('user')
    req.onsuccess=()=>{
      if(JSON.stringify(req.result??blank())!==JSON.stringify(expected)) tx.abort()
      else save()
    }
  })
}

export function write(db,key,value) {
  if(key==='v3'||key.startsWith('v3-'))throw Error('revision')
  if(key==='user') validate(value)
  return commit(db,[[key,value]])
}

export async function restore(db,envelope,password,mode) {
  try {
    if(!['merge','replace'].includes(mode)) throw Error()
    const incoming=migrate(await decrypt(envelope,password))
    const current=(await read(db,'user'))??blank()
    const next=mode==='merge'?merge(current,incoming):incoming
    const previous=await encrypt(current,password)
    await commit(db,[['preImport',previous],['user',next]],current)
    return next
  } catch { throw Error('backup') }
}

export async function persist() {
  try { return await navigator.storage?.persist?.()??false } catch { return false }
}

// Keep the v3 payload unchanged. Read the revision and payload in one transaction.
export function readState(db){
 return new Promise((resolve,reject)=>{
   const tx=db.transaction('private'),store=tx.objectStore('private')
   const raw=store.get('v3'),rev=store.get('v3-revision')
   tx.oncomplete=()=>resolve({raw:raw.result,rev:rev.result??0})
   tx.onabort=()=>reject(Error('transaction'))
 })
}
export function writeState(db,base,state,recovery=false){
 return new Promise((resolve,reject)=>{
   const tx=db.transaction('private','readwrite'),store=tx.objectStore('private')
   const raw=store.get('v3'),rev=store.get('v3-revision')
   let conflict=false
   tx.oncomplete=()=>resolve({raw:state,rev:base.rev+1})
   tx.onabort=()=>reject(Error(conflict?'conflict':'transaction'))
   rev.onsuccess=()=>{
     const same=(a,b)=>{try{return JSON.stringify(a)===JSON.stringify(b)}catch{return recovery}}
     if((rev.result??0)!==base.rev||!same(raw.result,base.raw)){
       conflict=true;tx.abort();return
     }
     if(recovery){
       store.add(raw.result,'v3-corrupt-'+crypto.randomUUID())
       store.put('private','mode')
     }
     store.put(state,'v3')
     store.put(base.rev+1,'v3-revision')
   }
 })
}
