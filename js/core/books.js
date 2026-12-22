import {dec,fmt,div,mul,sum,digits} from './decimal.js'
import {exp,ln} from './plan.js'
import {snapshot,linked,tokenQuote} from './custody.js'
const one=dec('1'),day=86400000
export const dateAt=(d,offset=0)=>new Date(Date.parse(d)+offset*day).toISOString().slice(0,10)
const fa=new Intl.DateTimeFormat('en-US-u-ca-persian',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'UTC'})
export function jalali(d){
 const parts=Object.fromEntries(fa.formatToParts(new Date(d)).map(v=>[v.type,v.value]))
 return [parts.year,parts.month,parts.day].join('/')
}
export function gregorian(input){
 const [y,m,d]=digits(input).split(/[\/-]/).map(Number)
 if(!(y>=1200&&y<1600&&m>=1&&m<=12&&d>=1&&d<=31))throw Error('date')
 const seed=new Date(Date.UTC(y+621,2,20+(m-1)*30+Math.min(6,m-1)+d-1)).toISOString()
 for(let i=-2;i<=3;i++){
   const date=dateAt(seed,i)
   if(jalali(date).split('/').map(Number).join('/')===[y,m,d].join('/'))return date
 }
 throw Error('date')
}
export function month(d,i){
 const [y,m,n]=jalali(d).split('/').map(Number),j=m-1+i
 for(let k=n;k>=28||k===n;k--)try{return gregorian([y+Math.floor(j/12),j%12+1,k].join('/'))}catch{}
 throw Error('date')
}
const plans=new WeakMap()
export function schedule(l){
 if(plans.has(l))return plans.get(l)
 const count=BigInt(l.count),rate=dec(l.rate)/1200n
 if(count<1n||count>600n||dec(l.rate)<0n||dec(l.rate)>dec("100")||dec(l.amount)<=0n)throw Error('loan')
 let factor=one,balance=dec(l.amount)
 for(let i=0n;i<count;i++)factor=mul(factor,one+rate)
 const payment=rate?div(mul(mul(balance,rate),factor),factor-one):balance/count
 const rows=Array.from({length:Number(count)},(_,i)=>{
   const interest=mul(balance,rate),principal=i===Number(count)-1?balance:payment-interest
   balance-=principal
   return {date:month(l.first,i),interest,principal,payment:interest+principal,balance}
 })
 plans.set(l,rows)
 return rows
}
// Annualized cash-flow discounting, with actual day differences and a 365-day year.
export function xirr(flows){return xirrDetail(flows).rate}
export function xirrDetail(flows){
 const grouped=new Map()
 for(const x of flows)grouped.set(x.date,(grouped.get(x.date)??0n)+dec(x.amount))
 const rows=[...grouped].map(([date,amount])=>({date,amount})).filter(x=>x.amount).sort((a,b)=>a.date.localeCompare(b.date))
 const turns=rows.slice(1).filter((x,i)=>(x.amount<0n)!==(rows[i].amount<0n)).length
 if(!turns)return {rate:null,reason:'جریان‌های مثبت و منفی در تاریخ‌های متفاوت لازم است.'}
 if(turns>1)return {rate:null,reason:'چند تغییر علامت و احتمال چند ریشه؛ نرخ یکتا تأیید نشد.'}
 const rate=solveRate(rows)
 return {rate,reason:rate==null?'ریشه خارج از بازهٔ جست‌وجو (منفی ۹۹٫۹ تا ۱۰٬۰۰۰ درصد) است.':''}
}
function solveRate(flows){
 const xs=flows.filter(x=>dec(x.amount)!==0n).sort((a,b)=>a.date.localeCompare(b.date))
 if(xs.length<2||xs[0].date===xs.at(-1).date||!xs.some(x=>dec(x.amount)<0n)||!xs.some(x=>dec(x.amount)>0n))return null
 const timed=xs.map(x=>[dec(x.amount),BigInt((Date.parse(x.date)-Date.parse(xs[0].date))/day)*one/365n])
 const npv=r=>{
   const growth=ln(one+r)
   return sum(timed.map(([v,t])=>mul(v,exp(-mul(growth,t)))))
 }
 let lo=-dec('0.999'),hi=dec('100'),left=npv(lo)
 if(!left)return lo
 const right=npv(hi)
 if(!right)return hi
 if((left>0n)===(right>0n))return null
 for(let i=0;i<70;i++){
   const mid=(lo+hi)/2n,v=npv(mid)
   if(!v||hi-lo<=1n)return mid
   if((v>0n)===(left>0n))lo=mid
   else hi=mid
 }
 return null
}
export const types=['deposit','withdraw','income','expense','buy','sell','transfer','dps','interest','fee','gas','payment','borrow','opening']
export const debit=['expense','withdraw','fee','gas','payment']
export function foldBook(f,until='9999-12-31'){
 const accounts=new Map(f.accounts.filter(a=>!a.start||a.start<=until).map(a=>[a.id,{...a,cash:dec(a.initial)}]))
 const assets=new Map(f.assets.filter(a=>!a.start||a.start<=until).map(a=>[a.id,{...a,units:dec(a.qty),cost:mul(a.qty,a.avg),realized:0n,dps:0n}]))
 const sources=new Set(f.wallets.filter(w=>w.enabled&&w.role!=='watch').map(w=>w.id))
 for(const a of assets.values())if(sources.has(a.owner)||a.units<0n||a.cost<0n)throw Error('source')
 const seen=new Set(),paid={},flows=[]
 for(const e of [...f.entries].sort((a,b)=>a.date.localeCompare(b.date))){
   if(e.date>until||seen.has(e.id))continue
   if(!types.includes(e.type)||!/^\d{4}-\d\d-\d\d$/.test(e.date)||dateAt(e.date)!==e.date)throw Error('entry')
   const key=e.ref?'ref:'+e.ref:e.id
   if(seen.has(key))throw Error('duplicate')
   seen.add(key);seen.add(e.id)
   const a=accounts.get(e.account),p=assets.get(e.asset),qty=dec(e.qty),price=dec(e.price),fee=dec(e.fee)
   if(qty<=0n||price<=0n||fee<0n)throw Error('amount')
   if(e.ref&&e.chainOnly)continue
   if(e.type==='transfer'&&price!==one)throw Error('transfer')
   if(!a||a.start>e.date)throw Error('account')
   const amount=mul(qty,price)
   if(e.type==='transfer'){
     const b=accounts.get(e.to)
     if(!b||b.start>e.date||a.id===b.id||b.ccy!==a.ccy)throw Error('transfer')
     b.cash+=amount;a.cash-=amount
   }else if(['buy','sell','opening'].includes(e.type)){
     if(!p||a.ccy!==p.ccy||p.start>e.date)throw Error('currency')
     if(e.type==='sell'){
       if(p.units<qty)throw Error('oversell')
       const basis=p.cost*qty/p.units
       p.units-=qty;p.cost-=basis;p.realized+=amount-basis-fee;a.cash+=amount
     }else{
       p.units+=qty;p.cost+=amount+fee
       if(e.type==='buy')a.cash-=amount
     }
   }else{
     if(e.type==='payment'){
       const loan=f.loans.find(l=>l.id===e.loan)
       if(!loan||loan.start>e.date||loan.ccy!==a.ccy)throw Error('loan')
       paid[e.loan]=(paid[e.loan]??0)+1
       const due=schedule(loan)[Number(loan.paid)+paid[e.loan]-1]
       if(!due||due.payment!==amount)throw Error('payment')
     }
     if(e.type==='dps'){if(!p||p.start>e.date||p.ccy!==a.ccy)throw Error('dps');p.dps+=amount}
     a.cash+=debit.includes(e.type)?-amount:amount
   }
   a.cash-=fee
   if(['deposit','withdraw','opening','income','expense'].includes(e.type))
     flows.push({date:e.date,amount:debit.includes(e.type)?-amount:e.type==='opening'?amount-fee:amount,ccy:a.ccy})
 }
 return {accounts:[...accounts.values()],assets:[...assets.values()],paid,flows}
}
export function exchange(amount,from,to,prices){
 if(amount==null)return null
 if(from===to)return dec(amount)
 const rate=k=>k==='USD'?one:k==='IRT'?prices.fx?div(one,prices.fx):null:prices[k]?dec(prices[k]):null
 if(!rate(from)||!rate(to))return null
 const usd=from==='IRT'?div(amount,prices.fx):mul(amount,rate(from))
 return to==='IRT'?mul(usd,prices.fx):div(usd,rate(to))
}
export function value(f,prices,date,book=foldBook(f,date),asOf=Date.parse(date),walletPrices=prices){
 const fx=(v,k)=>exchange(v,k,'USD',prices)
 book={...book,accounts:book.accounts.filter(a=>!a.start||a.start<=date),assets:book.assets.filter(a=>!a.start||a.start<=date)}
 const items=[],excluded=[],missing=[],walletAges=[],coins=new Set()
 const snapshots=new Map(f.wallets.filter(w=>w.enabled&&w.role!=='watch').map(w=>[w.id,snapshot(f,w,date,asOf)]))
 const put=(id,label,kind,ccy,v,network='',wallet='',qty=v)=>{
   const usd=fx(v,ccy)
   if(usd==null){excluded.push(label);missing.push({label,qty:dec(v??qty),ccy:v==null?'واحد':ccy})}
   else items.push({id,label,kind,ccy,usd,network,wallet})
 }
 for(const a of book.accounts)put(a.id,a.name,a.kind,a.ccy,a.cash)
 for(const p of book.assets){
   p.linked=linked(f,p,snapshots.get(p.walletId))
   if(p.linked)continue
   const q=prices[p.id]
   put(p.id,p.name,p.kind,p.ccy,p.units===0n?0n:q?mul(q,p.units):null,'','',p.units)
 }
 for(const w of f.wallets.filter(w=>w.enabled&&w.role!=='watch')){
   const snap=snapshots.get(w.id)
   if(!snap){
     if(!f.snaps.some(s=>s.walletId===w.id))excluded.push(w.name)
     continue
   }
   const age={name:w.name,ts:snap.ts,stale:snap.stale,subtotal:0n,partial:false}
   walletAges.push(age)
   if(snap.stale)excluded.push(w.name+' (کهنه)')
   if(snap.missing?.length)excluded.push(w.name+' (ناقص)')
   for(const t of snap.tokens){
     const key=w.chain+':'+w.address+':'+t.id
     if(coins.has(key)||t.hidden&&!f.unhide.includes(key))continue
     coins.add(key)
     const quote=tokenQuote(w,t,walletPrices)
     if(snap.stale){
       if(quote)age.subtotal+=mul(t.qty,quote)
       else if(dec(t.qty))age.partial=true
       continue
     }
     if(t.cached){
       excluded.push(w.name+' · '+t.symbol+' (کهنه)')
       missing.push({label:t.symbol,qty:dec(t.qty),ccy:'واحد',cached:true})
       continue
     }
     put(key,t.symbol,t.kind??'crypto','USD',!dec(t.qty)?0n:quote?mul(t.qty,quote):null,w.chain,w.name,t.qty)
   }
 }
 const loans=f.loans.filter(l=>!l.start||l.start<=date).map(l=>{
   const all=schedule(l),done=Number(l.paid)+(book.paid[l.id]??0)
   if(done>all.length)throw Error('paid')
   const balance=done?all[done-1].balance:dec(l.amount)
   return {...l,all,done,balance,usd:fx(balance,l.ccy),remaining:all.slice(done)}
 })
 const gross=sum(items.map(i=>i.usd)),net=!items.length&&excluded.length||loans.some(l=>l.usd==null)?null:gross-sum(loans.map(l=>l.usd))
 for(const l of loans)if(l.usd==null){excluded.push(l.name);missing.push({label:l.name,qty:l.balance,ccy:l.ccy})}
 return {items,gross,net,loans,excluded,missing,walletAges,...book}
}

export function orders(items,targets,fee,cash='0'){
 const rate=dec(fee)/100n
 if(rate<0n||rate>=one||dec(cash)<0n||sum(Object.values(targets))!==dec('100')||
    Object.values(targets).some(t=>dec(t)<0n))throw Error('targets')
 const total=sum(items.map(r=>r.usd))+dec(cash)
 let net=total
 for(let i=0;i<100;i++){
   const volume=sum(items.map(r=>{const d=mul(net,targets[r.id]??'0')/100n-r.usd;return d<0n?-d:d}))
   const result=total-mul(volume,rate)
   if(result===net)break
   net=result
 }
 let free=dec(cash)
 return items.map(r=>({...r,delta:mul(net,targets[r.id]??'0')/100n-r.usd}))
   .sort((a,b)=>a.delta<b.delta?-1:a.delta>b.delta?1:0).map(r=>{
     const trade=r.delta>0n&&mul(r.delta,one+rate)>free?div(free,one+rate):r.delta
     const charge=mul(trade<0n?-trade:trade,rate)
     free-=trade+charge
     return {...r,trade,charge,after:r.usd+trade,free}
   })
}
export function csv(rows){
 const names=['id','date','type','account','to','asset','loan','qty','price','fee','category','note','ref','chainOnly','ts','direction']
 const quote=x=>'"'+String(x??'').replace(/^[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"'
 return [names.join(','),...rows.map(r=>names.map(k=>quote(r[k])).join(','))].join('\r\n')
}
export function parseCSV(raw){
 const rows=[],s=raw.replace(/^\uFEFF/,'')+'\n'
 let quoted=false,v='',r=[]
 for(let i=0;i<s.length;i++){
   const c=s[i]
   if(c==='"'&&quoted&&s[i+1]==='"'){v+='"';i++}
   else if(c==='"')quoted=!quoted
   else if(!quoted&&(c===','||c==='\n')){
     r.push(v.replace(/^'(?=[=+@\-\t\r])/,'').replace(/\r$/,''));v=''
     if(c==='\n'){if(r.some(Boolean))rows.push(r);r=[]}
   }else v+=c
 }
 const keys=rows.shift()
 if(keys?.at(-1)==='chainOnly'){keys.push('ts','direction');for(const r of rows)r.push('','')}
 if(quoted||keys?.join(',')!==csv([]))throw Error('csv')
 return rows.map(fields=>{
   if(fields.length!==keys.length)throw Error('csv')
   const e=Object.fromEntries(keys.map((k,i)=>[k,fields[i]]))
   for(const k of ['qty','price','fee'])e[k]=fmt(e[k])
   if(e.chainOnly==='true')e.chainOnly=true
   else delete e.chainOnly
   if(!e.ts)delete e.ts
   if(!e.direction)delete e.direction
   return e
 })
}
