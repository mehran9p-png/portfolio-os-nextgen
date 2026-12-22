import {dec,fmt,mul,div,sum,rounded} from './decimal.js'
import {value,exchange,month,dateAt,foldBook,jalali,gregorian} from './books.js'
import {custody,walletFlow,canonicalAddress} from './custody.js'
import {exp,ln} from './plan.js'
import {validateFields} from './shape.js'
const one=dec('1')
export const monthlyGrowth=rate=>exp(ln(one+dec(rate)/100n)/12n)
export function shockFactor(rate){
 if(dec(rate)<-dec('100'))throw Error('shock')
 return one+dec(rate)/100n
}
export function convertedSum(xs){return xs.some(v=>v==null)?null:sum(xs)}
export function budgetSpent(f,key,category,prices){
 return convertedSum(f.entries.filter(e=>!e.chainOnly&&e.type==='expense'&&e.category===category&&jalali(e.date).startsWith(key))
  .map(e=>exchange(mul(e.qty,e.price)+dec(e.fee),f.accounts.find(a=>a.id===e.account).ccy,'IRT',prices)))
}
export function fresh(){
 return {version:3,accounts:[],assets:[],wallets:[],snaps:[],entries:[],loans:[],goals:[],rules:[],
   recurring:[],budgets:[],unhide:[],opportunities:[],targets:{},manual:{},settings:{theme:'dark',digits:'fa',unit:'IRT'},
   params:{inflation:'35',annual:'12',vol:'18',monthly:'250',reserve:'30',park:'45',duration:'12',tolerance:'5',
     fee:'0.3',stop:'20',levels:'3',income:'40',safety:'40',liquidity:'20',dip:'5'}}
}
export function check(f){
 if(f?.version!==3||!['USD','IRT','USDT'].includes(f.settings.unit))throw Error('version')
 for(const [k,v] of Object.entries(fresh())){
   if(Array.isArray(v)){
     if(!Array.isArray(f[k]))throw Error('array')
     if(k!=='unhide'&&(!f[k].every(r=>typeof r.id==='string'&&r.id)||new Set(f[k].map(a=>a.id)).size!==f[k].length))throw Error('ids')
   }else if(typeof v==='object'&&(!f[k]||typeof f[k]!=='object'||Array.isArray(f[k])))throw Error('object')
 }
 for(const v of Object.values(f.manual))if(dec(v.value)<=0n||!Date.parse(v.ts))throw Error('manual')
 for(const v of Object.values(f.targets))if(dec(v)<0n)throw Error('target')
 for(const a of [...f.accounts,...f.assets,...f.loans,...f.recurring])if(!['USD','USDT','IRT'].includes(a.ccy))throw Error('unit')
 for(const a of [...f.accounts,...f.assets,...f.loans,...f.recurring]){
   if(typeof a.start!=='string'||!/^\d{4}-\d\d-\d\d$/.test(a.start)||dateAt(a.start)!==a.start)throw Error('start')
 }
 if(f.since&&(dateAt(f.since)!==f.since||typeof f.since!=='string'))throw Error('date')
 for(const a of f.assets){
   if(dec(a.qty)<0n||dec(a.avg)<0n||dec(a.price)<=0n||dec(a.fee)<0n||dec(a.fee)>dec('100')||dateAt(a.priceDate)!==a.priceDate)throw Error('asset')
   dec(a.expected);dec(a.yesterday)
 }
 for(const a of [...f.recurring,...f.budgets,...f.goals,...f.rules])if(dec(a.amount)<=0n)throw Error('positive')
 for(const a of f.opportunities)for(const k of ['income','safety','liquidity'])if(dec(a[k])<0n||dec(a[k])>dec('100'))throw Error('score')
 for(const g of f.goals)if(!Number.isFinite(Date.parse(g.date)))throw Error('goal')
 for(const key of Object.keys(fresh().params))dec(f.params[key])
 const p=f.params
 for(const k of ['duration','levels'])if(!/^\d+$/.test(p[k])||+p[k]<1||+p[k]>120)throw Error('range')
 for(const k of ['vol','monthly','tolerance','fee','reserve','park','income','safety','liquidity','dip'])if(dec(p[k])<0n)throw Error('range')
 if(dec(p.fee)>=dec('100')||dec(p.reserve)+dec(p.park)>dec('100')||dec(p.annual)<=-dec('75')||
   dec(p.annual)>dec('500')||dec(p.vol)>dec('100')||dec(p.inflation)<=-dec('100'))throw Error('params')
 const identifiers=new Set()
 for(const w of f.wallets){
   if(typeof w.address!=='string'||typeof w.chain!=='string'||(w.rpc&&new URL(w.rpc).protocol!=='https:'))throw Error('wallet')
   const key=w.chain+':'+canonicalAddress(w.chain,w.address)
   if(identifiers.has(key)||!['mine','watch','exchange'].includes(w.role))throw Error('duplicate')
   identifiers.add(key)
 }
 for(const s of f.snaps){
   if(!Array.isArray(s.tokens)||!Array.isArray(s.activity)||!Date.parse(s.ts))throw Error('snapshot')
   for(const t of s.tokens){
     if(typeof t.symbol!=='string'||dec(t.qty)<0n||t.price!=null&&dec(t.price)<=0n)throw Error('quote')
   }
   for(const t of s.activity)if(!Date.parse(t.ts)||typeof t.txHash!=='string'||t.qty!=null&&dec(t.qty)<0n)throw Error('activity')
 }
 for(const s of f.recurring)month(s.start,1)
 value(f,{},'9999-12-31',foldBook(f))
 validateFields(f,fresh())
 return f
}
export function nearestQuote(f,history,key,symbol,e){
 const when=Date.parse(e.ts||e.date),candidates=[]
 const offer=(ts,price)=>{
   const gap=Math.abs(Date.parse(ts)-when)
   if(price&&gap<=3*86400000)candidates.push({gap,price})
 }
 const w=f.wallets.find(w=>w.id===e.account)
 let native=false
 for(const s of f.snaps)if(s.walletId===e.account)for(const t of s.tokens){
   if(w&&[w.chain,w.address,t.id].join(':')===key){
     if(!t.cached)offer(s.ts,t.price)
     if(t.native||t.id===w.chain+':'+symbol)native=true
   }
 }
 for(const row of history)offer(row.date,row.prices[key]??(native?row.prices[symbol]:null))
 const manual=f.manual[key]
 if(manual)offer(manual.ts,manual.value)
 return candidates.sort((a,b)=>a.gap-b.gap)[0]?.price
}
export function timeseries(f,history,live,today,asOf=Date.parse(today),walletLive=live){
 const result=[],last={},first=f.since??today
 const quotes=new Map(history.map(r=>[r.date,r]))
 let net=0n,netIrt=0n,twr=one,twrIrt=one,prior=null
 const start=first<dateAt(today,-1095)?dateAt(today,-1095):first
 let positions=new Map(),manualPositions=new Set()
 const snapshotTime=new Map()
 for(let date=start;date<=today;date=dateAt(date,1)){
   const raw=quotes.get(date),prices={...raw?.prices,fx:raw?.usdIrt??raw?.prices?.fx}
   // Never let a carried daily quote or a manual asset with a matching ticker
   // replace a more recent wallet observation.
   const walletPrices={...raw?.prices}
   if(date===today)Object.assign(walletPrices,walletLive)
   for(const [key,q] of Object.entries(f.manual))if(q.ts.slice(0,10)===date)walletPrices[key]=q.value
   // Convert USD quotes with the same dated FX rate used for the portfolio total.
   if(f.manual?.fx?.ts.slice(0,10)===date)prices.fx=f.manual.fx.value
   if(date===today&&live.fx)prices.fx=live.fx
   for(const a of f.assets){
     if(a.override&&a.priceDate<=date)prices[a.id]=a.price
     else if(a.ccy==='IRT'&&raw?.tehran?.[a.id])prices[a.id]=raw.tehran[a.id]
     else if(!f.demo&&prices[a.id]&&a.ccy==='IRT'&&!['GOLD18','EMAMI'].includes(a.id))
       prices[a.id]=prices.fx?fmt(mul(prices[a.id],prices.fx)):null
   }
   for(const [k,q] of Object.entries(f.manual))if(q.ts.slice(0,10)===date)prices[k]=q.value
   if(date===today)Object.assign(prices,live)
   for(const k of Object.keys(prices))if(prices[k])last[k]={v:prices[k],date}
   for(const [k,v] of Object.entries(last))if(!prices[k]&&dateAt(v.date,3)>=date)prices[k]=v.v
   for(const a of f.assets)if(!prices[a.id]&&a.start<=date&&a.priceDate<=date)prices[a.id]=a.price
   if(f.demo)for(const a of f.assets)if(!prices[a.id])prices[a.id]=a.price
   const book=foldBook(f,date)
   book.accounts=book.accounts.filter(a=>a.start<=date)
   book.assets=book.assets.filter(a=>a.start<=date)
   const v=value(f,prices,date,book,date===today?asOf:Date.parse(date),walletPrices)
   const usd=v.excluded.length?null:v.net,irt=exchange(usd,'USD','IRT',prices)
   let flow=0n,flowIrt=0n
   function add(amount,ccy){
     const x=exchange(amount,ccy,'USD',prices),y=exchange(amount,ccy,'IRT',prices)
     if(x==null)flow=null
     else if(flow!=null)flow+=x
     if(y==null)flowIrt=null
     else if(flowIrt!=null)flowIrt+=y
   }
   for(const e of book.flows)if(e.date===date)add(e.amount,e.ccy)
   for(const a of book.accounts)if(date===a.start)add(a.initial,a.ccy)
   for(const a of book.assets)if(date===a.start&&!a.linked)add(mul(a.qty,prices[a.id]??a.avg),a.ccy)
   // Changing the source of an existing balance is not a new investment.
   for(const a of book.assets)if(a.linked&&manualPositions.has(a.id)){
     add(-mul(a.units,prices[a.id]??a.avg),a.ccy)
   }
   manualPositions=new Set(book.assets.filter(a=>!a.linked).map(a=>a.id))
   const holdings=custody(f,date,walletPrices)
   const chainFlow=walletFlow(positions,holdings,f.entries,snapshotTime,date,(key,symbol,e)=>nearestQuote(f,history,key,symbol,e))
   if(chainFlow==null){flow=null;flowIrt=null}
   else add(chainFlow,'USD')
   for(const s of f.snaps)if(s.ts.slice(0,10)===date&&(!snapshotTime.has(s.walletId)||
     Date.parse(s.ts)>Date.parse(snapshotTime.get(s.walletId))))snapshotTime.set(s.walletId,s.ts)
   positions=holdings
   if(!prior){net=usd;netIrt=irt}
   else if(prior.usd==null||flow==null||usd==null){
     net=usd;netIrt=irt;twr=one;twrIrt=one
   }
   else{
     if(prior.usd>0n&&usd!=null&&flow!=null)twr=twr*(usd-flow)/prior.usd
     if(prior.irt>0n&&irt!=null&&flowIrt!=null)twrIrt=twrIrt*(irt-flowIrt)/prior.irt
     else twrIrt=one
     net=net==null||flow==null?null:net+flow
     netIrt=netIrt==null||flowIrt==null?irt:netIrt+flowIrt
   }
   prior={date,usd,irt,net,netIrt,flow,flowIrt,twr:usd==null||flow==null?null:twr,twrIrt:irt==null||flowIrt==null?null:twrIrt,fx:prices.fx}
   result.push(prior)
 }
 return result
}
export function forecast(f,v,prices,today){
 const rows=[]
 for(let i=0;i<12;i++){
   const date=month(today,i),key=jalali(date).slice(0,7)
   const first=gregorian(key+'/01'),next=month(first,1),last=dateAt(next,-1)
   let income=0n,expense=0n,overdue=0n,missing=false,late=false
   const add=(x,ccy,pos)=>{
     const q=exchange(x,ccy,'USD',prices)
     if(q==null)missing=true
     else if(pos)income+=q
     else expense+=q
   }
   for(const e of f.recurring){
     const a=[today,first,e.start].sort().at(-1),b=e.end&&e.end<last?e.end:last
     if(a>b)continue
     const share=rounded(dec(e.amount)*BigInt(Date.parse(b)-Date.parse(a)+86400000),BigInt(Date.parse(next)-Date.parse(first)))
     add(share,e.ccy,e.type==='income')
   }
   for(const l of v.loans)for(const r of l.remaining){
     if(!i&&r.date<today){
       late=true
       const x=exchange(r.payment,l.ccy,'USD',prices)
       if(x!=null)overdue+=x
       add(r.payment,l.ccy,false)
     }else if(r.date>=today&&r.date>=first&&r.date<next)add(r.payment,l.ccy,false)
   }
   rows.push({date:key,income:missing?null:income,expense:missing?null:expense,overdue:missing?null:overdue,late,delta:missing?null:income-expense})
 }
 return rows
}
// A reproducible bootstrap of independent standardized monthly shocks.
export function simulation(start,p){
 let seed=341
 const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return BigInt(seed)*one/4294967296n}
 const paths=Array(240).fill(dec(start)),rows=[]
 const sigma=div(p.vol,'346.41016151377546')
 let base=dec(start),idle=base,real=base
 for(let i=0;i<=+p.duration;i++){
   const s=[...paths].sort((a,b)=>a>b?1:a<b?-1:0)
   rows.push({date:String(i),low:s[24],mid:s[120],high:s[216],base,idle,real})
   const growth=monthlyGrowth(p.annual)
   base=mul(base,growth)+dec(p.monthly)
   idle+=dec(p.monthly);real=mul(real,monthlyGrowth(p.inflation))+dec(p.monthly)
   for(let j=0;j<paths.length;j++){
     let z=-6n*one
     for(let k=0;k<12;k++)z+=rand()
     const factor=growth+mul(z,sigma)
     paths[j]=mul(paths[j],factor<0n?0n:factor)+dec(p.monthly)
   }
 }
 return rows
}
export function goalsAt(start,amount,months,rate){
 if(months<=0||months>1200)return null
 const growth=monthlyGrowth(rate)
 let capital=dec(start),factor=0n
 for(let i=0;i<months;i++){capital=mul(capital,growth);factor=mul(factor,growth)+one}
 if(capital>=dec(amount))return 0n
 let payment=div(dec(amount)-capital,factor)
 // A deposit rounded down by one atomic unit can push the ETA past the deadline.
 let end=dec(start)
 for(let i=0;i<months;i++)end=mul(end,growth)+payment
 if(end<dec(amount))payment+=dec(amount)-end
 return payment
}
export function radar(history,dip){
 return ['BTC','ETH','SOL','USDT'].flatMap(id=>{
   const prices=history.slice(-30).map(r=>id==='USDT'?r.usdtIrt:r.prices[id]).filter(Boolean).map(dec)
   if(prices.length<7)return []
   const avg=sum(prices)/BigInt(prices.length),high=prices.reduce((a,b)=>a>b?a:b)
   return [1n,2n,3n].map(step=>{
     const zone=mul((avg+high)/2n,one-dec(dip)*step/100n)
     return {id,avg,high,step,zone:zone<0n?0n:zone,dist:zone>0n?div(prices.at(-1)-zone,zone)*100n:null}
   })
 })
}
