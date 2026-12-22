import {dec,mul} from './decimal.js'

// Only observable flows enter performance. An unresolved quantity change breaks the return series.
export const maxAge=36*3600000
export function snapshot(f,w,date,at=Date.parse(date)){
 const s=f.snaps.filter(x=>x.walletId===w.id&&x.ts.slice(0,10)<=date).sort((a,b)=>Date.parse(b.ts)-Date.parse(a.ts))[0]
 return s&&{...s,stale:!f.demo&&at-Date.parse(s.ts)>maxAge}
}
export function linked(f,p,snap){
 const w=f.wallets.find(x=>x.id===p.walletId)
 return !!(w&&w.enabled&&w.role!=='watch'&&snap?.tokens.some(t=>t.id===p.tokenId&&
   (!t.hidden||f.unhide.includes([w.chain,w.address,t.id].join(':')))))
}
export function tokenQuote(w,t,prices){
 const key=[w.chain,w.address,t.id].join(':')
 return prices[key]??((t.native||t.id===w.chain+':'+t.symbol)?prices[t.symbol]:null)??t.price
}
export function custody(f,date,prices){
 const tokens=new Map()
 for(const w of f.wallets){
   if(!w.enabled||w.role==='watch')continue
   const snap=f.snaps.filter(s=>s.walletId===w.id&&s.ts.slice(0,10)<=date).sort((a,b)=>b.ts.localeCompare(a.ts))[0]
   if(!snap)continue
   for(const t of snap.tokens){
     const key=[w.chain,w.address,t.id].join(':')
     if(t.hidden&&!f.unhide.includes(key))continue
     const price=tokenQuote(w,t,prices)
     tokens.set(key,{qty:dec(t.qty),price,wallet:w.id,symbol:t.symbol,stamp:snap.ts})
   }
 }
 return tokens
}
export function walletFlow(before,after,entries,from,date,quoteAt){
 const diffs=new Map()
 for(const k of new Set([...before.keys(),...after.keys()])){
   const a=before.get(k),b=after.get(k),item=b??a
   const delta=(b?.qty??0n)-(a?.qty??0n)
   const id=JSON.stringify([item.wallet,item.symbol])
   const q=diffs.get(id)??{qty:0n,price:item.price,key:k}
   q.qty+=delta;diffs.set(id,q)
 }
 let flow=0n
 for(const [id,diff] of diffs){
   const [wallet,symbol]=JSON.parse(id)
   const start=from.get(wallet)
   const end=[...after.values()].find(x=>x.wallet===wallet)?.stamp??date+'T23:59:59Z'
   const records=entries.filter(e=>e.chainOnly&&e.account===wallet&&e.category===symbol&&
     (e.ts?(!start||Date.parse(e.ts)>Date.parse(start))&&Date.parse(e.ts)<=Date.parse(end):
       (!start||e.date>start.slice(0,10))&&e.date<=date))
   let matched=0n
   for(const e of records){
     const sign=e.direction==='out'||e.type==='withdraw'?-1n:1n
     matched+=sign*dec(e.qty)
     if(['deposit','withdraw'].includes(e.type)){
       const price=quoteAt?quoteAt(diff.key,symbol,e):diff.price
       if(!price)return null
       flow+=sign*mul(e.qty,price)
     }
   }
   if(!start&&diff.qty!==matched){
     if(!diff.price)return null
     flow+=mul(diff.qty-matched,diff.price)
   }else if(matched!==diff.qty)return null
 }
 return flow
}
export function canonicalAddress(chain,address){
 if(/^\d+$/.test(chain))return address.toLowerCase()
 if(chain==='BTC'&&/^bc1/i.test(address))return address.toLowerCase()
 if(chain!=='TON')return address
 if(address.includes(':'))return address.toLowerCase()
 const raw=atob(address.replaceAll('-','+').replaceAll('_','/'))
 if(raw.length!==36)throw Error('address')
 return String(raw.charCodeAt(1))+':'+[...raw.slice(2,34)].map(ch=>ch.charCodeAt(0).toString(16).padStart(2,'0')).join('')
}
