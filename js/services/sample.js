import {fresh} from '../core/finance.js'
import {dateAt,month} from '../core/books.js'
import {fmt,dec} from '../core/decimal.js'
import {demo} from './market.js'

export async function sample(today){
 const old=await demo(),f=fresh(),since=dateAt(today,-365),now=new Date().toISOString()
 f.demo=true;f.since=since;f.settings.unit='USD'
 f.accounts=[['bank','بانک روزمره','bank','IRT','345000000'],['cash','ذخیرهٔ دلاری','cash','USD','2500'],
  ['broker','قدرت خرید کارگزاری','broker','IRT','80000000'],['tether','تتر نقدی','cash','USDT','1450']]
  .map(([id,name,kind,ccy,initial])=>({id,name,kind,ccy,initial,start:since}))
 f.assets=[['BTC','بیت‌کوین','crypto','0.16','49000','64000','61000','USD',''],
   ['SOL','سولانا','crypto','24','125','150','145','USD',''],
   ['GOLD18','طلای ۱۸ عیار','gold','35','4300000','5100000','5000000','IRT',''],
   ['EMAMI','سکه امامی','coin','2','41000000','54000000','53000000','IRT',''],
   ['فولاد','فولاد','stock','18000','420','518','492','IRT','فلزات'],
   ['وبملت','وبملت','stock','35000','241','310','327','IRT','بانک'],
   ['لوتوس','صندوق طلا','fund','4000','6200','7900','7810','IRT','طلا']]
   .map(([id,name,kind,qty,avg,price,yesterday,ccy,sector])=>({id,name,kind,qty,avg,price,yesterday,ccy,sector,fee:'0.3',
    expected:kind==='stock'?'32':'0',priceDate:since,start:since}))
 f.loans=[{id:'home',name:'وام خرید طلا',amount:'120000000',paid:4,rate:'18',count:24,first:month(dateAt(today,-121),0),
   start:since,ccy:'IRT',asset:'GOLD18',units:'25'}]
 f.entries=[['income','43000000','حقوق',-6],['expense','9800000','خانه',-4],['dps','720000','سود سهام',-3],
  ['expense','3500000','خوراک',-2],['deposit','32000000','پس‌انداز',-50],['fee','145000','خدمات',-1]]
  .map(([type,qty,category,i])=>({id:crypto.randomUUID(),date:dateAt(today,i),qty,category,type,price:'1',fee:'0',account:'bank',asset:'فولاد'}))
 f.budgets=[{id:'b1',category:'خانه',amount:'18000000'},{id:'b2',category:'خوراک',amount:'8500000'}]
 f.recurring=[{id:'r1',type:'income',category:'حقوق',amount:'43000000',ccy:'IRT',start:today},
   {id:'r2',type:'expense',category:'اجاره',amount:'16000000',ccy:'IRT',start:today}]
 f.goals=[{id:'g1',name:'استقلال مالی',amount:'100000',date:month(today,96)}]
 f.opportunities=[['سپردهٔ نمونه','22','85','90'],['صندوق طلا','34','58','77'],['رشد سهام','40','40','64']]
  .map(([name,income,safety,liquidity])=>({name,income,safety,liquidity,id:crypto.randomUUID()}))
 f.wallets=old.user.wallets.map(w=>({...w,name:w.label,chain:'1'}))
 f.snaps=old.user.snapshots.map(s=>({...s,missing:[],tokens:[...s.tokens,{id:'ad',symbol:'claim.example',qty:'20',price:null,hidden:true}]}))
 f.snaps.unshift({...f.snaps[0],id:'initial',ts:since+'T00:00:00Z',activity:[]})
 const initial=f.snaps.find(s=>s.walletId==='mine'&&s.activity.length)
 if(initial){
   const t=initial.activity[0]
   f.entries.push({id:'reviewed',ts:t.ts,date:today,account:'mine',type:'deposit',category:'ETH',chainOnly:true,
    direction:'in',ref:'1:'+t.txHash+':0',price:'1',qty:t.qty,fee:'0',note:'واریز تأییدشدهٔ نمونه'})
 }
 f.rules=[{id:'a',asset:'BTC',amount:'30000',side:'up'}]
 f.targets={BTC:'30',SOL:'15',bank:'10',cash:'10',GOLD18:'15',EMAMI:'10',tether:'5','فولاد':'5'}
 const history=old.history.map((r,i)=>{
   const p={...r.prices,fx:r.usdIrt,usdtIrt:fmt(dec(r.usdIrt)*101n/100n)}
   for(const a of f.assets.filter(a=>a.ccy==='IRT'))p[a.id]=fmt(dec(a.price)*BigInt(7500+i*7+(i*37%100))/10000n)
   return {date:r.date,prices:p}
 })
 const quotes=Object.fromEntries(Object.entries(history.at(-1).prices).map(([k,value])=>[k,{value,source:'نمونه',asOf:now,stale:false}]))
 return {f,market:{quotes,history,sources:{'نمونه':{success:now,ok:true,keys:Object.keys(quotes)}}},news:old.news,briefing:old.briefing}
}
