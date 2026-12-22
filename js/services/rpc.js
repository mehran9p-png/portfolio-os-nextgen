// Custom credentials may only travel in a header, to a single explicit endpoint.
export function rpcURL(raw){
 if(typeof raw!=='string'||!/^https:\/\/[^\s/?#@\\]+(?:\/(?:rpc|jsonrpc)?)?$/i.test(raw))throw Error('rpc')
 const url=new URL(raw)
 if(url.username||url.password||url.search||url.hash)throw Error('rpc')
 return url.href
}
export function lock(c){
 clearTimeout(c.keyTimer)
 c.rpcKey=null
}
export function unlock(c,token,ttl=300000){
 rpcURL(token.url)
 if(typeof token.key!=='string'||token.key.trim().length<12||new Set(token.key).size<4)throw Error('key')
 lock(c)
 c.rpcKey={...token,until:Date.now()+ttl}
 c.keyTimer=setTimeout(()=>lock(c),ttl)
}
export function sender(c,w,send=fetch){
 return (url,input={})=>{
   if(c.rpcKey&&c.rpcKey.until<=Date.now())lock(c)
   if(c.rpcKey&&w.rpc===url&&url===c.rpcKey.url){
     rpcURL(url)
     input={...input,redirect:'error',headers:{...input.headers,'X-API-Key':c.rpcKey.key}}
   }
   return send(url,input)
 }
}
