import {chip} from '../ui/studio.js'
import {icon,searchKey} from '../ui/dom.js'
import {h,button,field,form,row,stack,between,grid,panel,num,pct,table,when,today,n,toast,modal,close,select,tone,bar,pills,empty,confirmAction} from '../ui/dom.js'
import {classes,units,editor,remove,opts,money,age,dateField,download,names,now} from '../ui/financial.js'
import {dec,fmt,mul,div,sum,digits} from '../core/decimal.js'
import {dateAt,jalali,month,exchange,schedule,xirr,orders,csv,parseCSV} from '../core/books.js'
import {forecast,simulation,goalsAt,radar} from '../core/finance.js'
import {chart,spark} from '../ui/chart.js'

import {vaultQuote,sharePrice} from '../services/valuation.js'
import {chains,normalize,scan,solanaDetails} from '../services/networks.js'
import {restoreForm} from '../services/profile.js'
import {maxAge,tokenQuote} from '../core/custody.js'
import {rpcURL,lock,unlock,sender} from '../services/rpc.js'
import {encrypt,decrypt,strong,strength} from '../services/crypto.js'
import {check} from '../core/finance.js'
import {entry} from './books.js'
import {changes} from '../core/wallet.js'
import {backupHealth,freshnessSummary} from '../services/analytics.js'
import {dataQualityAudit} from '../services/quality.js'
import {serializeWorkspace,parseWorkspace} from '../services/workspace.js'
export function walletForm(c,r){
 const form=editor(c,'wallets','کیف عمومی',[['name','برچسب'],['chain','شبکه',[...Object.entries(chains).map(([k,a])=>[k,a[0]]),['custom','شبکهٔ دلخواه']],r?.chain??'1'],
  ['address','نشانی عمومی'],['role','مالکیت',[['watch','نظارتی'],['mine','شخصی'],['exchange','صرافی']]],
  ['network','شناسهٔ شبکهٔ دلخواه','text','',true],['symbol','نماد ارز بومی','text','',true],
  ['rpc','نشانی RPC دلخواه','text','',true],['enabled','فعال','checkbox',true]],r,v=>{
    if(v.chain==='custom'){
      if(!/^[1-9]\d*$/.test(v.network)||!v.symbol||!v.rpc)throw Error()
      v.chain=v.network
    }
    if(v.rpc)rpcURL(v.rpc)
    v.address=normalize(v.chain,v.address.trim())
    return v
  })
 form.elements.address.dir='ltr'
 if(r){form.elements.address.readOnly=true;form.elements.chain.disabled=true}
}
export async function syncWallet(c,w){
 if(c.f.demo)return toast('نمونه آفلاین است. برای همگام‌سازی وارد فضای شخصی شوید.')
 const original=c.f
 const before=c.latest(w)
 toast('در حال دریافت داده‌های عمومی…')
 try{
   const send=sender(c,w)
   const snap=await scan(w,c.walletPrices,send)
   if(c.f!==original)return
   if(before&&snap.missing.length){
     for(const t of before.tokens)if(!snap.tokens.some(i=>i.id===t.id))snap.tokens.push({...t,cached:true})
   }
   await c.save(f=>{f.snaps.push(snap);f.wallets.find(a=>a.id===w.id).failed=false})
   toast(snap.missing.length?'همگام‌سازی ناقص بود. مقادیر قبلی را بررسی کنید.':'همگام‌سازی انجام شد.')
 }catch{
   if(c.f===original)await c.save(f=>{f.wallets.find(a=>a.id===w.id).failed=true})
   toast('دریافت ناموفق بود. دادهٔ قبلی حفظ شد.')
 }
}
function override(c,w,t){
 const key=w.chain+':'+w.address+':'+t.id
 modal('اصلاح موجودی و قیمت',form([field('qty','مقدار',t.qty,'decimal'),field('price','قیمت دستی دلار',c.p[key]??t.price??'','decimal')],
  async v=>{
   if(dec(v.qty)<0n||v.price&&dec(v.price)<=0n)throw Error()
    await c.save(f=>{
      const s=structuredClone(c.latest(w)??{walletId:w.id,tokens:[],activity:[],missing:['manual']})
      if(s.ts&&Date.now()-Date.parse(s.ts)>maxAge){
        for(const token of s.tokens)token.cached=true
      }
      s.ts=now();s.id=crypto.randomUUID()
      const a=s.tokens.find(a=>a.id===t.id)
      if(a)Object.assign(a,{qty:fmt(v.qty),cached:false,manual:true,symbol:a.symbol.replace(' (raw)','')})
      else s.tokens.push({...t,qty:fmt(v.qty),manual:true})
      f.snaps.push(s)
      if(v.price)f.manual[key]={value:fmt(v.price),ts:now()}
    });close()
  }))
}
async function vault(c,w,t){
 const current=c.f
 if(current.demo||!w.enabled)return
 try{
   const quote=await vaultQuote(w.chain,t,[w.rpc,...(chains[w.chain]?.[2]??[])],sender(c,w))
   if(current!==c.f)return
   const underlying=c.latest(w)?.tokens.find(a=>a.id===w.chain+':'+quote.underlying)
   modal('بررسی رسید خزانه',stack(h('small','','مقدار قابل تبدیل در بلاک ',quote.block),
     h('bdi','',quote.underlying),row('دارایی پایه',num(quote.qty,'',18)),
     h('p','warn','قرارداد و ارز پایه را بررسی کنید. فقط قیمت رسید ثبت می‌شود. دارایی پایه را دوباره ثبت نکنید.'),
     form([field('value','قیمت دلاری یک واحد دارایی پایه',underlying?.price??'','decimal',true)],async v=>{
       const value=sharePrice(quote,v.value)
       await c.save(f=>{f.manual[w.chain+':'+w.address+':'+t.id]={value,ts:now(),vault:quote}})
       close()
     },'ثبت برآورد دستی')))
 }catch{toast('استاندارد خزانه یا ارتباط شبکه تأیید نشد. قیمت دستی را وارد کنید.')}
}
export function wallets(c){
 const listBox=h('div','grid wide')
 const searchInput=h('input');searchInput.type='search';searchInput.placeholder='جست‌وجوی کیف، نشانی یا نماد توکن';searchInput.setAttribute('aria-label',searchInput.placeholder)
 const roleFilter=select([['','همهٔ نقش‌ها'],['mine','شخصی'],['exchange','صرافی'],['watch','نظارتی']],'',renderList,'فیلتر نقش کیف')
 const chainOpts=[['','همهٔ شبکه‌ها'],...new Set(c.f.wallets.map(w=>w.chain)).values()].map(k=>Array.isArray(k)?k:[k,chains[k]?.[0]??k])
 const chainFilter=select(chainOpts,'',renderList,'فیلتر شبکه')
 const countLabel=h('small','')
 const filterBar=h('div','toolbar',searchInput,roleFilter,chainFilter,countLabel)

 function buildPanel(w){
   const s=c.latest(w),prev=c.f.snaps.filter(a=>a.walletId===w.id).at(-2)
   const tokens=s?.tokens??[],box=h('div')
   const render=hidden=>{
     const tbl=table(['دارایی','تعداد','قیمت','ارزش','روند قیمت','وضعیت','عملیات'],tokens.flatMap(t=>{
     const key=w.chain+':'+w.address+':'+t.id,off=t.hidden&&!c.f.unhide.includes(key),p=tokenQuote(w,t,c.walletPrices)
     if(!!off!==hidden)return []
     const history=t.native||t.id===w.chain+':'+t.symbol?c.market.history.slice(-21).map(r=>({value:r.prices[t.symbol]})):
       c.f.snaps.filter(x=>x.walletId===w.id).slice(-21).map(x=>({value:x.tokens.find(y=>y.id===t.id)?.price}))
     return [[chip(t.symbol),num(t.qty,'',18),p?money(c,p):'بدون قیمت',money(c,p?mul(t.qty,p):null),spark(history),
       t.cached?'کهنه · خارج از جمع':c.f.manual[key]?c.status(key):t.manual?'دستی':c.f.demo?'قیمت نمونه':row(t.source,age(s.ts)),
       row(button('اصلاح',()=>override(c,w,t)),!c.f.demo&&w.enabled&&!off&&/^\d+:0x[0-9a-f]{40}$/i.test(t.id)&&t.kind!=='nft'?
         button('بررسی خزانه',()=>vault(c,w,t)):null,t.hidden?button(off?'نمایش':'قرنطینه',()=>c.save(f=>{
         if(off)f.unhide.push(key);else f.unhide=f.unhide.filter(a=>a!==key)
       })):null)]]
   }),'موردی در این فهرست نیست.')
     box.replaceChildren(tbl)
     applyTableFilter(box,w)
   }
   render(false)
   const amounts=tokens.filter(t=>!t.hidden||c.f.unhide.includes(w.chain+':'+w.address+':'+t.id)).flatMap(t=>{
     const quote=tokenQuote(w,t,c.walletPrices)
     return quote?[mul(t.qty,quote)]:[]
   })
   return panel(12,w.name,stack(row(chip(chains[w.chain]?.[0]??w.chain),money(c,amounts.length?sum(amounts):null),{mine:'شخصی',exchange:'صرافی',watch:'نظارتی'}[w.role],h('bdi','',w.address),
     h('span','badge',w.enabled?'فعال':'غیرفعال'),h('span','badge',c.f.demo?'قیمت نمونه':s?'به‌روزرسانی: '+age(s.ts):'بدون همگام‌سازی'),s&&!c.f.demo&&Date.now()-Date.parse(s.ts)>maxAge?h('span','badge warn','کهنه · خارج از جمع اصلی'):null),w.failed||s?.missing?.length?h('p','warn','دریافت ناقص یا ناموفق · قیمت‌ها و سابقه را بررسی کنید.'):null,
     row(w.enabled?button('همگام‌سازی',()=>syncWallet(c,w),'primary','refresh'):null,
       button('موجودی‌ها',()=>render(false)),button('قرنطینه',()=>render(true)),button('ویرایش',()=>walletForm(c,w)),
       button('افزودن دستی',()=>modal('توکن یا موقعیت دستی',form([field('symbol','نماد','','text',true),
         field('kind','نوع','crypto',[['crypto','توکن'],['nft','توکن غیرمثلی'],['defi','دیفای']])],v=>{
           close();override(c,w,{id:'manual:'+v.symbol,symbol:v.symbol,kind:v.kind,qty:'1',price:null})
         }))),button('حذف',()=>confirmAction(()=>c.save(f=>{
           for(const a of f.assets)if(a.walletId===w.id){delete a.walletId;delete a.tokenId}
           f.wallets=f.wallets.filter(a=>a.id!==w.id);f.snaps=f.snaps.filter(a=>a.walletId!==w.id)
         })))),box,h('h3','','چه تغییری کرد؟'),prev?table(['دارایی','تغییر تعداد','اثر قیمت','اثر موجودی'],
       changes(prev,s).filter(a=>a.qty||a.priceEffect).map(a=>[a.id,num(a.qty,'',12),money(c,a.priceEffect),money(c,a.quantityEffect)]),
       'در آخرین به‌روزرسانی تغییری ثبت نشد.'):empty('برای مقایسه، دو بار موجودی را ثبت کنید.')))
 }

 function applyTableFilter(root,w){
   const q=searchKey(searchInput.value)
   const headerText=searchKey([w.name,w.address,chains[w.chain]?.[0]??w.chain].join(' '))
   const tokenText=searchKey((c.latest(w)?.tokens??[]).map(t=>t.symbol).join(' '))
   const tableQuery=q&&headerText.includes(q)&&!tokenText.includes(q)?'':q
   for(const box of root.querySelectorAll('.tablebox'))box._setFilter?.(tableQuery)
 }
 function renderList(){
   const q=searchKey(searchInput.value)
   const role=roleFilter.value,chain=chainFilter.value
   const filtered=c.f.wallets.filter(w=>{
     if(role&&w.role!==role)return false
     if(chain&&w.chain!==chain)return false
     if(!q)return true
     const s=c.latest(w),prev=c.f.snaps.filter(a=>a.walletId===w.id).at(-2)
     const tokens=(s?.tokens??[]).map(t=>t.symbol).join(' ')
     const chg=prev?changes(prev,s).map(a=>a.id).join(' '):''
     return searchKey([w.name,w.address,chains[w.chain]?.[0]??w.chain,tokens,chg].join(' ')).includes(q)
   })
   countLabel.textContent=n(String(filtered.length),0)+' کیف'
   const cards=filtered.map(w=>{const card=buildPanel(w);applyTableFilter(card,w);return card})
   listBox.replaceChildren(...(cards.length?cards:[panel(12,null,empty('کیف پولی با این فیلتر یافت نشد.','search'))]))
 }
 searchInput.oninput=renderList
 renderList()

 return grid(panel(12,'پایش عمومی',stack(h('p','warn','ارائه‌دهندهٔ شبکه آی‌پی و نشانی عمومی را می‌بیند. هرگز کلید خصوصی وارد نکنید.'),
  h('p','muted','کیف نظارتی در جمع نیست. دارایی هم‌نماد مستقل شمرده می‌شود. برای یک موجودی مشترک، پیوند را در ویرایش دارایی دستی انتخاب کنید. برای برآورد قیمت، شناسهٔ توکن به دکس‌اسکرینر فرستاده می‌شود. برای موارد خام ابتدا مقدار صحیح و سپس قیمت را وارد کنید.'),
  row(button('افزودن کیف',()=>walletForm(c),'primary'),button('فعالیت‌ها',()=>c.go('activity'))),
  filterBar)),listBox)
}
export function activity(c){
 async function details(t){
   if(c.f.demo||!t.w.enabled)return
   const current=c.f
   try{
     const rows=await solanaDetails(t.w,t.txHash)
     if(c.f!==current)return
     await c.save(f=>{
       for(const snap of f.snaps.filter(s=>s.walletId===t.w.id&&s.activity.some(a=>a.txHash===t.txHash)))
         snap.activity=[...snap.activity.filter(a=>a.txHash!==t.txHash),...rows]
     })
   }catch{toast('دریافت جزئیات ممکن نشد. دوباره تلاش کنید.')}
 }
 const a=c.f.wallets.flatMap(w=>{
   const seen=new Set()
   return c.f.snaps.filter(s=>s.walletId===w.id).reverse().flatMap(s=>s.activity.flatMap(t=>{
     const ref=[w.chain,t.txHash,t.logIndex].join(':')
     if(seen.has(ref))return []
     seen.add(ref);return [{...t,ref,w}]
   }))
 }).sort((a,b)=>b.ts.localeCompare(a.ts))
 const output=h('div')
 const unique=(items)=>[['','همه'],...new Set(items)]
 const filters=h('form','actions',field('wallet','کیف','',[['','همه'],...opts(c.f.wallets)]),field('chain','شبکه','',unique(a.map(r=>r.w.chain))),
   field('asset','نماد','',unique(a.map(r=>r.assetId))),field('type','نوع','',[['','همه'],...Object.entries(names)]),
   field('start','از تاریخ شمسی'),field('end','تا تاریخ شمسی'),field('q','جست‌وجو','','search'))
 filters.onsubmit=e=>e.preventDefault()
 function render(){
   const v=Object.fromEntries(new FormData(filters)),list=a.filter(t=>{
     const date=jalali(t.ts)
     return (!v.wallet||t.w.id===v.wallet)&&(!v.chain||t.w.chain===v.chain)&&(!v.asset||t.assetId===v.asset)&&
       (!v.type||t.type===v.type)&&(!v.start||date>=digits(v.start))&&(!v.end||date<=digits(v.end))&&
       searchKey([t.txHash,t.assetId,t.w.name].join(' ')).includes(searchKey(v.q))
   })
   output.replaceChildren(table(['زمان','کیف','شبکه','نوع','نماد','تعداد','کارمزد','ثبت در دفتر'],list.map(t=>[
     row(when(t.ts),t.ts>(c.f.seen??'')?h('span','gain','تازه'):null),t.w.name,chip(chains[t.w.chain]?.[0]??t.w.chain),row(icon(t.type==='in'?'arrive':t.type==='out'?'depart':'activity'),names[t.type]),chip(t.assetId),num(t.qty,'',12),num(t.fee,'',10),
     c.f.entries.some(e=>e.ref===t.ref)?'ثبت شده':!t.qty||!dec(t.qty)?(t.w.chain==='SOL'&&t.w.enabled&&!c.f.demo?button('دریافت جزئیات',()=>details(t)):'نیازمند جزئیات'):button('بررسی',()=>entry(c,{ref:t.ref,
       type:t.type==='in'?'deposit':t.type==='out'?'withdraw':'transfer',date:t.ts.slice(0,10),account:t.w.id,chainOnly:true,
       category:t.assetId,qty:t.qty,ts:t.ts,direction:t.direction??t.type,fee:t.fee??'0',note:t.assetId+' · '+t.txHash}))]),'فعالیتی با این مشخصات نیست.'))
 }
 filters.oninput=render;render()
 return grid(panel(12,'فعالیت یکپارچه',button('علامت‌گذاری به‌عنوان خوانده‌شده',()=>c.save(f=>{f.seen=now()})),filters,output))
}
export function settings(c){
 const f=c.f
 const keyForm=form([field('url','نشانی دقیق RPC دلخواه',f.settings.rpcKey?.url??'','url',true),
   field('key','کلید اختیاری','','password'),field('pass','رمز محلی','','password',true)],async v=>{
   if(f.demo)throw Error()
   rpcURL(v.url)
   if(v.key&&(v.key.trim().length<12||new Set(v.key).size<4))throw Error('key')
   const token=v.key?{url:v.url,key:v.key}:await decrypt(f.settings.rpcKey?.cipher,v.pass)
   if(token.url!==v.url)throw Error()
   if(v.key){
     const cipher=await encrypt(token,v.pass)
     await c.save(d=>{d.settings.rpcKey={url:v.url,cipher}})
   }
   unlock(c,token);keyForm.reset();toast('کلید فقط برای همین نشانی فعال شد.')
 },'ذخیره یا باز کردن')
 const preferences=form([field('digits','اعداد',f.settings.digits,[['fa','فارسی'],['latin','انگلیسی']]),
   field('theme','پوسته',f.settings.theme,[['dark','تیره'],['light','روشن']]),
   field('unit','ارز',f.settings.unit,units)],v=>c.save(d=>Object.assign(d.settings,v)))
 const bh=backupHealth(f.demo?null:c.backupMeta)
 const backupHealthBox=h('div','kpiStrip',
   h('div','kpiCard',h('small','','آخرین پشتیبان رمزگذاری‌شده'),
     h('strong','',bh.encryptedAt?when(bh.encryptedAt)+' ('+age(bh.encryptedAt)+')':'ثبت نشده')),
   h('div','kpiCard',h('small','','وضعیت سلامت هفتگی'),
     h('span','badge '+(bh.status==='ok'?'gain':'warn'),
       bh.status==='ok'?'سالم · کمتر از ۷ روز':bh.status==='due'?'یادآوری هفتگی · '+n(String(bh.daysSince),0)+' روز گذشته':'نیاز به پشتیبان رمزدار')))
 const backup=form([field('password','رمز الزامی فایل هسته','','password',true)],async(v,el)=>{
   if(f.demo)throw Error('backup')
   const payload=await encrypt(f,v.password)
   download('portfolio-v3.json',JSON.stringify(payload))
   el.reset();await c.recordEncryptedBackup()
 },'دریافت JSON')
 const restore=restoreForm(c,c.replace)
 const testResult=h('div','stack')
 const restoreDryRun=form([field('file','فایل پشتیبان برای آزمون','','file',true),field('password','رمز فایل (در صورت رمزگذاری)','','password')],async(v,el)=>{
   try{
     const raw=JSON.parse(await v.file.text())
     const encrypted=!!raw.ct
     const obj=encrypted?await decrypt(raw,v.password):raw
     if(obj.demo)throw Error('backup')
     check(obj)
     testResult.replaceChildren(h('div','kpiCard',
       row(h('span','badge gain','آزمون موفق · فایل سالم و قابل بازیابی است'),
         h('span','badge',encrypted?'رمزگذاری‌شده (PBKDF2 + AES-GCM)':'خوانا بدون رمز')),
       h('p','',n(String(obj.accounts.length),0)+' حساب · '+n(String(obj.assets.length),0)+' دارایی · '+n(String(obj.entries.length),0)+' رویداد · '+n(String(obj.wallets.length),0)+' کیف · '+n(String(obj.loans.length),0)+' وام'),
       h('small','muted','این یک آزمون خواندنی بود؛ هیچ تغییری در داده‌های فعلی شما ایجاد نشد.')))
   }catch{
     testResult.replaceChildren(h('p','loss','آزمون ناموفق بود؛ فایل خراب است یا رمز عبور اشتباه وارد شده است.'))
     throw Error('backup')
   }finally{el.reset()}
 },'آزمون فایل پشتیبان')
 for(const [box,id] of [[keyForm,'pass'],[backup,'password']]){
   const el=box.elements[id],hint=h('small','muted')
   el.parentElement.append(hint)
   el.oninput=()=>{
     const ok=strong(el.value)
     hint.textContent=!el.value?'حداقل ۱۲ نویسه با ۵ نویسهٔ متفاوت':!ok?'قدرت رمز · ضعیف':strength(el.value)>=3?'قدرت رمز · قوی':'قدرت رمز · قابل قبول'
     el.setCustomValidity(el.value&&!ok&&(box===backup||keyForm.elements.key.value)?'رمز قوی‌تر انتخاب کنید.':'')
   }
   el.oninput()
 }
 keyForm.elements.key.oninput=keyForm.elements.pass.oninput
 return grid(panel(6,'تنظیمات',stack(preferences,row(button('حساب و دارایی',()=>c.go('accounts')),button('کیف پول',()=>c.go('wallet')),
   button('وام‌ها',()=>c.go('loans')),button('قیمت‌ها',()=>c.go('sources'))),
   button(f.demo?'خروج از نمونه و شروع شخصی':'نمایش اطلاعات نمونه',c.toggle,'primary'))),
   panel(6,'پشتیبان، سلامت و آزمون بازیابی',stack(backupHealthBox,
    h('p','warn','برای انتقال کامل دو فایل رمزدار بگیرید. ابتدا هسته و سپس داده‌های تحلیلی را بازیابی کنید. بازیابی هسته تحلیل‌ها را تغییر نمی‌دهد. تاریخ بالا فقط برای هسته است. رمز فراموش‌شده بازیابی نمی‌شود.'),
    f.demo?null:backup,f.demo?'برای بازیابی، از نمونه خارج شوید.':restore,
    h('h3','','آزمون بازیابی بدون تغییر داده'),
    h('small','muted','صحت رمز و ساختار فایل پشتیبان را بررسی می‌کند بدون اینکه دادهٔ فعلی را تغییر دهد.'),
    restoreDryRun,testResult,
    row(f.demo?null:button('نسخه‌های خودکار',c.backups),button('دفتر CSV',()=>c.go('ledger'))),
    f.demo?null:button('پشتیبان‌گیری / بازیابی داده‌های تحلیلی (سناریوها و دفترچه)',()=>{
      const save=form([field('wsPassword','رمز جدید تحلیل‌ها (حداقل ۱۲ نویسه و ۵ نویسهٔ متفاوت)','','password',true)],async(v,el)=>{
        download('portfolio-nextgen-ext.enc.json',await serializeWorkspace(c.ext,v.wsPassword))
        el.reset()
      },'دریافت تحلیل‌های رمزدار')
      const imp=form([field('wsfile','فایل رمزدار تحلیل‌ها','','file',true),field('wsSecret','رمز فایل تحلیل‌ها','','password',true)],async(v,el)=>{
        const base=c.ext
        try{
          const parsed=await parseWorkspace(await v.wsfile.text(),v.wsSecret)
          if(base!==c.ext||c.f.demo)throw Error('backup')
          modal('تأیید جایگزینی تحلیل‌ها',stack(
            h('p','',parsed.scenarios.length+' سناریو و '+parsed.decisions.length+' تصمیم به همراه مفروضات و وضعیت هشدارها جایگزین تحلیل‌های موجود می‌شوند.'),
            button('تأیید جایگزینی تحلیل‌ها',async()=>{
              if(base!==c.ext||c.f.demo)throw Error('backup')
              await c.saveExt(ext=>Object.assign(ext,parsed))
              close();toast('داده‌های تحلیلی بازیابی شد.')
            },'primary'),button('انصراف',close)))
        }catch{throw Error('backup')}
        finally{el.reset()}
      },'بازیابی داده‌های تحلیلی')
      modal('داده‌های تحلیلی مستقل (کلید nextgen-ext)',stack(
        h('small','muted','این فایل مکمل پشتیبان هسته است و سناریوها، مفروضات، دفترچهٔ تصمیم‌ها و وضعیت اعلان‌ها را نگه می‌دارد.'),
        save,imp))
    },'flat'))),
   panel(12,'کلید اختیاری شبکه',f.demo?'برای تنظیم کلید از نمونه خارج شوید.':stack(
    h('p','muted','فقط برای سرویس سازگار با X-API-Key و نشانی دقیق ثبت‌شده در کیف. برای باز کردن دوباره، قسمت کلید را خالی بگذارید.'),
    h('small','','فقط HTTPS بدون اطلاعات ورود، پرس‌وجو یا مسیر اختصاصی. مسیر ریشه، rpc و jsonrpc مجازند. کلید حداقل ۱۲ نویسه با ۴ نویسهٔ متفاوت است. قفل خودکار پس از ۵ دقیقه.'),
    keyForm,button('قفل کلید',()=>{lock(c);keyForm.reset();toast('کلید قفل شد.')}),button('حذف کلید از تنظیمات',()=>{lock(c);return c.save(d=>{delete d.settings.rpcKey})}))),
   panel(12,'راهنمای شروع',stack(
    h('p','','۱. وارد فضای شخصی شوید و در قیمت‌ها و منابع، نرخ دلار و تتر را بررسی کنید.'),
    h('p','','۲. حساب بانکی و وجه نقد را با ماندهٔ ابتدای دوره وارد کنید. برای هر دارایی فقط یک محل نگهداری ثبت کنید.'),
    h('p','','۳. برای پایش شبکه، کیف عمومی را با نقش مناسب اضافه کنید و همگام‌سازی را بزنید. موارد بی‌قیمت را بررسی کنید.'),
    h('p','','۴. درآمد، هزینه، معامله و پرداخت قسط را در دفتر ثبت کنید. انتقال بین حساب‌ها باید هم‌ارز باشد.'),
    h('p','','۵. پس از هر تغییر مهم، فایل رمزگذاری‌شده را در محل امنی نگه دارید.'))),
   panel(12,'درباره',h('p','','داده‌ها در همین مرورگر نگهداری می‌شوند. این ابزار توصیهٔ مالی نیست. خروج از نمونه دادهٔ شخصی را حذف نمی‌کند.')))
}
export function sources(c){
 const manual=form([field('id','شناسهٔ قیمت','fx','text',true),field('value','قیمت دستی','','decimal',true)],v=>c.save(f=>{
   if(!/^[\p{L}\p{N}_.:-]+$/u.test(v.id)||['__proto__','constructor'].includes(v.id))throw Error()
   f.manual[v.id]={value:fmt(v.value),ts:now()}
 }))
 const link=h('a','','NerkhAra');link.href='https://nerkhara.com';link.rel='noreferrer';link.target='_blank'
 const freshInfo=freshnessSummary(c)
 const dq=dataQualityAudit(c)
 const sevLabel={high:'مهم',warn:'هشدار',low:'توجه'}
 const sevTone={high:'loss',warn:'warn',low:'muted'}
 const dimLabel={stalePrices:'قیمت کهنه',missingRates:'نرخ مفقود',duplicates:'رکورد تکراری',uncategorizedFlows:'بدون دسته‌بندی',backup:'پشتیبان'}
 const runFix=fix=>{
   if(fix.type==='refresh')return c.refresh()
   if(fix.type==='manual_quote'){
     const idInput=manual.querySelector('input[name=id]')
     const valInput=manual.querySelector('input[name=value]')
     if(idInput){idInput.value=fix.target;manual.scrollIntoView({behavior:'smooth',block:'center'});valInput?.focus()}
     return
   }
   if(fix.type==='edit_entry'){
     const found=c.f.entries.find(e=>e.id===fix.entryId)
     if(found)entry(c,found)
     else c.go('ledger')
     return
   }
   if(fix.type==='route')return c.go(fix.target)
 }
 const dqPanel=panel(12,'مرکز کیفیت داده و سلامت دفتر (رفع با یک کلیک)',stack(
   row(h('span','badge '+(dq.status==='critical'?'loss':dq.status==='warn'?'warn':'gain'),
     dq.status==='critical'?'نیازمند اصلاح فوری':dq.status==='warn'?'نیازمند بررسی':'کیفیت داده مطلوب'),
     h('small','muted',dq.demoMode?'حالت نمایشی فعال است؛ یادآور پشتیبان در حالت شخصی بررسی می‌شود.':n(String(dq.totalIssues),0)+' مورد شناسایی‌شده')),
   h('div','kpiStrip',
     h('div','kpiCard',h('small','','قیمت‌های کهنه'),h('strong',dq.counts.stalePrices?'warn':'gain',n(String(dq.counts.stalePrices),0))),
     h('div','kpiCard',h('small','','نرخ‌های مفقود'),h('strong',dq.counts.missingRates?'loss':'gain',n(String(dq.counts.missingRates),0))),
     h('div','kpiCard',h('small','','تکراری / هم‌پوشان'),h('strong',dq.counts.duplicates?'warn':'gain',n(String(dq.counts.duplicates),0))),
     h('div','kpiCard',h('small','','جریان بدون دسته‌بندی'),h('strong',dq.counts.uncategorizedFlows?'warn':'gain',n(String(dq.counts.uncategorizedFlows),0))),
     h('div','kpiCard',h('small','','پشتیبان رمزدار'),h('strong',dq.counts.backup?'warn':'gain',dq.demoMode?'نمایشی':dq.counts.backup?'نیازمند پشتیبان':'سالم'))),
   table(['اولویت','حوزه','مشکل','جزئیات','اقدام سریع'],dq.issues.map(it=>[
     h('span','badge '+sevTone[it.severity],sevLabel[it.severity]),
     dimLabel[it.dimension]??it.dimension,
     it.title,
     it.detail,
     button(it.fix.label,()=>runFix(it.fix),'flat')
   ]),'هیچ مشکل کیفیت داده‌ای شناسایی نشد.')))

 return grid(dqPanel,
  panel(12,'جایگزینی نرخ',row(h('span','badge '+freshInfo.tone,freshInfo.label),h('small','muted','آخرین دریافت: '+age(c.market.updated))),
  h('p','muted','fx نرخ دلار، usdtIrt نرخ تتر، GOLD18 طلای ۱۸ و EMAMI سکه به تومان است. TEDPIX شاخص کل و قیمت رمزارزها به دلار است.'),manual,
  table(['شناسه','مبلغ','وضعیت',''],Object.keys(c.p).map(k=>[k,num(c.p[k],'',8),c.status(k),
    c.f.manual[k]?button('لغو دستی',()=>c.save(d=>{delete d.manual[k]})):null]))),
  panel(12,'وضعیت منابع عمومی',row(button('به‌روزرسانی',c.refresh),link),
    table(['منبع','آخرین موفقیت','وضعیت','شناسه‌ها'],Object.entries(c.market.sources).map(([k,s])=>[k,age(s.success),s.ok?'موفق':'خطا',s.keys?.join(' · ')]),'برای دریافت قیمت اتصال را بررسی کنید.'),
    h('p','warn',c.f.demo?'داده‌های فرضی':c.market.sources.TSETMC?.ok?'قیمت سهام به تومان است. تاریخ‌ها زمان دریافت را نشان می‌دهند.':'بورس تهران در دسترس نیست. از آخرین قیمت یا قیمت دستی استفاده کنید.')))
}
