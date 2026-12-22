import {shell,topbar} from './ui/studio.js'
import {h,button,stack,panel,today,n,toast,modal,close,preferences,icon,searchKey} from './ui/dom.js'
import {units,age,now} from './ui/financial.js'
import {dec,fmt,mul,div} from './core/decimal.js'
import {home,report,balance,alertsView} from './views/wealth.js'
import {treasury,goals,opportunities,risk} from './views/planning.js'
import {accounts,ledger,stocks,loans,budget} from './views/books.js'
import {settings,sources,activity,wallets} from './views/control.js'
import {markets,news} from './views/markets.js'
import {value} from './core/books.js'
import {sample} from './services/sample.js'
import {check,timeseries} from './core/finance.js'
import {openDB,read,write,persist} from './services/db.js'

import {startProfile,commitProfile} from './services/profile.js'
import {lock} from './services/rpc.js'
import {updates,pwaState,triggerInstall} from './services/update.js'
import {maxAge} from './core/custody.js'
import {backupHealth} from './services/analytics.js'
import {loadWorkspace,saveWorkspace,demoWorkspace,normalizeWorkspace} from './services/workspace.js'
const app=document.querySelector('#app')
const routes={
 home:['خانه',home,'خانه'],ledger:['دفتر مالی',ledger,'دفتر'],accounts:['حساب‌ها و دارایی‌ها',accounts,'دارایی'],
 wallet:['کیف پول‌ها',wallets,'کیف'],balance:['بازتخصیص',balance,'تخصیص'],activity:['فعالیت شبکه‌ها',activity],
 stocks:['بورس تهران',stocks],loans:['وام و بدهی',loans],budget:['بودجه و اقساط',budget],treasury:['خزانه و نقدینگی',treasury],
 opportunities:['فرصت‌ها و رادار',opportunities],markets:['بازارها',markets],risk:['آزمایشگاه ریسک',risk],
 goals:['اهداف',goals],report:['گزارش عملکرد',report],news:['اخبار',news],bell:['هشدارها',alertsView],
 sources:['قیمت‌ها و منابع',sources],settings:['تنظیمات',settings]}
const go=k=>{close();location.hash=k}
const c={save,replace,toggle,go,refresh,backups,pwa:pwaState,
 saveExt:async fn=>{
   const next=normalizeWorkspace(structuredClone(c.ext??c.privateExt))
   fn(next)
   const clean=normalizeWorkspace(next)
   if(c.f?.demo){c.demoExt=clean;c.ext=clean}
   else{await saveWorkspace(c.db,clean);c.privateExt=clean;c.ext=clean}
   render()
 },
 installApp:()=>triggerInstall(()=>{if(c.live)render()}),
 recordEncryptedBackup:async()=>{
   if(c.f?.demo||!c.db)return
   const meta={encryptedAt:now()}
   await write(c.db,'backup-meta',meta)
   c.backupMeta=meta
   render()
 },
 undo:async()=>{
   if(c.f.demo){if(c.undoState){await replace(c.undoState);c.undoState=null}return}
   const [before]=c.state.history
   if(before)await replace(before.data)
   else toast('نسخهٔ قبلی وجود ندارد.')
 },extend:async()=>{}}
function backups(){
 if(c.f.demo)return toast('نسخه‌های محلی فقط در فضای شخصی در دسترس‌اند.')
 modal('نسخه‌های محلی',stack(c.state.history.map(s=>button(new Date(s.ts).toLocaleString('fa-IR'),async()=>{
  if(c.f.demo)return
  await replace(s.data);close()
 })),!c.state.history.length?'هنوز تغییری ثبت نشده است.':null))
}
async function replace(next){
 check(next)
 if(c.f.demo){c.undoState=c.f;c.demo.f=c.f=next
   const {theme,digits,unit}=next.settings
   try{localStorage.setItem('portfolio-v3-demo-display',JSON.stringify({theme,digits,unit}))}catch{}}
 else{
   if(next.demo)throw Error('demo')
   await commitProfile(c,next)
 }
 render()
}
async function save(fn){
 const f=structuredClone(c.f);fn(f)
 if(!f.since)f.since=today()
 f.since=[f.since,...f.entries.map(a=>a.date),...f.accounts.map(a=>a.start),...f.assets.map(a=>a.start)].sort()[0]
 await replace(f)
}
async function toggle(){
 lock(c)
 const personal=c.f.demo
 await write(c.db,'mode',personal?'private':'demo')
 c.f=personal?c.state.data:c.demo.f
 c.undoState=null
 if(location.hash==='#home'||!location.hash)render()
 else go('home')
 scrollTo(0,0)
}
async function get(path){
 try{
   const r=await fetch('./'+path,{cache:'no-cache',signal:AbortSignal.timeout(10000)})
   if(!r.ok)throw Error()
   return await r.json()
 }catch{return null}
}
let requestId=0
async function refresh(){
 const id=++requestId
 const [market,news,briefing]=await Promise.all(['market','news','briefing'].map(k=>get('data/'+k+'.json')))
 if(id!==requestId)return
 const recent=ts=>Date.parse(ts)<=Date.now()&&Date.now()-Date.parse(ts)<=72*3600000
 const filtered=(Array.isArray(news)?news:c.live?.news??[]).filter(n=>n&&recent(n.ts)&&Array.isArray(n.assets))
 const bullets=Array.isArray(briefing?.bullets)?briefing.bullets:c.live?.briefing.bullets??[]
 const usable=market?.quotes&&market.sources&&Array.isArray(market.history)
 c.live={
   market:usable?market:c.live?.market??{quotes:{},sources:{},history:[]},
   unavailable:!usable,news:filtered,
   briefing:{...briefing,bullets:bullets.filter(b=>Array.isArray(b?.urls)&&filtered.some(n=>n.title===b.text))}
 }
 render()
}
function compute(){
 const f=c.f,data=f.demo?c.demo:c.live
 preferences(f.settings);document.documentElement.dataset.digits=f.settings.digits
 const q={...data.market.quotes}
 for(const [id,quote] of Object.entries(data.market.tehran??{})){
   if(id==='TEDPIX'||f.assets.some(a=>a.id===id&&a.ccy==='IRT'&&!a.override))q[id]=quote
 }
 const prices=Object.fromEntries(Object.entries(q).map(([k,v])=>[k,v.value]))
 c.latest=w=>f.snaps.filter(s=>s.walletId===w.id).sort((a,b)=>b.ts.localeCompare(a.ts))[0]
 c.chainSymbols=new Set(f.wallets.filter(w=>w.enabled&&w.role!=='watch').flatMap(w=>
   (c.latest(w)?.tokens??[]).filter(t=>!t.hidden&&dec(t.qty)>0n).map(t=>t.symbol.toUpperCase())))
 c.overlap=f.assets.filter(a=>a.start<=today()&&c.chainSymbols.has(a.id))
 // Apply the selected exchange rate before valuing IRT accounts that track a USD quote.
 if(f.manual.fx)prices.fx=f.manual.fx.value
 c.walletPrices={...prices}
 const manual=new Map()
 for(const a of f.assets){
   if(a.override||!prices[a.id]){
     prices[a.id]=a.price;manual.set(a.id,a.priceDate)
   }else if(!f.demo&&a.ccy==='IRT'&&!['GOLD18','EMAMI'].includes(a.id)&&!data.market.tehran?.[a.id]){
     if(prices.fx)prices[a.id]=fmt(mul(prices[a.id],prices.fx))
     else{prices[a.id]=a.price;manual.set(a.id,a.priceDate)}
   }
 }
 for(const [id,v] of Object.entries(f.manual)){prices[id]=v.value;c.walletPrices[id]=v.value;manual.set(id,v.ts)}
 if(prices.fx&&prices.usdtIrt&&!f.manual.USDT)prices.USDT=fmt(div(prices.usdtIrt,prices.fx))
 if(prices.USDT)c.walletPrices.USDT=prices.USDT
 c.p=prices
 c.status=id=>{
   if(f.demo)return 'قیمت نمونه'
   if(manual.has(id))return 'دستی · '+(Date.now()-Date.parse(manual.get(id))>maxAge?'کهنه · ':'')+age(manual.get(id))
   if(!q[id])return 'ناموجود'
   const label=age(q[id].asOf)
   return q[id].stale&&!label.startsWith('کهنه')?'کهنه · '+label:label
 }
 c.stale=!f.demo&&(data.unavailable||!prices.fx||Object.entries(q).some(([id,v])=>!manual.has(id)&&(v.stale||Date.now()-Date.parse(v.asOf)>maxAge)))
 c.market={...data.market,news:data.news,briefing:data.briefing}
 c.history=data.market.history.map(r=>({...r,usdIrt:r.prices.fx,usdtIrt:r.prices.usdtIrt}))
 const clock=Date.now()
 c.v=value(f,prices,today(),undefined,clock,c.walletPrices)
 c.overlap=c.overlap.filter(a=>!c.v.assets.find(p=>p.id===a.id)?.linked)
 const used=new Set([...c.v.assets.filter(a=>!a.linked).map(a=>a.id),...c.v.items.map(i=>i.id),...c.chainSymbols])
 if([f.settings.unit,...c.v.items.map(i=>i.ccy),...c.v.loans.map(l=>l.ccy)].includes('IRT'))used.add('fx')
 if(f.settings.unit==='USDT'||c.v.items.some(i=>i.ccy==='USDT')){used.add('USDT');used.add('usdtIrt');used.add('fx')}
 c.oldQuotes=Object.keys(prices).filter(id=>used.has(id)&&!f.demo&&(manual.has(id)?clock-Date.parse(manual.get(id))>maxAge:q[id]?.stale||clock-Date.parse(q[id]?.asOf)>maxAge))
 c.stale=c.stale||c.oldQuotes.length>0
 for(const a of c.v.assets)if(!a.override&&!f.manual[a.id]&&q[a.id]?.previous)a.yesterday=q[a.id].previous
 c.points=timeseries(f,c.history,prices,today(),clock,c.walletPrices)
 c.market.history=c.history.map(r=>{
   const p={...r.prices};delete p.fx;delete p.usdtIrt
   for(const a of f.assets)if(a.ccy==='IRT'&&r.tehran?.[a.id])p[a.id]=r.tehran[a.id]
   for(const k of new Set(['GOLD18','EMAMI',...f.assets.filter(a=>a.ccy==='IRT'&&(f.demo||r.tehran?.[a.id])).map(a=>a.id)]))
     if(p[k]&&r.usdIrt)p[k]=fmt(div(p[k],r.usdIrt))
   return {...r,prices:p}
 })
 c.denom=f.settings.unit==='IRT'?'IRT':'USD'
 c.ids=Object.keys(prices).filter(k=>!['fx','usdtIrt'].includes(k))
 c.held=[...f.assets.map(a=>a.id),...c.chainSymbols]
 c.config={assets:Object.fromEntries(c.ids.map(id=>[id,{class:f.assets.find(a=>a.id===id)?.kind??
   (['GOLD18','EMAMI'].includes(id)?'gold':['USDT','USDC'].includes(id)?'stable':id==='TEDPIX'?'stock':'crypto')}]))}
 c.ext=f.demo?(c.demoExt??=demoWorkspace(today())):(c.privateExt??=normalizeWorkspace())
}
function menu(){
 if(document.querySelector('dialog').open)return
 const box=h('div','menuLinks'),search=h('input')
 search.type='search'
 search.placeholder='جست‌وجوی بخش‌ها'
 search.setAttribute('aria-label',search.placeholder)
 search.oninput=()=>{
   const matches=Object.entries(routes).filter(([,v])=>searchKey(v[0]).includes(searchKey(search.value)))
   box.replaceChildren(...matches.map(([k,v])=>button(v[0],()=>go(k),'flat',k)))
   if(!matches.length)box.append(h('p','muted','بخشی با این نام پیدا نشد.'))
 }
 search.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)box.querySelector('button')?.click()}
 search.oninput();modal('دسترسی سریع',stack(search,box));search.focus()
}
function attachScreenFilter(mainEl,viewId){
 if(mainEl.querySelector('input[type=search]'))return
 const input=h('input');input.type='search'
 input.placeholder='جست‌وجو در جدول‌های این صفحه'
 input.setAttribute('aria-label',input.placeholder)
 const count=h('small','muted')
 count.setAttribute('aria-live','polite')
 const bar=h('div','screenfilter',icon('search'),input,count)
 const apply=()=>{
   const tables=mainEl.querySelectorAll('.tablebox')
   bar.hidden=!tables.length&&!input.value
   for(const box of tables)box._setFilter?.(input.value)
   const label=input.value.trim()?n(String(tables.length),0)+' جدول فیلتر شد':''
   if(count.textContent!==label)count.textContent=label
 }
 input.oninput=apply
 const anchor=viewId==='home'?mainEl.querySelector('.breakdown'):null
 if(anchor)anchor.before(bar)
 else mainEl.firstElementChild.after(bar)
 apply()
 // Only new or removed tables need the current query. Ignore row, SVG and counter updates.
 const hasTable=node=>node.nodeType===1&&(node.matches('.tablebox')||node.querySelector('.tablebox'))
 new MutationObserver(changes=>{
   if(changes.some(m=>[...m.addedNodes,...m.removedNodes].some(hasTable)))apply()
 }).observe(mainEl,{childList:true,subtree:true})
}
function render(){
 try{
   compute()
   const id=Object.hasOwn(routes,location.hash.slice(1))?location.hash.slice(1):'home'
   const [title,view]=routes[id],f=c.f
   const {rail,bottom,head:header,intro}=shell(c,id,routes,go,menu,save)
   document.title=title+' | پرتفوی من'
   const bh=backupHealth(c.backupMeta)
   const hasData=f.accounts.length||f.assets.length||f.entries.length||f.wallets.length
   const backupNotice=!f.demo&&hasData&&bh.overdue?(bh.status==='missing'?
     'یادآوری پشتیبان · هنوز نسخهٔ پشتیبان رمزگذاری‌شده ثبت نشده است (تنظیمات).':
     'یادآوری هفتگی پشتیبان · '+n(String(bh.daysSince),0)+' روز از آخرین پشتیبان رمزگذاری‌شده گذشته است (تنظیمات).'):null
   const banners=[!f.demo&&c.live.unavailable?'دریافت قیمت‌ها ممکن نشد. آخرین داده‌های موجود نمایش داده می‌شود.':
     !f.demo&&c.stale&&!c.oldQuotes.length?'قیمت قدیمی یا ناقص · آخرین دریافت '+age(c.market.updated):null,
     backupNotice,
     !f.demo&&(Object.keys(f.manual).length||f.assets.some(a=>c.status(a.id).startsWith('دستی')))?'قیمت دستی فعال است · جزئیات در حساب‌ها و منابع':null,
     !f.demo&&f.wallets.some(w=>w.enabled&&c.latest(w)&&Date.now()-Date.parse(c.latest(w).ts)>129600000)?'موجودی قدیمی است. کیف را همگام کنید.':null,
     c.oldQuotes.length?'نرخ‌های قدیمی · '+c.oldQuotes.map(k=>({fx:'دلار',usdtIrt:'تتر'}[k]??k)+' '+c.status(k).replace('کهنه · ','')).join('، '):null,
     c.v.accounts.some(a=>a.cash<0n)?'هشدار · ماندهٔ نقد منفی است.':null,
     c.overlap.length?'نماد مشترک در کیف و ثبت دستی؛ هر دو در جمع هستند. اگر یک دارایی‌اند، ثبت تکراری را بررسی کنید · '+c.overlap.map(a=>a.id).join('، '):null,
     c.v.excluded.length?'جمع ناقص · موارد بدون قیمت یا موجودی حذف شده‌اند · '+c.v.excluded.join('، '):null,
     f.wallets.some(w=>w.enabled&&(w.failed||c.latest(w)?.missing.length))?'اطلاعات شبکه ناقص است. کیف پول را بررسی کنید.':null]
   const mainEl=h('main','',intro,
     view(c),h('footer','muted','پرتفوی شخصی · داده‌ها در این مرورگر ذخیره می‌شوند.'))
   mainEl.dataset.view=id
   attachScreenFilter(mainEl,id)
   const scroll=app.querySelector('.rail')?.scrollTop??0
   app.replaceChildren(rail,bottom,h('div','frame',header,id==='home'?null:banners.filter(Boolean).map(t=>h('div','strip',t)),mainEl))
   rail.scrollTop=scroll
   const active=rail.querySelector('.current')
   if(active.offsetTop<scroll||active.offsetTop+active.offsetHeight>scroll+rail.clientHeight)
     active.scrollIntoView({block:'nearest'})
 }catch(err){
   console.error('Render failed',err.name,err.message)
   app.replaceChildren(panel(12,'نمایش داده‌ها ممکن نشد',button('تلاش دوباره',refresh),button('خانه',()=>go('home')),button('واگرد',c.undo)))
 }
}
async function start(){
 try{
   c.db=await openDB()
   if(!await startProfile(c,render)){
     // The frozen recovery view predates mandatory encrypted downloads.
     const warning=app.querySelector('p.warn')
     if(warning)warning.textContent='دادهٔ محلی خوانده نشد. پیش از جایگزینی یک نسخه در مرورگر بایگانی می‌شود. دانلود دادهٔ خام نیاز به رمز دارد.'
     return
   }
   c.backupMeta=await read(c.db,'backup-meta')
   c.privateExt=await loadWorkspace(c.db)
   c.demoExt=demoWorkspace(today())
   c.demo=await sample(today())
   c.f=await read(c.db,'mode')==='private'?c.state.data:c.demo.f
   let display;try{display=localStorage.getItem('portfolio-v3-demo-display')}catch{}
   if(display)try{
     const {theme,digits,unit}=JSON.parse(display)
     if(units.some(([k])=>k===unit))c.demo.f.settings.unit=unit
     if(['dark','light'].includes(theme))c.demo.f.settings.theme=theme
     if(['fa','latin'].includes(digits))c.demo.f.settings.digits=digits
   }catch{}
   await refresh()
   setInterval(()=>{if(!c.f.demo&&!document.querySelector('dialog').open&&!document.querySelector('main input:focus,main input[type=search]:not(:placeholder-shown)')&&['','home','sources','news'].includes(location.hash.slice(1)))refresh().catch(()=>{})},900000)
   window.onhashchange=()=>{close();render();scrollTo(0,0)}
   window.onbeforeprint=()=>document.querySelectorAll('.printReport table').forEach(t=>t._print?.())
   window.onafterprint=()=>document.querySelectorAll('.printReport table').forEach(t=>t._restore?.())
   window.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();menu()}}
   persist()
   // Service worker state changes should never reset edits, searches or chart selections.
   updates(()=>{
     const header=app.querySelector('.top')
     if(header)header.replaceWith(topbar(c,go,menu,save))
   })
   window.addEventListener('pagehide',()=>lock(c))
 }catch{app.replaceChildren(button('تلاش دوباره',start))}
}
start()
