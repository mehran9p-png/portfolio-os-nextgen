import {decrypt} from '../services/crypto.js'
import {chip} from '../ui/studio.js'
import {h,button,field,form,row,stack,between,grid,panel,num,pct,table,when,today,n,toast,modal,close,select,tone,bar,pills,empty,confirmAction} from '../ui/dom.js'
import {classes,units,editor,remove,opts,money,age,dateField,download,names,now} from '../ui/financial.js'
import {dec,fmt,mul,div,sum,digits} from '../core/decimal.js'
import {dateAt,jalali,month,exchange,schedule,xirr,orders,csv,parseCSV} from '../core/books.js'
import {budgetSpent,convertedSum,forecast,simulation,goalsAt,radar} from '../core/finance.js'
import {chart,spark} from '../ui/chart.js'
import {CSV_TARGETS,parseRawCSV,guessCSVMapping,inspectCSVImport} from '../services/analytics.js'

const note=['note','توضیح','text','',true]
function account(c,a){
 return editor(c,'accounts','حساب',[['name','نام'],['kind','گروه',Object.entries(classes).slice(0,3)],['ccy','واحد',units],
  ['initial','ماندهٔ اولیه','decimal','0'],['start','تاریخ شروع','date']],a)
}
function asset(c,a){
 const links=[['','مستقل · هر دو محاسبه شوند']]
 for(const w of c.f.wallets){
   const tokens=new Map(c.f.snaps.filter(s=>s.walletId===w.id).flatMap(s=>s.tokens.map(t=>[t.id,t])))
   for(const t of tokens.values())links.push([JSON.stringify([w.id,t.id]),w.name+' · '+t.symbol+' · '+t.id])
 }
 const f=editor(c,'assets','دارایی دستی',[['code','نماد یا شناسه','text',a?.id],['name','نام'],['kind','گروه',Object.entries(classes).slice(3)],
  ['ccy','واحد قیمت',units],['qty','تعداد اولیه','decimal','0'],['avg','میانگین خرید','decimal','0'],
  ['price','قیمت دستی','decimal'],['yesterday','قیمت دیروز','decimal','0'],['fee','درصد فروش','decimal','0.3'],
  ['sector','صنعت','text','',true],['expected','سود مورد انتظار هر سهم','decimal','0'],['start','تاریخ مالکیت','date'],
  ['priceDate','تاریخ قیمت','date'],['link','همان موجودی در کیف · فقط توکن کیف شمرده شود',links,a?.walletId?JSON.stringify([a.walletId,a.tokenId]):'',true],['override','اولویت قیمت دستی','checkbox',false]],a,v=>{
    if(v.link)[v.walletId,v.tokenId]=JSON.parse(v.link)
    else{delete v.walletId;delete v.tokenId}
    delete v.link
    v.id=v.code.trim().replaceAll('ي','ی').replaceAll('ك','ک').toUpperCase()
    if(c.market.tehran?.[v.id]&&v.ccy!=='IRT'&&!v.override)throw Error('currency')
    if(!a&&c.f.assets.some(x=>x.id===v.id)||!v.id||['USD','FX','USDTIRT','__PROTO__'].includes(v.id))throw Error()
    return v
  })
 if(a)f.elements.code.readOnly=true
 const quotes=c.market.tehran??{}
 if(!a&&Object.keys(quotes).length){
   const symbols=Object.keys(quotes).filter(k=>k!=='TEDPIX'&&!c.f.assets.some(x=>x.id===k)).sort((a,b)=>a.localeCompare(b,'fa'))
   const picker=select([['','انتخاب دستی'],...symbols],'',symbol=>{
     if(!symbol)return
     const q=quotes[symbol]
     for(const [k,v] of Object.entries({code:symbol,name:symbol,kind:'stock',ccy:'IRT',price:q.value,yesterday:q.previous??'0'}))
       f.elements.namedItem(k).value=v
     f.elements.override.checked=false
   },'فهرست بورس')
   f.prepend(h('label','wide','فهرست بورس · آخرین نرخ دریافتی به تومان',picker))
 }
 return f
}
export function accounts(c){
 const v=c.v
 const future=[...c.f.accounts.filter(a=>a.start>today()).map(a=>[a,'accounts',account]),
   ...c.f.assets.filter(a=>a.start>today()).map(a=>[a,'assets',asset])]
 return grid(future.length?panel(12,'ثبت‌های آینده · خارج از موجودی امروز',
   table(['نام','تاریخ شروع','مبلغ اولیه','عملیات'],future.map(([a,key,fn])=>[a.name,when(a.start),num(key==='accounts'?a.initial:mul(a.qty,a.price),a.ccy,6),
    row(button('ویرایش',()=>fn(c,a)),remove(c,key,a.id))]))):null,panel(12,null,between(h('h2','','حساب‌ها و قدرت خرید'),button('افزودن حساب',()=>account(c),'primary','plus')),
  table(['نام','گروه','ثبت اولیه','مانده','ارزش','عملیات'],v.accounts.map(a=>[a.name,classes[a.kind],when(a.start),
   num(a.cash,a.ccy,6),money(c,a.cash,a.ccy),row(button('ویرایش',()=>account(c,c.f.accounts.find(x=>x.id===a.id))),remove(c,'accounts',a.id))]),'برای ثبت درآمد یا معامله، ابتدا یک حساب ایجاد کنید.')),
 panel(12,null,between(h('h2','','دارایی‌های دستی'),button('افزودن دارایی',()=>asset(c),'primary','plus')),
 h('p','muted','نمادهای قیمت خودکار را از منابع بازار بردارید. برای یک موجودی مشترک، در ویرایش دارایی همان توکن کیف را انتخاب کنید. در حالت مستقل هر دو شمرده می‌شوند.'),
 table(['نماد','نام','تعداد','بهای خرید','قیمت','ارزش','سود محقق','سود باز پس از فروش','منبع','عملیات'],v.assets.map(a=>{
   const gross=mul(a.units,c.p[a.id]),pnl=gross-mul(gross,a.fee)/100n-a.cost
   return [chip(a.id,a.kind),a.name,num(a.units,'',18),money(c,a.cost,a.ccy),num(c.p[a.id],a.ccy,6),money(c,gross,a.ccy),
     money(c,a.realized,a.ccy),money(c,pnl,a.ccy,tone(pnl)),a.linked?'پیوند به کیف · ثبت دستی خارج از جمع':c.status(a.id),
     row(button('ویرایش',()=>asset(c,c.f.assets.find(x=>x.id===a.id))),remove(c,'assets',a.id))]
 }),'با افزودن دارایی، موجودی اولیه و قیمت آن را مشخص کنید.')))
}
export function entry(c,e={}){
 if(!c.v.accounts.length&&!e.chainOnly)return account(c)
 const options=Object.entries(names).slice(0,14)
 const f=editor(c,'entries',e.ref?'بررسی فعالیت زنجیره':'رویداد مالی',[
   ['type','نوع',options,e.type??'expense'],['account','حساب',e.chainOnly?[[e.account,'ثبت زنجیره‌ای بدون اثر مجدد']]:opts(c.v.accounts)],['qty','مقدار یا تعداد','decimal','1'],
   ['price','قیمت واحد در ارز حساب','decimal','1'],['fee','کارمزد','decimal','0'],['category','دسته','text','',true],
   ['to','حساب مقصد',[['','انتخاب'],...opts(c.v.accounts)],'',true],['asset','دارایی',[['','انتخاب'],...opts(c.v.assets)],'',true],
   ['loan','وام',[['','انتخاب'],...opts(c.f.loans)],'',true],['date','تاریخ شمسی','date'],note],e,v=>{
    if(v.date>today()||!v.id)throw Error()
    if(v.ref&&c.f.entries.some(x=>x.id!==v.id&&x.ref===v.ref))throw Error()
    return v
   })
 const update=()=>{
   const t=f.elements.type.value
   for(const [k,allowed] of Object.entries({to:['transfer'],asset:['buy','sell','opening','dps'],loan:['borrow','payment']}))
    f.elements[k].parentElement.hidden=!allowed.includes(t)
   f.elements.price.readOnly=t==='transfer'&&!e.chainOnly
   if(f.elements.price.readOnly)f.elements.price.value='1'
   if(t==='payment'){
     const l=c.v.loans.find(x=>x.id===f.elements.loan.value)
     if(l?.remaining.length){f.elements.qty.value=fmt(l.remaining[0].payment);f.elements.price.value='1'}
   }
 }
 f.elements.type.onchange=f.elements.loan.onchange=update;update()
}
function csvImportPanel(c){
 const fieldLabels={id:'شناسه (id)',date:'تاریخ (date)',type:'نوع (type)',account:'حساب (account)',to:'مقصد (to)',asset:'دارایی (asset)',loan:'وام (loan)',qty:'مقدار (qty)',price:'قیمت (price)',fee:'کارمزد (fee)',category:'دسته (category)',note:'توضیح (note)',ref:'مرجع (ref)'}
 if(c.f.settings.private)return panel(12,'ورود CSV','برای دیدن پیش‌نمایش دفتر، پنهان‌سازی را خاموش کنید.')
 const input=h('input');input.type='file';input.accept='.csv,text/csv,.json,application/json';input.setAttribute('aria-label','انتخاب فایل CSV')
 const workspace=stack()
 let parsed=null,mapping={}

 function renderPreview(){
   if(!parsed||!parsed.headers.length){workspace.replaceChildren();return}
   const headerOpts=[['','— بدون نگاشت —'],...parsed.headers.map((hd,i)=>[String(i),hd||'ستون '+(i+1)])]
   const mapGrid=h('div','csvMapGrid',CSV_TARGETS.map(k=>
     h('label','',fieldLabels[k],select(headerOpts,mapping[k]??'',v=>{mapping[k]=v;renderPreview()},fieldLabels[k]))
   ))
   const report=inspectCSVImport(parsed,mapping,{
     existingIds:new Set(c.f.entries.map(e=>e.id)),
     accountIds:new Set(c.f.accounts.map(a=>a.id)),
     assetIds:new Set(c.f.assets.map(a=>a.id)),
     loanIds:new Set(c.f.loans.map(l=>l.id)),
     todayStr:today()
   })
   const summaryBar=h('div','kpiStrip',
     h('div','kpiCard',h('small','','کل ردیف‌ها'),h('strong','',n(String(report.total),0))),
     h('div','kpiCard',h('small','','معتبر و آمادهٔ ورود'),h('strong','gain',n(String(report.valid.length),0))),
     h('div','kpiCard',h('small','','تکراری (رد شده)'),h('strong','muted',n(String(report.duplicates.length),0))),
     h('div','kpiCard',h('small','','دارای خطا'),h('strong',report.errors.length?'loss':'muted',n(String(report.errors.length),0))))
   const importBtn=button('افزودن '+n(String(report.valid.length),0)+' ردیف معتبر به دفتر',async()=>{
     if(!report.valid.length)return
     await c.save(f=>{
       const seen=new Set(f.entries.map(e=>e.id))
       for(const {entry:item} of report.valid){
         if(!seen.has(item.id)){seen.add(item.id);f.entries.push(item)}
       }
     })
     parsed=null;input.value='';workspace.replaceChildren()
     toast(n(String(report.valid.length),0)+' رویداد افزوده شد. برای بازگشت از «واگرد» استفاده کنید.')
   },'primary')
   importBtn.disabled=report.valid.length===0
   const cancelBtn=button('پاک‌کردن پیش‌نمایش',()=>{parsed=null;input.value='';workspace.replaceChildren()},'flat')

   workspace.replaceChildren(
     h('small','muted','ورود CSV فقط ردیف‌های معتبر و جدید را اضافه می‌کند، هیچ دادهٔ قبلی را حذف نمی‌کند و با «واگرد» قابل بازگشت است.'),
     h('h3','','نگاشت ستون‌ها'),
     mapGrid,
     summaryBar,
     row(importBtn,cancelBtn),
     report.valid.length?stack(h('h3','','پیش‌نمایش ردیف‌های معتبر'),
       table(['ردیف','تاریخ','نوع','حساب','مقدار','قیمت','کارمزد','توضیح'],report.valid.slice(0,20).map(({line,entry:e})=>[
         n(String(line),0),when(e.date),names[e.type]??e.type,e.account,num(e.qty,'',8),num(e.price,'',8),num(e.fee,'',8),e.note||'—'
       ]))):null,
     report.errors.length?stack(h('h3','loss','گزارش خطای ردیف‌به‌ردیف'),
       table(['ردیف','علت خطا','دادهٔ خام'],report.errors.map(er=>[
         n(String(er.line),0),er.reasons.join(' · '),er.raw.slice(0,90)
       ]))):null)
 }

 input.onchange=async()=>{
   const file=input.files?.[0]
   if(!file){parsed=null;workspace.replaceChildren();return}
   try{
     workspace.replaceChildren()
     const text=await file.text()
     const preview=content=>{
       parsed=parseRawCSV(content)
       if(!parsed.headers.length){toast('فایل CSV خالی است.');return}
       mapping=guessCSVMapping(parsed.headers)
       renderPreview()
     }
     if(!text.trimStart().startsWith('{'))return preview(text)
     modal('باز کردن دفتر رمزدار',form([field('secret','رمز فایل','','password',true)],async(v,el)=>{
       const data=await decrypt(JSON.parse(text),v.secret)
       if(data?.name!=='ledger.csv'||typeof data.content!=='string')throw Error('backup')
       preview(data.content);el.reset();close()
     },'باز کردن دفتر'))
   }catch{toast('خواندن فایل CSV ممکن نشد.')}
 }
 return panel(12,'ورود CSV با پیش‌نمایش، نگاشت ستون و گزارش خطا',stack(
   h('label','','انتخاب فایل CSV یا دفتر رمزدار برای بررسی پیش از ثبت',input),
   workspace))
}
export function ledger(c){
 return grid(panel(12,null,between(h('h2','','دفتر یکپارچه'),row(button('ثبت رویداد',()=>entry(c),'primary','plus'),
   button('واگرد',c.undo),button('خروجی CSV رمزدار',()=>download('ledger.csv','\ufeff'+csv(c.f.entries))))),
   new Set(c.f.entries.map(e=>e.date)).size<c.f.entries.length?h('p','warn','هشدار ترتیب هم‌روز · محاسبه به ترتیب ثبت است. فهرست زیر ثبت‌های تازه‌تر را ابتدا نشان می‌دهد.'):null,
   h('p','muted','قیمت واحد برای مبلغ نقدی یک است. خرید و فروش باید با ارز حساب یکسان باشد. مبلغ قسط از برنامهٔ وام پر می‌شود.'),
   table(['تاریخ','نوع','حساب','دسته','مقدار','قیمت واحد','کارمزد','توضیح','عملیات'],[...c.f.entries].reverse().sort((a,b)=>b.date.localeCompare(a.date)).map(e=>{
     const a=c.f.accounts.find(x=>x.id===e.account)??{name:'زنجیره · بدون اثر مجدد',ccy:e.category}
     return [when(e.date),names[e.type],a.name,e.category,num(e.qty,'',18),num(e.price,a.ccy,8),money(c,e.fee,a.ccy),e.note,
       row(button('ویرایش',()=>entry(c,e)),remove(c,'entries',e.id))]
   }))),
   csvImportPanel(c))
}
export function stocks(c){
 const rows=c.v.assets.filter(a=>['stock','fund'].includes(a.kind)),total=sum(rows.map(a=>mul(a.units,c.p[a.id])))
 const sectors={}
 const body=rows.map(a=>{
   const price=dec(c.p[a.id]),v=mul(a.units,price),change=dec(a.yesterday)?div(price-dec(a.yesterday),a.yesterday)*100n:null
   const pnl=v-mul(v,a.fee)/100n-a.cost+a.realized+a.dps
   const k=a.sector||'سایر';sectors[k]=(sectors[k]??0n)+v
   return [chip(a.id,a.kind),spark(c.market.history.slice(-30).map(r=>({value:r.prices[a.id]}))),num(a.units),money(c,a.units?div(a.cost,a.units):0n,a.ccy),money(c,price,a.ccy),pct(change),
     money(c,pnl,a.ccy,tone(pnl)),pct(total?div(v,total)*100n:null,'muted'),money(c,a.dps,a.ccy),money(c,mul(a.units,a.expected),a.ccy),c.status(a.id)]
 })
 return grid(panel(12,'بورس تهران و صندوق‌ها',row(button('افزودن نماد',()=>asset(c)),h('span','warn',c.f.demo?'نمونه':c.market.sources.TSETMC?.ok?'آخرین معامله · تاریخ نمایش‌داده‌شده زمان دریافت است.':'بورس در دسترس نیست · آخرین قیمت یا نرخ دستی'),
   'شاخص کل',num(c.p.TEDPIX),c.status('TEDPIX')),table(['نماد','روند دلار','تعداد','میانگین','قیمت','روزانه','سود خالص با سود نقدی','وزن','سود دریافت‌شده','سود مورد انتظار','منبع'],body,
   'یک نماد سهام یا صندوق در دارایی‌ها وارد کنید.')),
   panel(5,'سهم صنایع',Object.entries(sectors).map(([k,v])=>stack(between(k,pct(total?div(v,total)*100n:null,'muted')),bar(total?div(v,total)*100n:0n)))),
   panel(7,'نقشهٔ بازده روزانه',row(rows.map(a=>{
     const d=dec(a.yesterday)?div(dec(c.p[a.id])-dec(a.yesterday),a.yesterday)*100n:null
     return h('div','tile '+tone(d)+(d!=null&&(d>dec('2')||d<dec('-2'))?' strong':''),a.id,pct(d))
   }))))
}
export function loans(c){
 const add=l=>editor(c,'loans','مشخصات وام',[['name','نام'],['amount','اصل وام','decimal'],['ccy','واحد',units],
   ['rate','نرخ اسمی سالانه تقسیم بر ۱۲ · سقف سالانه ۱۰۰٪','decimal','18'],['count','تعداد اقساط','number',12],['paid','تعداد پرداخت قبل از دفتر','number',0],
   ['asset','خرید با وام',[['','ندارد'],...opts(c.v.assets)],'',true],['units','تعداد خریداری‌شده','decimal','0'],
   ['first','اولین سررسید','date'],['start','تاریخ دریافت','date']],l,v=>{
     if(!Number.isInteger(v.paid)||v.paid<0||v.paid>v.count)throw Error()
     return v
   })
 return grid(panel(12,null,between('برای واریز اصل وام، دریافت وام را در دفتر ثبت کنید.',button('افزودن وام',()=>add(),'primary'))),
  c.v.loans.map(l=>{
   const cash=convertedSum(c.v.accounts.map(a=>exchange(a.cash,a.ccy,l.ccy,c.p)))
   const asset=c.v.assets.find(a=>a.id===l.asset)
   const purchase=asset?exchange(mul(l.units,c.p[asset.id]),asset.ccy,l.ccy,c.p):null
   const out=h('div'),due=sum(l.remaining.map(a=>a.payment))
   const f=form([field('amount','مبلغ تسویهٔ پیشنهادی',fmt(l.balance),'decimal')],v=>{
     out.replaceChildren(row('صرفه‌جویی اسمی',money(c,due-dec(v.amount),l.ccy),'ماندهٔ نقد',money(c,cash==null?null:cash-dec(v.amount),l.ccy)))
   },'شبیه‌سازی تسویه')
   return panel(12,l.name,stack(row('اصل',money(c,l.amount,l.ccy),'ماندهٔ اصل',money(c,l.balance,l.ccy),'اقساط با سود',money(c,due,l.ccy),
     'پرداخت‌شده',n(String(l.done)),'پوشش نقدی به قسط',cash==null?'ناموجود':l.remaining.length&&l.remaining[0].payment?num(div(cash,l.remaining[0].payment),'',0):'—'),
     row('ارزش خرید',money(c,purchase,l.ccy),'اختلاف با بدهی',money(c,purchase==null?null:purchase-l.balance,l.ccy),
       button('ویرایش',()=>add(c.f.loans.find(x=>x.id===l.id))),remove(c,'loans',l.id)),
     f,out,table(['سررسید','اصل','بهره','قسط','مانده','وضعیت'],l.all.map((r,i)=>[when(r.date),money(c,r.principal,l.ccy),
       money(c,r.interest,l.ccy),money(c,r.payment,l.ccy),money(c,r.balance,l.ccy),i<l.done?'پرداخت شد':
       i===l.done?button('ثبت قسط',()=>entry(c,{type:'payment',loan:l.id,qty:fmt(r.payment),account:c.f.accounts.find(a=>a.ccy===l.ccy)?.id})):'در انتظار']))))
  }))
}
export function budget(c){
 const hrows=forecast(c.f,c.v,c.p,today()),key=jalali(today()).slice(0,7)
 const due=c.v.loans.flatMap(l=>l.remaining.map(a=>[a.date,l.name,money(c,a.payment,l.ccy)])).sort((a,b)=>a[0].localeCompare(b[0]))
 return grid(panel(6,'بودجهٔ ماه جاری',button('بودجهٔ جدید',()=>editor(c,'budgets','بودجه',[['category','دسته'],['amount','سقف تومان','decimal']])),
   table(['دسته','بودجه','خرج','مانده',''],c.f.budgets.map(b=>{
     const spent=budgetSpent(c.f,key,b.category,c.p)
     return [b.category,money(c,b.amount,'IRT'),money(c,spent,'IRT'),money(c,spent==null?null:dec(b.amount)-spent,'IRT'),remove(c,'budgets',b.id)]
   }),'برای یک دسته سقف ماهانه تعیین کنید.')),
   panel(6,'تکرار ماهانه',button('افزودن تکرار',()=>editor(c,'recurring','جریان تکراری',[['category','عنوان'],['type','نوع',[['income','درآمد'],['expense','هزینه']]],
     ['amount','مبلغ','decimal'],['ccy','ارز',units],['start','شروع','date'],['end','پایان اختیاری','optionalDate','',true]])),
    table(['عنوان','نوع','مبلغ','پایان',''],c.f.recurring.map(r=>[r.category,names[r.type],money(c,r.amount,r.ccy),r.end?when(r.end):'بدون پایان',remove(c,'recurring',r.id)]),'یک درآمد یا هزینهٔ ماهانه تعریف کنید.')),
   panel(7,'پیش‌بینی دوازده ماه شمسی',chart(hrows,['delta']),table(['ماه','درآمد','هزینه و قسط','از آن معوق','خالص'],hrows.map(r=>[r.date.replace(/\d/g,ch=>n(ch)),money(c,r.income),money(c,r.expense),r.late?row('معوق',money(c,r.overdue)):'—',money(c,r.delta)]))),
   panel(5,'تقویم اقساط',table(['زمان','وام','مبلغ'],due.map(([d,...r])=>[when(d),...r]),'برای نمایش سررسیدها وام ثبت کنید.')))
}
