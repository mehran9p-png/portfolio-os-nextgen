import {dec,fmt,mul,div,sum,digits} from '../core/decimal.js'
import {dateAt,exchange,value} from '../core/books.js'
import {drawdown} from '../core/ledger.js'

const DAY_MS=86400000
const WEEK_MS=7*DAY_MS

// 1. Backup health (non-destructive, reads separate IndexedDB metadata)
export function backupHealth(meta,nowMs=Date.now()){
 const ts=meta?.encryptedAt
 if(!ts||!Number.isFinite(Date.parse(ts))){
   return {status:'missing',encryptedAt:null,daysSince:null,overdue:true}
 }
 const diff=Math.max(0,nowMs-Date.parse(ts))
 const daysSince=Math.floor(diff/DAY_MS)
 const overdue=diff>WEEK_MS
 return {status:overdue?'due':'ok',encryptedAt:ts,daysSince,overdue}
}

function buildPricesForDate(f,history,targetDate){
 const quotes=new Map((history??[]).map(r=>[r.date,r]))
 const last={}
 const dates=[...quotes.keys()].filter(d=>d<=targetDate).sort()
 if(!dates.includes(targetDate))dates.push(targetDate)
 let prices={},walletPrices={}
 for(const date of dates){
   const raw=quotes.get(date)
   prices={...raw?.prices,fx:raw?.usdIrt??raw?.prices?.fx}
   walletPrices={...raw?.prices}
   for(const [key,q] of Object.entries(f.manual??{}))if(q.ts?.slice(0,10)===date)walletPrices[key]=q.value
   // Convert USD quotes with the same dated FX rate used for the portfolio total.
   if(f.manual?.fx?.ts.slice(0,10)===date)prices.fx=f.manual.fx.value
   for(const a of f.assets??[]){
     if(a.override&&a.priceDate<=date)prices[a.id]=a.price
     else if(a.ccy==='IRT'&&raw?.tehran?.[a.id])prices[a.id]=raw.tehran[a.id]
     else if(!f.demo&&prices[a.id]&&a.ccy==='IRT'&&!['GOLD18','EMAMI'].includes(a.id))
       prices[a.id]=prices.fx?fmt(mul(prices[a.id],prices.fx)):null
   }
   for(const [k,q] of Object.entries(f.manual??{}))if(q.ts?.slice(0,10)===date)prices[k]=q.value
   for(const k of Object.keys(prices))if(prices[k])last[k]={v:prices[k],date}
   for(const [k,v] of Object.entries(last))if(!prices[k]&&dateAt(v.date,3)>=date)prices[k]=v.v
   for(const a of f.assets??[])if(!prices[a.id]&&a.start<=date&&a.priceDate<=date)prices[a.id]=a.price
   if(f.demo)for(const a of f.assets??[])if(!prices[a.id])prices[a.id]=a.price
 }
 if(prices.fx&&prices.usdtIrt&&!f.manual?.USDT)prices.USDT=fmt(div(prices.usdtIrt,prices.fx))
 if(prices.USDT)walletPrices.USDT=prices.USDT
 return {prices,walletPrices}
}

// 2. Daily insight breakdown: price effect, external flows, reconciled per-class P&L, alerts
export function dailyBreakdown(c){
 const pts=c.points??[]
 const curr=pts.at(-1),prev=pts.at(-2)
 const totalChange=curr&&prev&&curr.usd!=null&&prev.usd!=null?curr.usd-prev.usd:null
 const netFlow=curr&&curr.flow!=null?curr.flow:null
 const priceEffect=totalChange!=null&&netFlow!=null?totalChange-netFlow:null

 const histPrev=c.history?.at(-2)
 const byClass=new Map()
 const getEntry=(cls)=>{
   let entry=byClass.get(cls)
   if(!entry){
     entry={kind:cls,usd:0n,pnlUsd:0n,priced:0,missing:0,missingIds:[]}
     byClass.set(cls,entry)
   }
   return entry
 }
 let pricedCount=0,missingCount=0

 const hasFullProfile=Boolean(
   prev?.date&&
   Array.isArray(c.f?.accounts)&&
   Array.isArray(c.f?.assets)&&
   Array.isArray(c.f?.entries)&&
   Array.isArray(c.f?.wallets)&&
   Array.isArray(c.f?.loans)&&
   Array.isArray(c.f?.snaps)
 )

 if(hasFullProfile){
   // Record today's USD exposure per class first
   for(const item of c.v?.items??[]){
     getEntry(item.kind||'other').usd+=item.usd
   }
   // Evaluate opening (yesterday) holdings at yesterday vs today prices so intraday quantity
   // changes (deposits, withdrawals, buys, sells) are never miscounted as price profit.
   const {prices:prevPrices,walletPrices:prevWalletPrices}=buildPricesForDate(c.f,c.history,prev.date)
   const prevVal=value(c.f,prevPrices,prev.date,undefined,Date.parse(prev.date),prevWalletPrices)
   const prevSeen=new Set()

   for(const pItem of prevVal.items){
     prevSeen.add(pItem.id)
     const cls=pItem.kind||'other'
     const entry=getEntry(cls)
     let pnl=null

     if(['cash','bank','broker'].includes(pItem.kind)){
       if(pItem.ccy==='USD'){
         pnl=0n
       }else if(pItem.ccy==='USDT'){
         const pPrev=prevPrices.USDT,pNow=c.p?.USDT
         if(pPrev&&pNow&&dec(pPrev)>0n&&dec(pNow)>0n){
           pnl=dec(pNow)===dec(pPrev)?0n:div(mul(pItem.usd,pNow),pPrev)-pItem.usd
         }
       }else if(pItem.ccy==='IRT'){
         const fxPrev=prevPrices.fx,fxNow=c.p?.fx
         if(fxPrev&&fxNow&&dec(fxPrev)>0n&&dec(fxNow)>0n){
           pnl=dec(fxNow)===dec(fxPrev)?0n:div(mul(pItem.usd,fxPrev),fxNow)-pItem.usd
         }
       }
     }else{
       const isWalletToken=Boolean(pItem.wallet)
       const pPrev=isWalletToken?(prevWalletPrices[pItem.id]??prevWalletPrices[pItem.label]):prevPrices[pItem.id]
       const pNow=isWalletToken?(c.walletPrices?.[pItem.id]??c.walletPrices?.[pItem.label]??c.p?.[pItem.label]):c.p?.[pItem.id]
       if(pPrev&&pNow&&dec(pPrev)>0n&&dec(pNow)>0n){
         if(pItem.ccy==='IRT'){
           const fxPrev=prevPrices.fx,fxNow=c.p?.fx
           if(fxPrev&&fxNow&&dec(fxPrev)>0n&&dec(fxNow)>0n){
             const pPrevUsd=div(pPrev,fxPrev),pNowUsd=div(pNow,fxNow)
             if(pPrevUsd>0n&&pNowUsd>0n){
               pnl=pNowUsd===pPrevUsd?0n:div(mul(pItem.usd,pNowUsd),pPrevUsd)-pItem.usd
             }
           }
         }else{
           pnl=dec(pNow)===dec(pPrev)?0n:div(mul(pItem.usd,pNow),pPrev)-pItem.usd
         }
       }
     }

     if(pnl!=null){
       entry.pnlUsd+=pnl
       entry.priced++
       pricedCount++
     }else{
       entry.missing++
       entry.missingIds.push(pItem.label||pItem.id)
       missingCount++
     }
   }

   // Items opened today (not held yesterday) have 0 opening price P&L; deposits/buys are not profit
   for(const item of c.v?.items??[]){
     if(!prevSeen.has(item.id)){
       const entry=getEntry(item.kind||'other')
       entry.priced++
       pricedCount++
     }
   }
 }else{
   // Lightweight fallback when called with partial synthetic context without full profile
   for(const item of c.v?.items??[]){
     const entry=getEntry(item.kind||'other')
     entry.usd+=item.usd
     let prevUsd=null
     if(['cash','bank','broker'].includes(item.kind)){
       if(item.ccy==='USD')prevUsd=item.usd
       else if(item.ccy==='USDT'){
         const pNow=c.p?.USDT,pPrev=histPrev?.prices?.USDT??(histPrev?.usdIrt&&histPrev?.usdtIrt?fmt(div(histPrev.usdtIrt,histPrev.usdIrt)):null)
         if(pNow&&pPrev&&dec(pNow)>0n)prevUsd=dec(pNow)===dec(pPrev)?item.usd:div(mul(item.usd,pPrev),pNow)
       }else if(item.ccy==='IRT'){
         const fxNow=c.p?.fx,fxPrev=histPrev?.usdIrt??histPrev?.prices?.fx
         if(fxNow&&fxPrev&&dec(fxPrev)>0n)prevUsd=dec(fxNow)===dec(fxPrev)?item.usd:div(mul(item.usd,fxNow),fxPrev)
       }
     }else{
       const asset=c.v.assets?.find(a=>a.id===item.id&&!a.linked)
       const pNow=c.p?.[item.id]
       let pPrev=asset?.yesterday&&dec(asset.yesterday)>0n?asset.yesterday:null
       if(!pPrev&&histPrev){
         if(item.ccy==='IRT'&&histPrev.tehran?.[item.id])pPrev=histPrev.tehran[item.id]
         else if(histPrev.prices?.[item.id])pPrev=histPrev.prices[item.id]
       }
       if(pNow&&pPrev&&dec(pNow)>0n&&dec(pPrev)>0n){
         if(item.ccy==='IRT'){
           const fxNow=c.p?.fx,fxPrev=histPrev?.usdIrt??histPrev?.prices?.fx
           if(fxNow&&fxPrev&&dec(fxPrev)>0n){
             const pPrevUsd=div(pPrev,fxPrev),pNowUsd=div(pNow,fxNow)
             if(pNowUsd>0n)prevUsd=pNowUsd===pPrevUsd?item.usd:div(mul(item.usd,pPrevUsd),pNowUsd)
           }
         }else{
           prevUsd=dec(pNow)===dec(pPrev)?item.usd:div(mul(item.usd,pPrev),pNow)
         }
       }
     }
     if(prevUsd!=null){
       entry.pnlUsd+=item.usd-prevUsd
       entry.priced++
       pricedCount++
     }else{
       entry.missing++
       entry.missingIds.push(item.label||item.id)
       missingCount++
     }
   }
 }

 // Exact reconciliation: per-class P&L sum must equal priceEffect
 let sumClassPnl=sum([...byClass.values()].map(g=>g.pnlUsd))
 let residualUsd=0n
 if(priceEffect!=null&&sumClassPnl!==priceEffect){
   residualUsd=priceEffect-sumClassPnl
   byClass.set('intraday',{
     kind:'intraday',
     label:'تطبیق درون‌روزی، کارمزد و تبدیل',
     usd:0n,
     pnlUsd:residualUsd,
     priced:1,
     missing:0,
     missingIds:[],
     isResidual:true
   })
   sumClassPnl=priceEffect
 }

 const classesList=[...byClass.values()].sort((a,b)=>{
   if(a.isResidual!==b.isResidual)return a.isResidual?1:-1
   return b.usd>a.usd?1:b.usd<a.usd?-1:0
 })
 const stop=dec(c.f?.params?.stop??'20')
 const gross=c.v?.gross??0n
 const overConcentrated=(c.v?.items??[])
   .filter(i=>gross>0n&&div(i.usd,gross)*100n>stop)
   .map(i=>({id:i.id,label:i.label,weight:div(i.usd,gross)*100n}))
   .sort((a,b)=>b.weight>a.weight?1:-1)

 const todayStr=curr?.date??new Date().toISOString().slice(0,10)
 const nextWeek=dateAt(todayStr,7)
 const upcomingLoans=(c.v?.loans??[])
   .flatMap(l=>l.remaining.filter(r=>r.date<=nextWeek).map(r=>({loan:l.name,date:r.date,payment:r.payment,ccy:l.ccy,overdue:r.date<todayStr})))
   .sort((a,b)=>a.date.localeCompare(b.date))

 // Exact fees & gas in window (fromDate, toDate] so totalChange === netFlow + grossPriceEffectUsd - feesUsd
 const fees=periodFeesUsd(c,prev?.date,curr?.date)
 const grossPriceEffectUsd=priceEffect!=null&&fees.feesUsd!=null?priceEffect+fees.feesUsd:null

 return {
   fromDate:prev?.date??null,
   toDate:curr?.date??null,
   totalChange,
   netFlow,
   priceEffect,
   feesUsd:fees.feesUsd,
   feesIncomplete:fees.incomplete,
   feesMissingCount:fees.missingCount,
   grossPriceEffectUsd,
   residualUsd,
   sumClassPnl,
   reconciled:priceEffect!=null&&sumClassPnl===priceEffect,
   byClass:classesList,
   pricedCount,
   missingCount,
   overConcentrated,
   staleQuotes:[...(c.oldQuotes??[])],
   excluded:[...(c.v?.excluded??[])],
   upcomingLoans
 }
}

// Sum ledger fees, fee/gas entries, and unique outgoing wallet activity gas in window (fromDate, toDate]
export function periodFeesUsd(c,fromDate,toDate){
 if(!fromDate||!toDate||fromDate>=toDate)return {feesUsd:0n,incomplete:false,missingCount:0}
 let total=0n,incomplete=false,missingCount=0
 const accounts=c.v?.accounts??c.f?.accounts??[]
 const acctMap=new Map(accounts.map(a=>[a.id,a]))
 const add=(amt,ccy)=>{
   if(amt==null)return
   const d=dec(amt)
   if(d===0n)return
   const u=exchange(d,ccy,'USD',c.p??{})
   if(u==null){incomplete=true;missingCount++}
   else total+=u
 }
 for(const e of c.f?.entries??[]){
   if(e.chainOnly||!e.date||e.date<=fromDate||e.date>toDate)continue
   const a=acctMap.get(e.account)
   if(!a){incomplete=true;missingCount++;continue}
   add(e.fee,a.ccy)
   if(e.type==='fee'||e.type==='gas')add(mul(e.qty,e.price),a.ccy)
 }
 const seen=new Set()
 for(const w of (c.f?.wallets??[]).filter(w=>w.enabled&&w.role!=='watch')){
   const snap=c.latest?.(w)
   for(const t of snap?.activity??[]){
     const day=t.ts?.slice(0,10)
     const k=w.chain+':'+t.txHash
     if(!t.fee||seen.has(k)||!day||day<=fromDate||day>toDate||t.type==='in')continue
     seen.add(k)
     const q=c.p?.[t.feeAsset??t.assetId]
     if(q)total+=mul(t.fee,q)
     else{incomplete=true;missingCount++}
   }
 }
 return {feesUsd:incomplete?null:total,incomplete,missingCount}
}

// Multi-day reconciled decomposition (default 30 days): totalChange === netFlow + grossPriceEffectUsd - feesUsd
export function periodBreakdown(c,days=30){
 const pts=(c.points??[]).slice(-Math.max(2,days+1))
 if(pts.length<2){
   return {
     days,fromDate:null,toDate:null,hasGap:false,
     totalChange:null,netFlow:null,priceEffect:null,
     feesUsd:null,feesIncomplete:false,feesMissingCount:0,
     grossPriceEffectUsd:null,reconciled:false,attribution:[]
   }
 }
 const gap=pts.findLastIndex(r=>r.usd==null||r.flow==null)
 const cont=pts.slice(gap+1)
 if(cont.length<2){
   return {
     days,fromDate:null,toDate:null,hasGap:gap>=0,
     totalChange:null,netFlow:null,priceEffect:null,
     feesUsd:null,feesIncomplete:false,feesMissingCount:0,
     grossPriceEffectUsd:null,reconciled:false,attribution:[]
   }
 }
 const start=cont[0],end=cont.at(-1)
 const totalChange=end.usd-start.usd
 const netFlow=sum(cont.slice(1).map(p=>p.flow))
 const priceEffect=totalChange-netFlow
 const fees=periodFeesUsd(c,start.date,end.date)
 const grossPriceEffectUsd=fees.feesUsd!=null?priceEffect+fees.feesUsd:null
 const reconciled=fees.feesUsd!=null&&(netFlow+grossPriceEffectUsd-fees.feesUsd===totalChange)
 const actualDays=Math.max(1,Math.round((Date.parse(end.date)-Date.parse(start.date))/DAY_MS))
 const attr=performanceAttribution(c,actualDays)
 return {
   days:actualDays,
   fromDate:start.date,
   toDate:end.date,
   hasGap:gap>=0,
   startUsd:start.usd,
   endUsd:end.usd,
   totalChange,
   netFlow,
   priceEffect,
   feesUsd:fees.feesUsd,
   feesIncomplete:fees.incomplete,
   feesMissingCount:fees.missingCount,
   grossPriceEffectUsd,
   reconciled,
   portfolioTwr:attr.portfolioTwr,
   attribution:attr.attribution,
   benchmarks:attr.benchmarks
 }
}

export const monthlyBreakdown=c=>periodBreakdown(c,30)

// 3. Performance attribution by asset class + explicit residual reconciling to TWR + TEDPIX-only benchmark
export function performanceAttribution(c,days){
 const pts=(c.points??[]).slice(-days)
 const startDate=pts[0]?.date??null
 const endDate=pts.at(-1)?.date??null
 const hist=c.history??[]
 const findNearest=(targetDate)=>{
   if(!targetDate||!hist.length)return null
   const targetMs=Date.parse(targetDate)
   let best=null,bestGap=Infinity
   for(const r of hist){
     const gap=Math.abs(Date.parse(r.date)-targetMs)
     if(gap<=3*DAY_MS&&gap<bestGap){best=r;bestGap=gap}
   }
   return best
 }
 const startRow=findNearest(startDate)
 const endRow=findNearest(endDate)??hist.at(-1)??null

 // Portfolio TWR over continuous tail of selected period
 const gap=pts.findLastIndex(r=>r.usd==null||r.flow==null||r.twr==null)
 const cont=pts.slice(gap+1)
 const portfolioTwr=cont.length>=2&&cont[0].twr&&cont.at(-1).twr?div(cont.at(-1).twr-cont[0].twr,cont[0].twr)*100n:null
 const continuousRange=cont.length>=2?{from:cont[0].date,to:cont.at(-1).date,hasGap:gap>=0}:{from:null,to:null,hasGap:true}

 const byClass=new Map()
 let totalStartUsd=0n,pricedItems=0,missingItems=0
 for(const item of c.v?.items??[]){
   const cls=item.kind||'other'
   const group=byClass.get(cls)??{kind:cls,endUsd:0n,startUsd:0n,pnlUsd:0n,priced:0,missing:0,missingLabels:[]}
   group.endUsd+=item.usd
   let itemStartUsd=null
   if(startRow){
     if(['cash','bank','broker'].includes(item.kind)){
       if(item.ccy==='USD')itemStartUsd=item.usd
       else if(item.ccy==='IRT'){
         const fxNow=c.p?.fx,fxStart=startRow.usdIrt??startRow.prices?.fx
         if(fxNow&&fxStart&&dec(fxStart)>0n)itemStartUsd=div(mul(item.usd,fxNow),fxStart)
       }else if(item.ccy==='USDT'){
         const pNow=c.p?.USDT,pStart=startRow.prices?.USDT??(startRow.usdIrt&&startRow.usdtIrt?fmt(div(startRow.usdtIrt,startRow.usdIrt)):null)
         if(pNow&&pStart&&dec(pNow)>0n)itemStartUsd=div(mul(item.usd,pStart),pNow)
       }
     }else{
       const pNow=c.p?.[item.id]
       let pStart=null
       if(item.ccy==='IRT'&&startRow.tehran?.[item.id])pStart=startRow.tehran[item.id]
       else if(startRow.prices?.[item.id])pStart=startRow.prices[item.id]
       if(pNow&&pStart&&dec(pNow)>0n&&dec(pStart)>0n){
         if(item.ccy==='IRT'){
           const fxNow=c.p?.fx,fxStart=startRow.usdIrt??startRow.prices?.fx
           if(fxNow&&fxStart&&dec(fxStart)>0n){
             const pStartUsd=div(pStart,fxStart),pNowUsd=div(pNow,fxNow)
             if(pNowUsd>0n)itemStartUsd=div(mul(item.usd,pStartUsd),pNowUsd)
           }
         }else{
           itemStartUsd=div(mul(item.usd,pStart),pNow)
         }
       }
     }
   }
   if(itemStartUsd!=null&&itemStartUsd>0n){
     group.startUsd+=itemStartUsd
     group.pnlUsd+=item.usd-itemStartUsd
     group.priced++
     pricedItems++
     totalStartUsd+=itemStartUsd
   }else{
     group.missing++
     group.missingLabels.push(item.label||item.id)
     missingItems++
   }
   byClass.set(cls,group)
 }

 const attribution=[...byClass.values()].map(g=>({
   ...g,
   returnPct:g.startUsd>0n?div(g.pnlUsd,g.startUsd)*100n:null,
   contributionPct:totalStartUsd>0n&&g.priced>0?div(g.pnlUsd,totalStartUsd)*100n:null
 })).sort((a,b)=>b.endUsd>a.endUsd?1:b.endUsd<a.endUsd?-1:0)

 // Explicit residual so sum(class contributions) + residualPct === portfolioTwr exactly
 const sumContributionsPct=sum(attribution.filter(g=>g.contributionPct!=null).map(g=>g.contributionPct))
 const residualPct=portfolioTwr!=null?portfolioTwr-sumContributionsPct:null
 const reconciledTotalPct=portfolioTwr!=null?sumContributionsPct+residualPct:null

 // Single benchmark: existing TEDPIX only
 const benchDefs=[
   {id:'TEDPIX',label:'شاخص کل بورس (TEDPIX)',unit:'IRT',read:r=>r?.tehran?.TEDPIX??r?.prices?.TEDPIX}
 ]
 const benchmarks=benchDefs.map(b=>{
   const a=b.read(startRow),z=b.read(endRow)
   const pct=a&&z&&dec(a)>0n?div(dec(z)-dec(a),a)*100n:null
   return {id:b.id,label:b.label,unit:b.unit,from:startRow?.date??null,to:endRow?.date??null,returnPct:pct}
 })

 return {
   days,
   fromDate:startDate,
   toDate:endDate,
   historyRange:{from:startRow?.date??null,to:endRow?.date??null},
   portfolioTwr,
   continuousRange,
   totalStartUsd,
   pricedItems,
   missingItems,
   attribution,
   sumContributionsPct,
   residualPct,
   reconciledTotalPct,
   benchmarks
 }
}

// 4. CSV parser, column mapper, row-by-row validator (additive only, never deletes)
export const CSV_TARGETS=['id','date','type','account','to','asset','loan','qty','price','fee','category','note','ref']
const VALID_TYPES=new Set(['income','expense','buy','sell','transfer','borrow','payment','opening','dps','deposit','withdraw','fee','adjust','swap'])

export function parseRawCSV(text){
 const clean=String(text??'').replace(/^\ufeff/,'')
 const rows=[]
 let row=[],cell='',q=false
 for(let i=0;i<clean.length;i++){
   const ch=clean[i]
   if(q){
     if(ch==='"'&&clean[i+1]==='"'){cell+='"';i++}
     else if(ch==='"')q=false
     else cell+=ch
   }else if(ch==='"'){q=true}
   else if(ch===','){row.push(cell.trim());cell=''}
   else if(ch==='\n'||ch==='\r'){
     if(ch==='\r'&&clean[i+1]==='\n')i++
     row.push(cell.trim())
     if(row.some(x=>x!==''))rows.push(row)
     row=[];cell=''
   }else cell+=ch
 }
 row.push(cell.trim())
 if(row.some(x=>x!==''))rows.push(row)
 if(!rows.length)return {headers:[],rows:[]}
 return {headers:rows[0],rows:rows.slice(1)}
}

export function guessCSVMapping(headers){
 const map={}
 const lower=headers.map(h=>h.trim().toLowerCase())
 const aliases={
   id:['id','شناسه'],
   date:['date','تاریخ','تاریخ میلادی'],
   type:['type','نوع'],
   account:['account','حساب'],
   to:['to','مقصد','حساب مقصد'],
   asset:['asset','دارایی','نماد'],
   loan:['loan','وام'],
   qty:['qty','quantity','مقدار','تعداد'],
   price:['price','قیمت','قیمت واحد'],
   fee:['fee','کارمزد'],
   category:['category','دسته'],
   note:['note','توضیح','یادداشت'],
   ref:['ref','مرجع']
 }
 for(const target of CSV_TARGETS){
   const idx=lower.findIndex(h=>aliases[target].includes(h))
   map[target]=idx>=0?String(idx):''
 }
 return map
}

export function inspectCSVImport(parsed,mapping,context){
 const {existingIds=new Set(),accountIds=new Set(),assetIds=new Set(),loanIds=new Set(),todayStr=new Date().toISOString().slice(0,10)}=context
 const valid=[],duplicates=[],errors=[]
 const batchIds=new Set()
 const read=(cells,field)=>{
   const idx=mapping[field]
   if(idx===''||idx==null)return ''
   return (cells[Number(idx)]??'').trim()
 }
 parsed.rows.forEach((cells,idx)=>{
   const line=idx+2
   const errs=[]
   const id=read(cells,'id')||('csv-'+line+'-'+[read(cells,'date'),read(cells,'type'),read(cells,'account'),read(cells,'qty')].join('-'))
   if(existingIds.has(id)||batchIds.has(id)){
     duplicates.push({line,id,raw:cells.join(' , ')})
     return
   }
   const date=digits(read(cells,'date'))
   if(!/^\d{4}-\d\d-\d\d$/.test(date)||dateAt(date)!==date)errs.push('تاریخ نامعتبر (فرمت YYYY-MM-DD لازم است)')
   else if(date>todayStr)errs.push('تاریخ آینده مجاز نیست')
   const type=read(cells,'type')
   if(!VALID_TYPES.has(type))errs.push('نوع رویداد نامعتبر: '+(type||'خالی'))
   const account=read(cells,'account')
   if(!account)errs.push('شناسهٔ حساب خالی است')
   else if(accountIds.size&&!accountIds.has(account))errs.push('حساب در دفتر فعلی یافت نشد: '+account)
   const to=read(cells,'to')
   if(type==='transfer'&&(!to||(accountIds.size&&!accountIds.has(to))||to===account))errs.push('حساب مقصد انتقال نامعتبر است')
   const asset=read(cells,'asset')
   if(['buy','sell','opening','dps'].includes(type)&&(!asset||(assetIds.size&&!assetIds.has(asset))))errs.push('شناسهٔ دارایی نامعتبر است')
   const loan=read(cells,'loan')
   if(['borrow','payment'].includes(type)&&(!loan||(loanIds.size&&!loanIds.has(loan))))errs.push('شناسهٔ وام نامعتبر است')

   let qty='0',price='1',fee='0'
   try{
     const qRaw=digits(read(cells,'qty'))
     if(!qRaw)throw Error()
     if(dec(qRaw)<0n)throw Error()
     qty=fmt(qRaw)
   }catch{errs.push('مقدار/تعداد نامعتبر')}
   try{
     const pRaw=digits(read(cells,'price')||'1')
     if(dec(pRaw)<0n)throw Error()
     price=fmt(pRaw)
     if(type==='transfer'&&dec(price)!==dec('1'))errs.push('قیمت واحد انتقال نقدی باید ۱ باشد')
   }catch{errs.push('قیمت واحد نامعتبر')}
   try{
     const fRaw=digits(read(cells,'fee')||'0')
     if(dec(fRaw)<0n)throw Error()
     fee=fmt(fRaw)
   }catch{errs.push('کارمزد نامعتبر')}

   if(errs.length){
     errors.push({line,reasons:errs,raw:cells.join(' , ')})
     return
   }
   batchIds.add(id)
   const entry={id,date,type,account,qty,price,fee,category:read(cells,'category'),note:read(cells,'note')}
   if(to)entry.to=to
   if(asset)entry.asset=asset
   if(loan)entry.loan=loan
   const ref=read(cells,'ref')
   if(ref)entry.ref=ref
   valid.push({line,entry})
 })
 return {total:parsed.rows.length,valid,duplicates,errors}
}

// 5. Risk view summary: concentration (Top-1, Top-3, HHI), realized volatility, max drawdown
export function riskSummary(c){
 const items=c.v?.items??[],gross=c.v?.gross??0n
 const stop=dec(c.f?.params?.stop??'20')
 const weights=gross>0n?items.map(i=>({id:i.id,label:i.label,w:Number(div(i.usd,gross)*100n)/1e18})).sort((a,b)=>b.w-a.w):[]
 const top1=weights[0]??null
 const top3=weights.slice(0,3).reduce((s,x)=>s+x.w,0)
 const hhi=Math.round(weights.reduce((s,x)=>s+x.w*x.w,0))
 const hhiTier=weights.length===0?'ناموجود':hhi<1500?'متنوع':hhi<2500?'تمرکز متوسط':'تمرکز بالا'
 const breaches=weights.filter(x=>x.w>Number(stop)/1e18).length

 const pts=c.points??[]
 const gap=pts.findLastIndex(r=>r.usd==null||r.flow==null||r.twr==null)
 const cont=pts.slice(gap+1)
 const dd=cont.length>=2?drawdown(cont):{worst:0n,from:null,trough:null}

 // Realized annualized volatility from continuous TWR daily simple returns
 const rets=[]
 for(let i=1;i<cont.length;i++){
   const a=Number(fmt(cont[i-1].twr)),b=Number(fmt(cont[i].twr))
   if(a>0&&b>0)rets.push((b-a)/a)
 }
 let annualizedVol=null
 if(rets.length>=5){
   const mean=rets.reduce((s,x)=>s+x,0)/rets.length
   const variance=rets.reduce((s,x)=>s+(x-mean)**2,0)/(rets.length-1)
   annualizedVol=Math.sqrt(variance*365)*100
 }

 return {
   concentration:{count:weights.length,top1,top3:weights.length?top3:null,hhi:weights.length?hhi:null,tier:hhiTier,breaches,stopPct:Number(stop)/1e18},
   volatility:{annualizedPct:annualizedVol,observations:rets.length,from:cont[0]?.date??null,to:cont.at(-1)?.date??null,hasGap:gap>=0},
   drawdown:{worstPct:cont.length>=2?Number(fmt(dd.worst*100n)):null,from:dd.from,trough:dd.trough,rangeFrom:cont[0]?.date??null,rangeTo:cont.at(-1)?.date??null,hasGap:gap>=0}
 }
}

// 6. Readable price-freshness status helper
export function freshnessSummary(c){
 if(c.f?.demo)return {tone:'muted',label:'قیمت نمونه (نمایشی)'}
 if(c.oldQuotes?.length)return {tone:'warn',label:'نرخ کهنه ('+c.oldQuotes.length+')'}
 if(c.v?.excluded?.length)return {tone:'warn',label:'قیمت ناقص ('+c.v.excluded.length+')'}
 if(c.stale)return {tone:'warn',label:'قیمت قدیمی'}
 if(Object.keys(c.f?.manual??{}).length)return {tone:'accent',label:'تازه + دستی'}
 return {tone:'gain',label:'قیمت‌ها به‌روز'}
}
