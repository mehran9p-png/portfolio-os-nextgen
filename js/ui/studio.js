import {h,button,tool,icon,row,stack,between,select,when,today,n,num,pct,empty,panel,tone} from './dom.js'
import {units,money,age} from './financial.js'
import {dec,div,sum} from '../core/decimal.js'
import {exchange} from '../core/books.js'
import {ring,spark,chart} from './chart.js'
import {freshnessSummary} from '../services/analytics.js'
const groups=[
 ['wealth','پرتفوی',['home','accounts','ledger','wallet','activity']],
 ['markets','بازارها',['markets','stocks','opportunities','news']],
 ['planning','برنامه‌ریزی',['goals','budget','loans','treasury']],
 ['books','تحلیل و مدیریت',['report','balance','risk','bell','sources','settings']]
]
const palette={crypto:0,stock:1,gold:2,coin:2,melt:2,bank:3,cash:4,broker:5,fund:6,nft:7,defi:6,other:7}
const tokenClass={BTC:'gold',ETH:'stock',SOL:'bank',USDT:'crypto',USDC:'cash',GOLD18:'gold',EMAMI:'coin',BNB:'gold',TRX:'broker'}
export const color=(key,i=0)=>'c'+(palette[key]??palette[tokenClass[key]]??i%8)
export function art(k){
 const img=h('img','art '+k+'Art')
 img.alt='';img.loading=k==='hero'?'eager':'lazy';img.decoding='async'
 img.width=k==='hero'?1800:k==='texture'?880:400
 img.height=k==='hero'?600:k==='texture'?495:400
 img.src='./assets/art/'+k+'.webp'
 return img
}
export function chip(text,key){
 const s=String(text)
 return h('span','symbol '+color(key??s),h('b','mono',s.slice(0,2).toUpperCase()),h('bdi','',s))
}
export function shell(c,id,routes,go,menu,save){
 const [title]=routes[id],group=groups.find(g=>g[2].includes(id))
 const link=(key,short=false)=>{
   const b=button(short?routes[key][2]:routes[key][0],()=>go(key),'navlink '+(id===key?'current':''),key)
   b.title=routes[key][0];b.setAttribute('aria-label',routes[key][0])
   if(key===id)b.setAttribute('aria-current','page')
   return b
 }
 const rail=h('nav','rail',h('div','brand',icon('emblem'),h('strong','','پرتفوی من')),
   groups.map(([,label,keys])=>h('section','navgroup',h('small','',label),keys.map(key=>link(key)))))
 const bottom=h('nav','bottom',['home','ledger','accounts','wallet','balance'].map(k=>link(k,true)),button('بیشتر',menu,'navlink','more'))
 const intro=id==='home'?null:
   h('div','sectionhead',row(art(group[0]),stack(h('small','',group[1]),h('h1','',title))),
    h('div','subnav',group[2].filter(k=>k!==id).map(k=>button(routes[k][0],()=>go(k),'flat'))))
 return {rail,bottom,head:topbar(c,go,menu,save),intro}
}
export function topbar(c,go,menu,save){
 const f=c.f
 const fresh=freshnessSummary(c)
 const status=f.demo?h('span','demoLabel','داده‌های نمایشی'):
   button(fresh.label,()=>go('sources'),'statuspill desktop '+fresh.tone)
 const search=button(['جست‌وجو در بخش‌ها',h('kbd','','Ctrl K')],menu,'searchbtn','search')
 search.setAttribute('aria-label','جست‌وجو')
 const privacy=tool('پنهان‌سازی',f.settings.private?'hide':'eye',()=>save(d=>{d.settings.private=!d.settings.private}))
 privacy.setAttribute('aria-pressed',String(!!f.settings.private))
 return h('header','top',search,
   !c.pwa.online?h('span','offline warn','آفلاین'):null,
   c.pwa.promptEvent&&!c.pwa.installed?button('نصب برنامه',()=>c.installApp(),'statuspill desktop accent'):null,
   h('div','spacer'),select(units,f.settings.unit,x=>save(d=>{d.settings.unit=x}),'واحد'),
   tool('تغییر پوسته',f.settings.theme==='dark'?'sun':'moon',()=>save(d=>{d.settings.theme=d.settings.theme==='dark'?'light':'dark'})),
   privacy,tool('اعلان‌ها','bell',()=>go('bell')),
   h('div','mode',status,button(f.demo?'شروع شخصی':'نمایش نمونه',c.toggle,'switcher')))
}

export function welcome(c,entry){
 const start=!c.v.accounts.length
 const report=button('گزارش عملکرد',()=>c.go('report'),'reportLink','report')
 report.setAttribute('aria-label','گزارش عملکرد')
 return h('div','welcome',h('div','titleBlock',h('h1','','نمای کلی سبد'),h('span','date',icon('calendar'),when(today()))),
   h('div','quick',button(start?'افزودن حساب':'ثبت رویداد',()=>entry(c),'primary','plus'),
     report))
}

export function allocation(container,groups,gross){
 const data=Array.from(groups).sort((a,b)=>a[1].v>b[1].v?-1:1)
 if(!data.length){container.replaceChildren(empty('از بخش حساب‌ها شروع کنید.'));return}
 const parts=data.map(([label,g],i)=>{
    const pctValue=gross?div(g.v,gross)*100n:0n
    const code=i%8
    return {percent:Number(pctValue)/1e18,color:'var(--s'+code+')',code,pctValue,label,g}
 })
 const legend=h('div','allocLegend',parts.map(p=>h('div','allocItem c'+p.code,
   h('span','bullet'),p.label,pct(p.pctValue,'muted'))))
 const graphic=gross>0n&&parts.every(p=>p.percent>=0)?ring(parts,n(String(parts.length)),'گروه دارایی'):
   h('p','muted',gross===0n?'ارزش کل سبد صفر است.':'ارزش منفی در ترکیب سبد وجود دارد.')
 container.replaceChildren(graphic,legend)
}
export function hero(c,delta){
 const {v,f}=c
 const primary=money(c,v.net)
 const future=[...f.accounts,...f.assets].filter(a=>a.start>today())
 const incomplete=v.excluded.length||v.net==null||exchange(v.net,'USD',f.settings.unit,c.p)==null
 const equivalents=units.filter(([unit])=>unit!==f.settings.unit).map(([unit,label])=>
   num(exchange(v.net,'USD',unit,c.p),label,unit==='IRT'?0:2))
 const debt=v.loans.some(l=>l.usd==null)?null:sum(v.loans.map(l=>l.usd))
 const meta=[
   ...v.missing.map(m=>row(m.cached?'موجودی کهنه':'بدون قیمت',m.label,num(m.qty,m.ccy,18))),
   ...v.walletAges.filter(w=>w.stale||w.partial).map(w=>row(w.name,age(w.ts),w.stale?row('کهنه · خارج از جمع',w.partial?'برآورد ناقص':null,money(c,w.partial&&!w.subtotal?null:w.subtotal)):null))
 ]
 const detail=button('کیف پول‌ها',()=>c.go('wallet'),'walletLink','wallet')
 detail.title=v.walletAges.map(w=>w.name+' · '+age(w.ts)).join('، ')||'کیف پول‌ها'
 const change=money(c,delta,'USD',tone(delta))
 const metrics=h('div','daily',
   h('div','metric',h('small','','کل دارایی'),money(c,!v.items.length&&v.excluded.length?null:v.gross)),
   h('div','metric',h('small','','کل بدهی'),money(c,debt)),
   h('div','metric',h('small','','سود و زیان امروز'),change))
 metrics.lastChild.title='تغییر خالص دلاری پس از کسر جریان پول، به واحد انتخابی'
 return h('section','panel hero',art('hero'),
   h('div','herotext',
     h('div','heroMain',
       h('div','eyebrow','ثروت خالص'+(incomplete?' · ناقص':'')+(c.oldQuotes.length?' · نرخ کهنه':''),detail),
       h('div','big',primary),
       h('div','equivalents',equivalents[0],h('i'),equivalents[1])),
     metrics,
     meta.length?h('div','heroMeta',meta):null,
     future.length?button('حساب یا دارایی آینده · '+n(String(future.length)),()=>c.go('accounts'),'walletLink'):null))
}
export function attentionPanel(c,attentionItems){
 const sevLabel={high:'بحرانی',medium:'هشدار',low:'توجه'}
 const sevTone={high:'loss',medium:'warn',low:'muted'}
 const topCards=Array.from({length:3},(_,i)=>{
   const item=attentionItems[i]
   if(!item)return h('div','item attentionItem placeholder muted','مورد دیگری نیست')
   return h('div','item attentionItem',stack(
     between(h('span','badge '+(sevTone[item.severity]??'muted'),n(String(i+1),0)+' · '+(sevLabel[item.severity]??'توجه')),
       item.amountUsd!=null?money(c,item.amountUsd,'USD'):null),
     h('strong','',item.title),
     h('small','muted',item.rationale),
     button(item.actionLabel??'مشاهده',()=>c.go(item.route),'flat')))
 })
 return panel(12,null,between(h('h2','','اولویت‌های امروز'),button('مرکز اعلان‌ها',()=>c.go('bell'),'flat','bell')),
   h('div','priorities',topCards))
}

export function insights(c,returns){
 const v=c.v,g=c.f.goals[0]
 const progress=g&&v.net!=null?div(v.net,g.amount)*100n:null
 const movers=c.market.history.at(-1),prev=c.market.history.at(-2)
 const moves=Object.entries(movers?.prices??{}).flatMap(([k,x])=>{
   const y=prev?.prices[k]
   if(!x||!y||!dec(y))return []
   const change=div(dec(x)-dec(y),y)*100n
   return [{k,change,abs:change<0n?-change:change}]
 }).sort((a,b)=>a.abs>b.abs?-1:1).slice(0,5)
 const pl=[1,7,30].map((days,i)=>({date:['روز','هفته','ماه'][i],delta:exchange(returns(c,days),'USD',c.f.settings.unit,c.p)}))
 return [
 panel(12,'هدف مالی',g?stack(h('div','goal',ring([{percent:Number(progress??0n)/1e18,color:'var(--accent)'}],
    progress==null?'—':n(progress,1)+'٪','پیشرفت'),stack(h('strong','',g.name),money(c,g.amount),h('small','',when(g.date)))),
    button('همهٔ اهداف',()=>c.go('goals'),'flat')):button('اولین هدف را ثبت کنید',()=>c.go('goals'))),
 panel(5,'بیشترین تغییرات بازار',moves.length?moves.map(({k,change})=>h('div','item',between(chip(k,c.config.assets[k]?.class),spark(c.market.history.slice(-21).map(r=>({value:r.prices[k]}))),pct(change)))):empty('برای مقایسه، قیمت دو روز لازم است.')),
 panel(7,'سود و زیان بدون جریان خارجی',chart(pl,['delta'],false,'bars'),between(pl.map(p=>stack(p.date,num(p.delta,c.f.settings.unit,2,tone(p.delta))))))
 ]
}
