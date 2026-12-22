import {fmt} from '../core/decimal.js'
import {backupHealth} from './analytics.js'

const DAY_MS=86400000
const STALE_WALLET_MS=36*3600000
const FLOW_TYPES=new Set(['income','expense','deposit','withdraw','fee','interest','dps'])

// Core valuation reports the label and the missing unit. Resolve the
// identifier against the same underlying records, never store a display label.
function missingFix(c,m){
  const manual=target=>({type:'manual_quote',target,label:'ثبت قیمت دستی'})
  if(m.cached)return {type:'route',target:'wallet',label:'همگام‌سازی کیف'}
  if(m.ccy==='IRT'&&!c.p?.fx)return manual('fx')
  if(m.ccy==='USDT'&&!c.p?.USDT)return manual('USDT')
  if(m.assetId||m.id)return manual(m.assetId||m.id)
  const keys=new Set((c.f?.assets??[]).filter(a=>a.name===m.label||a.id===m.label).map(a=>a.id))
  for(const w of c.f?.wallets??[]){
    if(!w.enabled||w.role==='watch')continue
    for(const t of c.latest?.(w)?.tokens??[]){
      if(t.symbol===m.label&&!t.cached)keys.add(w.chain+':'+w.address+':'+t.id)
    }
  }
  if(keys.size===1)return manual([...keys][0])
  return {type:'route',target:'accounts',label:'بررسی شناسهٔ دارایی'}
}

// Audit all 5 data quality dimensions and provide a concrete one-tap fix descriptor for each issue.
export function dataQualityAudit(c,nowMs=Date.now()){
  const f=c?.f??{accounts:[],assets:[],entries:[],wallets:[],loans:[],manual:{}}
  const v=c?.v??{excluded:[],missing:[],items:[]}
  const p=c?.p??{}
  const issues=[]
  const push=(dim,severity,title,detail,fix)=>issues.push({id:dim+'-'+issues.length,dimension:dim,severity,title,detail,fix})

  // 1) Stale prices & stale wallet snapshots
  let stalePricesCount=0
  for(const quoteId of c?.oldQuotes??[]){
    stalePricesCount++
    push('stalePrices','warn','نرخ کهنه: '+quoteId,c.status?c.status(quoteId):'زمان‌بندی نیازمند تازه‌سازی است.',
      {type:'manual_quote',target:quoteId,label:'اصلاح دستی / تازه‌سازی'})
  }
  if(!f.demo){
    for(const w of f.wallets??[]){
      if(!w.enabled)continue
      const snap=c.latest?.(w)
      if(snap&&nowMs-Date.parse(snap.ts)>STALE_WALLET_MS){
        stalePricesCount++
        push('stalePrices','warn','موجودی کهنهٔ کیف: '+w.name,'بیش از ۳۶ ساعت از آخرین همگام‌سازی گذشته است.',
          {type:'route',target:'wallet',label:'همگام‌سازی کیف'})
      }
    }
  }

  // 2) Missing rates (unpriced assets, excluded items, missing FX/USDT)
  let missingRatesCount=0
  const hasIrt=(f.accounts??[]).some(a=>a.ccy==='IRT')||(f.assets??[]).some(a=>a.ccy==='IRT')||(f.loans??[]).some(l=>l.ccy==='IRT')
  if(hasIrt&&!p.fx){
    missingRatesCount++
    push('missingRates','high','نرخ دلار (fx) ناموجود است','اقلام و اقساط ریالی تا ثبت نرخ دلار قابل ارزش‌گذاری دلاری نیستند.',
      {type:'manual_quote',target:'fx',label:'ثبت نرخ دلار'})
  }
  const hasUsdt=f.settings?.unit==='USDT'||(f.accounts??[]).some(a=>a.ccy==='USDT')
  if(hasUsdt&&!p.USDT&&!(p.fx&&p.usdtIrt)){
    missingRatesCount++
    push('missingRates','warn','نرخ تتر (USDT/usdtIrt) ناموجود است','تبدیل تتر ناقص خواهد بود.',
      {type:'manual_quote',target:'usdtIrt',label:'ثبت نرخ تتر'})
  }
  for(const m of v.missing??[]){
    missingRatesCount++
    push('missingRates','high','بدون قیمت یا نرخ: '+m.label,
      m.cached?'موجودی کش‌شده و خارج از جمع است.':'این قلم به‌علت نبود قیمت از جمع ثروت حذف شده است.',
      missingFix(c,m))
  }

  // 3) Duplicate records (custody overlap + duplicate non-chainOnly ledger entries)
  let duplicatesCount=0
  for(const ov of c?.overlap??[]){
    duplicatesCount++
    push('duplicates','warn','هم‌پوشانی نماد در کیف و ثبت دستی: '+ov.id,
      'اگر یک دارایی مشترک‌اند، هر دو در جمع محاسبه می‌شوند؛ در صفحهٔ دارایی‌ها لینک کنید.',
      {type:'route',target:'accounts',label:'اتصال یا بررسی دارایی'})
  }
  const groups=new Map()
  for(const e of f.entries??[]){
    if(e.chainOnly)continue
    const sig=[e.date,e.type,e.account,fmt(e.qty??'0'),fmt(e.price??'1'),e.asset??'',e.loan??''].join('|')
    const list=groups.get(sig)??[]
    list.push(e)
    groups.set(sig,list)
  }
  for(const list of groups.values()){
    if(list.length>1){
      duplicatesCount++
      push('duplicates','warn','ثبت‌های احتمالی تکراری در دفتر ('+list.length+' مورد)',
        'تاریخ '+list[0].date+' · نوع '+list[0].type+' · حساب '+list[0].account,
        {type:'route',target:'ledger',label:'بررسی در دفتر مالی'})
    }
  }

  // 4) Uncategorized flows
  let uncategorizedCount=0
  for(const e of f.entries??[]){
    if(e.chainOnly)continue
    if(!FLOW_TYPES.has(e.type))continue
    if(!String(e.category??'').trim()){
      uncategorizedCount++
      push('uncategorizedFlows','low','جریان بدون دسته‌بندی',
        'تاریخ '+e.date+' · نوع '+e.type+(e.note?' · '+e.note.slice(0,40):''),
        {type:'edit_entry',entryId:e.id,label:'تعیین دسته‌بندی'})
    }
  }

  // 5) Backup health
  let backupCount=0
  const bh=backupHealth(c?.backupMeta,nowMs)
  const hasData=(f.accounts?.length||f.assets?.length||f.entries?.length||f.wallets?.length)
  if(!f.demo&&hasData&&bh.overdue){
    backupCount=1
    push('backup',bh.status==='missing'?'high':'warn',
      bh.status==='missing'?'هنوز پشتیبان رمزگذاری‌شده ثبت نشده':'یادآور هفتگی پشتیبان رمزگذاری‌شده',
      bh.status==='missing'?'برای حفاظت از داده‌های محلی، یک فایل پشتیبان رمزدار بگیرید.':bh.daysSince+' روز از آخرین پشتیبان رمزگذاری‌شده گذشته است.',
      {type:'route',target:'settings',label:'دریافت پشتیبان'})
  }

  const highCount=issues.filter(i=>i.severity==='high').length
  const totalIssues=issues.length
  const status=highCount?'critical':totalIssues?'warn':'ok'

  return {
    status,
    totalIssues,
    highCount,
    backupHealth:bh,
    demoMode:Boolean(f.demo),
    counts:{
      stalePrices:stalePricesCount,
      missingRates:missingRatesCount,
      duplicates:duplicatesCount,
      uncategorizedFlows:uncategorizedCount,
      backup:backupCount
    },
    issues
  }
}
