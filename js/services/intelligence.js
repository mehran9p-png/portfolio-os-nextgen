import {dec,fmt,mul,div,sum} from '../core/decimal.js'
import {dateAt,exchange} from '../core/books.js'
import {drift,allocate} from '../core/plan.js'
import {backupHealth,dailyBreakdown,monthlyBreakdown,riskSummary,freshnessSummary} from './analytics.js'
import {runScenarioStress} from './scenarios.js'
import {evaluateAllGoals,goalSlippageLabel} from './goals.js'
import {isAlertSuppressed} from './workspace.js'

const ONE=dec('1')
const HUNDRED=dec('100')
const DAY_MS=86400000
const isCashKind=k=>['cash','bank','broker'].includes(k)

function toNum(v){
 return v==null?0:Number(fmt(v))
}

// Allocation vs target with drift status using audited core/plan.js drift()
export function allocationDrift(c){
 const items=c?.v?.items??[]
 const gross=c?.v?.gross??0n
 const targets=c?.f?.targets??{}
 const band=dec(String(c?.f?.params?.tolerance??'5'))
 const targetEntries=Object.entries(targets)
 const targetSumPct=targetEntries.length?sum(targetEntries.map(([,v])=>dec(String(v??'0')))):0n
 const hasTargets=targetEntries.length>0

 const byItem=items.map(i=>{
   const actualPct=gross>0n?div(i.usd,gross)*100n:0n
   const hasT=targets[i.id]!=null
   const targetPct=hasT?dec(String(targets[i.id])):null
   const deltaPct=hasT?actualPct-targetPct:null
   const status=hasT?drift(actualPct,targetPct,band):'untargeted'
   return {id:i.id,label:i.label,kind:i.kind,usd:i.usd,actualPct,targetPct,deltaPct,status}
 }).sort((a,b)=>b.usd>a.usd?1:b.usd<a.usd?-1:0)

 // Grouped by asset class
 const clsMap=new Map()
 for(const row of byItem){
   const g=clsMap.get(row.kind)??{kind:row.kind,usd:0n,actualPct:0n,targetPct:0n,hasTarget:false}
   g.usd+=row.usd
   g.actualPct+=row.actualPct
   if(row.targetPct!=null){g.targetPct+=row.targetPct;g.hasTarget=true}
   clsMap.set(row.kind,g)
 }
 const byClass=[...clsMap.values()].map(g=>{
   const deltaPct=g.hasTarget?g.actualPct-g.targetPct:null
   const status=g.hasTarget?drift(g.actualPct,g.targetPct,band):'untargeted'
   return {...g,targetPct:g.hasTarget?g.targetPct:null,deltaPct,status}
 }).sort((a,b)=>b.usd>a.usd?1:b.usd<a.usd?-1:0)

 const breaches=byItem.filter(r=>r.status==='breach')
 return {hasTargets,targetSumPct,band,byItem,byClass,breaches}
}

// Compute liquidity runway (months of liquid cash covering recurring expenses + loan installments)
function computeRunway(c,cashUsd,todayStr){
 const f=c?.f??{}
 const v=c?.v??{loans:[]}
 const p=c?.p??{}
 let monthlyBurn=0n,missingFx=false,basis='هزینه‌های تکرارشوندهٔ ماهانه + اقساط وام'

 const activeRec=(f.recurring??[]).filter(r=>r.type==='expense'&&(!r.end||r.end>=todayStr))
 if(activeRec.length){
   for(const r of activeRec){
     const u=exchange(r.amount,r.ccy,'USD',p)
     if(u==null)missingFx=true
     else monthlyBurn+=u
   }
 }else{
   // Fallback to trailing 30-day ledger expenses if no recurring expenses are defined
   basis='میانگین هزینهٔ ۳۰ روز گذشته در دفتر + اقساط وام'
   const start30=dateAt(todayStr,-30)
   const acctMap=new Map((v.accounts??f.accounts??[]).map(a=>[a.id,a]))
   for(const e of f.entries??[]){
     if(e.chainOnly||e.type!=='expense'||!e.date||e.date<=start30||e.date>todayStr)continue
     const a=acctMap.get(e.account)
     if(!a){missingFx=true;continue}
     const u=exchange(mul(e.qty,e.price)+dec(e.fee??'0'),a.ccy,'USD',p)
     if(u==null)missingFx=true
     else monthlyBurn+=u
   }
 }

 let monthlyLoans=0n
 for(const l of v.loans??[]){
   const next=l.remaining?.[0]
   if(!next)continue
   const u=exchange(next.payment,l.ccy,'USD',p)
   if(u==null)missingFx=true
   else monthlyLoans+=u
 }
 monthlyBurn+=monthlyLoans

 if(missingFx){
   return {status:'missing_fx',monthlyBurnUsd:null,monthlyLoansUsd:null,runwayMonths:null,basis}
 }
 if(monthlyBurn<=0n){
   return {status:'no_expenses',monthlyBurnUsd:0n,monthlyLoansUsd:monthlyLoans,runwayMonths:null,basis}
 }
 if(cashUsd<=0n){
   return {status:cashUsd<0n?'negative_cash':'zero_cash',monthlyBurnUsd:monthlyBurn,monthlyLoansUsd:monthlyLoans,runwayMonths:0n,basis}
 }
 return {status:'ok',monthlyBurnUsd:monthlyBurn,monthlyLoansUsd:monthlyLoans,runwayMonths:div(cashUsd,monthlyBurn),basis}
}

// Compute debt burden (total debt / gross assets and debt-service ratio vs monthly income)
function computeDebtBurden(c,gross,todayStr){
 const f=c?.f??{}
 const v=c?.v??{loans:[]}
 const p=c?.p??{}
 const loans=v.loans??[]
 const hasMissingPrincipal=loans.some(l=>l.usd==null)
 let totalDebtUsd=null,debtToGrossPct=null
 if(!hasMissingPrincipal){
   totalDebtUsd=sum(loans.map(l=>dec(l.usd)))
   debtToGrossPct=gross>0n?div(totalDebtUsd,gross)*100n:null
 }

 let monthlyInstallmentsUsd=0n,instMissingFx=false
 for(const l of loans){
   const next=l.remaining?.[0]
   if(!next)continue
   const u=exchange(next.payment,l.ccy,'USD',p)
   if(u==null)instMissingFx=true
   else monthlyInstallmentsUsd+=u
 }

 let monthlyIncomeUsd=0n,incMissingFx=false,incomeBasis='درآمد تکرارشوندهٔ ماهانه'
 const activeInc=(f.recurring??[]).filter(r=>r.type==='income'&&(!r.end||r.end>=todayStr))
 if(activeInc.length){
   for(const r of activeInc){
     const u=exchange(r.amount,r.ccy,'USD',p)
     if(u==null)incMissingFx=true
     else monthlyIncomeUsd+=u
   }
 }else{
   incomeBasis='درآمد ۳۰ روز گذشته در دفتر'
   const start30=dateAt(todayStr,-30)
   const acctMap=new Map((v.accounts??f.accounts??[]).map(a=>[a.id,a]))
   for(const e of f.entries??[]){
     if(e.chainOnly||e.type!=='income'||!e.date||e.date<=start30||e.date>todayStr)continue
     const a=acctMap.get(e.account)
     if(!a){incMissingFx=true;continue}
     const u=exchange(mul(e.qty,e.price),a.ccy,'USD',p)
     if(u==null)incMissingFx=true
     else monthlyIncomeUsd+=u
   }
 }

 const missingFx=hasMissingPrincipal||instMissingFx
 const debtServiceRatioPct=!instMissingFx&&!incMissingFx&&monthlyIncomeUsd>0n
   ?div(monthlyInstallmentsUsd,monthlyIncomeUsd)*100n
   :null

 return {
   loanCount:loans.length,
   totalDebtUsd,
   debtToGrossPct,
   monthlyInstallmentsUsd:instMissingFx?null:monthlyInstallmentsUsd,
   monthlyIncomeUsd:incMissingFx?null:monthlyIncomeUsd,
   debtServiceRatioPct,
   missingFx,
   incomeBasis
 }
}

// 1. Explains wealth: narrative brief grounded strictly in verified metrics
export function explainWealth(c){
 const v=c.v??{items:[],gross:0n,net:0n,loans:[],excluded:[]}
 const daily=dailyBreakdown(c)
 const monthly=monthlyBreakdown(c)
 const allocation=allocationDrift(c)
 const risk=riskSummary(c)
 const fresh=freshnessSummary(c)
 const gross=v.gross??0n

 // Currency exposure: USD/crypto/USDT vs IRT-denominated holdings
 const irtUsd=sum((v.items??[]).filter(i=>i.ccy==='IRT').map(i=>i.usd))
 const fxUsd=gross-irtUsd
 const irtPct=gross>0n?div(irtUsd,gross)*100n:0n
 const fxPct=gross>0n?div(fxUsd,gross)*100n:0n

 // Liquidity & 30-day debt coverage (NEVER silently drop Rial installments when FX is missing!)
 const cashUsd=sum((v.items??[]).filter(i=>isCashKind(i.kind)).map(i=>i.usd))
 const liquidityPct=gross>0n?div(cashUsd,gross)*100n:0n
 const reserveTarget=dec(String(c.f?.params?.reserve??'15'))
 const targetCashUsd=gross>0n?div(mul(gross,reserveTarget),HUNDRED):0n
 const reserveGapUsd=targetCashUsd>cashUsd?targetCashUsd-cashUsd:0n
 // Fresh-deposit formula: D = gap / (1 - r). E.g. gap=510, r=15% -> D = 510 / 0.85 = 600 (NOT 510!)
 const reserveFreshDepositUsd=reserveGapUsd<=0n
   ?0n
   :reserveTarget>=HUNDRED
     ?null
     :div(reserveGapUsd,ONE-div(reserveTarget,HUNDRED))

 const todayStr=daily.toDate??new Date().toISOString().slice(0,10)
 const in30Days=dateAt(todayStr,30)
 let loans30dSum=0n,loans30dIrt=0n,loans30dCount=0,overdueCount=0,loans30dMissingFx=false
 const loans30dUnpriced=[]
 for(const l of v.loans??[]){
   for(const r of l.remaining??[]){
     if(r.date<=in30Days){
       loans30dCount++
       if(r.date<todayStr)overdueCount++
       if(l.ccy==='IRT')loans30dIrt+=dec(r.payment)
       const u=exchange(r.payment,l.ccy,'USD',c.p??{})
       if(u==null){
         loans30dMissingFx=true
         loans30dUnpriced.push({loan:l.name,ccy:l.ccy,amount:dec(r.payment),date:r.date})
       }else{
         loans30dSum+=u
       }
     }
   }
 }
 const loans30dUsd=loans30dMissingFx?null:loans30dSum
 const freeLiquidityUsd=loans30dMissingFx?null:cashUsd-loans30dSum

 const runway=computeRunway(c,cashUsd,todayStr)
 const debt=computeDebtBurden(c,gross,todayStr)

 // Top daily price driver (excluding residual)
 const realClasses=(daily.byClass??[]).filter(g=>!g.isResidual&&g.priced>0)
 const topGain=[...realClasses].filter(g=>g.pnlUsd>0n).sort((a,b)=>b.pnlUsd>a.pnlUsd?1:-1)[0]??null
 const topLoss=[...realClasses].filter(g=>g.pnlUsd<0n).sort((a,b)=>a.pnlUsd<b.pnlUsd?-1:1)[0]??null

 const caveats=[]
 if(c.f?.demo)caveats.push('حالت نمایشی فعال است؛ تمام اعداد فرضی‌اند.')
 if(cashUsd<0n)caveats.push('ماندهٔ نقد منفی است؛ در محاسبات خانه و شبیه‌ساز دقیقاً لحاظ شده است.')
 if(loans30dMissingFx)caveats.push('نرخ دلار ناموجود است؛ اقساط ریالی ۳۰ روز آینده از نقدینگی آزاد حذف نشده‌اند و نتیجه ناموجود علامت‌گذاری شد.')
 if(debt.missingFx&&!loans30dMissingFx)caveats.push('به‌علت نبود نرخ ارز، کل بدهی ریالی قابل تبدیل به دلار نیست.')
 if(c.oldQuotes?.length)caveats.push(c.oldQuotes.length+' نرخ کهنه در سبد وجود دارد.')
 if(v.excluded?.length)caveats.push(v.excluded.length+' قلم به‌علت نبود قیمت یا موجودی از جمع حذف شده است.')
 if(daily.missingCount)caveats.push(daily.missingCount+' دارایی قیمت دیروز ندارد و در سود قیمتی امروز لحاظ نشده است.')

 return {
   fresh,
   daily,
   monthly,
   allocation,
   risk,
   runway,
   debt,
   topGain,
   topLoss,
   currencyExposure:{fxUsd,irtUsd,fxPct,irtPct},
   liquidity:{
     cashUsd,
     liquidityPct,
     reserveTarget,
     targetCashUsd,
     reserveGapUsd,
     reserveFreshDepositUsd,
     loans30dUsd,
     loans30dIrt,
     loans30dCount,
     loans30dMissingFx,
     loans30dUnpriced,
     overdueCount,
     freeLiquidityUsd
   },
   caveats
 }
}

// Unified 5-rule Smart Alerts engine (in-app only, ZERO monetary amounts in notification text!)
export function evaluateSmartAlerts(c,ext=null,nowMs=Date.now()){
 const exp=explainWealth(c)
 const v=c.v??{items:[],gross:0n,accounts:[],loans:[],excluded:[]}
 const f=c.f??{params:{stop:'20',tolerance:'5',reserve:'15'},targets:{},wallets:[],accounts:[],assets:[],entries:[],rules:[],goals:[]}
 const byKey=new Map()
 const rank={high:0,medium:1,low:2}

 // Add/deduplicate by canonical dedupeKey, keeping highest severity
 const push=(dedupeKey,rule,severity,score,category,title,detail,route,actionLabel='مشاهده')=>{
   const prev=byKey.get(dedupeKey)
   if(prev&&(rank[prev.severity]<rank[severity]||(rank[prev.severity]===rank[severity]&&prev.score>=score)))return
   byKey.set(dedupeKey,{
     id:dedupeKey,
     dedupeKey,
     rule,
     severity,
     score,
     category,
     title,
     detail,
     route,
     actionLabel,
     suppressed:isAlertSuppressed(ext,dedupeKey,nowMs)
   })
 }

 // Rule 1: Price threshold crossings (no amounts in text!)
 for(const r of f.rules??[]){
   const q=c.p?.[r.asset]
   if(!q)continue
   const hit=r.side==='up'?dec(q)>=dec(r.amount):dec(q)<=dec(r.amount)
   if(hit){
     push('price:'+r.asset+':'+r.side,'price','medium',55,'قیمت',
       'عبور قیمت از آستانه در '+r.asset,
       r.side==='up'?'قیمت فعلی به آستانهٔ بالایی تعریف‌شده رسیده است.':'قیمت فعلی به آستانهٔ پایینی تعریف‌شده رسیده است.',
       'bell','بررسی آستانه')
   }
 }

 // Rule 2: Allocation & concentration risk
 const stopNum=toNum(dec(String(f.params?.stop??'20')))
 for(const item of exp.daily.overConcentrated){
   const w=toNum(item.weight)
   const over=w-stopNum
   push('stop:'+item.id,'allocation_risk',over>15?'high':'medium',over>15?82:62,'تمرکز',
     'تمرکز بالای سقف در '+item.label,
     'وزن فعلی '+w.toFixed(1)+'٪ است و از سقف '+stopNum.toFixed(0)+'٪ عبور کرده است.',
     'risk','آزمون در آزمایشگاه ریسک')
 }
 if((exp.risk.concentration.hhi??0)>=2500){
   push('hhi','allocation_risk','low',35,'تمرکز',
     'شاخص تمرکز HHI در محدودهٔ بالا',
     'سطح تمرکز کلی سبد: '+exp.risk.concentration.tier+' ('+exp.risk.concentration.hhi+').',
     'risk','تحلیل تمرکز')
 }
 for(const item of exp.allocation.breaches){
   push('drift:'+item.id,'allocation_risk','low',40,'تخصیص',
     'انحراف از وزن هدف در '+item.label,
     'اختلاف وزن فعلی و هدف '+(item.deltaPct>0n?'+':'')+toNum(item.deltaPct).toFixed(1)+'٪ است.',
     'balance','برنامهٔ بازتخصیص')
 }

 // Rule 3: Liquidity & debt burden (no amounts in text!)
 const negAcc=(v.accounts??[]).filter(a=>a.cash<0n)
 if(negAcc.length){
   push('neg-cash','liquidity_debt','high',98,'نقدینگی',
     'ماندهٔ نقد منفی در حساب',
     'حساب‌های دارای کسری: '+negAcc.map(a=>a.name).join('، '),
     'accounts','بررسی حساب‌ها')
 }
 if(exp.liquidity.loans30dMissingFx){
   push('missing-fx-loans','liquidity_debt','high',94,'بدهی',
     'نرخ دلار برای ارزیابی اقساط ریالی ناموجود است',
     'تا ثبت نرخ دلار، پوشش نقدینگی اقساط ریالی قابل محاسبه نیست.',
     'sources','ثبت نرخ دلار')
 }
 if(exp.liquidity.overdueCount){
   push('loan-overdue','liquidity_debt','high',92,'بدهی',
     'قسط معوق پرداخت‌نشده',
     exp.liquidity.overdueCount+' قسط از سررسید گذشته است.',
     'loans','مدیریت اقساط')
 }else if(exp.daily.upcomingLoans.length){
   const next=exp.daily.upcomingLoans[0]
   push('loan-upcoming','liquidity_debt','medium',68,'بدهی',
     'قسط پیش‌رو در ۷ روز آینده',
     next.loan+' · سررسید '+next.date,
     'loans','بررسی اقساط')
 }
 if((v.gross??0n)>0n&&exp.liquidity.reserveGapUsd>0n){
   const freeDeficit=exp.liquidity.freeLiquidityUsd!=null&&exp.liquidity.freeLiquidityUsd<0n
   push(freeDeficit?'free-liq':'reserve-shortfall','liquidity_debt',freeDeficit?'high':'medium',freeDeficit?88:58,'نقدینگی',
     freeDeficit?'کسری نقدینگی برای پوشش اقساط ۳۰ روز':'نقدینگی کمتر از هدف ذخیره',
     'پوشش نقد فعلی '+toNum(exp.liquidity.liquidityPct).toFixed(1)+'٪ در برابر هدف '+toNum(exp.liquidity.reserveTarget).toFixed(0)+'٪.',
     freeDeficit?'loans':'treasury',freeDeficit?'پوشش اقساط':'مدیریت خزانه')
 }

 // Rule 4: Goal slippage (no amounts in text!)
 const evalGoals=evaluateAllGoals(c,ext)
 for(const g of evalGoals){
   if(g.slippage==='past_due'||g.slippage==='slipping'){
     const isPast=g.slippage==='past_due'
     push('goal:'+g.id,'goal_slippage',isPast?'high':'medium',isPast?80:52,'اهداف',
       (isPast?'مهلت هدف گذشته: ':'عقب‌افتادگی هدف: ')+g.name,
       isPast?'مهلت این هدف به پایان رسیده و هنوز محقق نشده است.':'وضعیت فعلی: '+goalSlippageLabel(g.slippage)+' · نیاز به بازنگری پس‌انداز ماهانه یا مهلت.',
       'goals','بررسی برنامهٔ هدف')
   }
 }

 // Rule 5: Data quality & backup hygiene (no amounts in text!)
 if(c.oldQuotes?.length){
   push('data-stale','data_backup','medium',60,'کیفیت داده',
     'نرخ‌های کهنه نیازمند بررسی',
     'اقلام کهنه: '+c.oldQuotes.slice(0,4).join('، '),
     'sources','مرکز کیفیت داده')
 }
 if(v.excluded?.length){
   push('data-missing','data_backup','medium',64,'کیفیت داده',
     'اقلام حذف‌شده از جمع به‌علت نبود قیمت',
     'موارد ناقص: '+v.excluded.slice(0,4).join('، '),
     'sources','رفع در کیفیت داده')
 }
 if(c.overlap?.length){
   push('data-overlap','data_backup','medium',50,'کیفیت داده',
     'هم‌پوشانی نماد بین کیف و ثبت دستی',
     'نمادهای نیازمند بررسی: '+c.overlap.map(a=>a.id).slice(0,4).join('، '),
     'accounts','بررسی تکراری‌ها')
 }
 if(!f.demo&&(f.wallets??[]).some(w=>w.enabled&&c.latest?.(w)&&nowMs-Date.parse(c.latest(w).ts)>36*3600000)){
   push('wallet-stale','data_backup','medium',54,'کیفیت داده',
     'موجودی کیف پول نیاز به همگام‌سازی دارد',
     'بیش از ۳۶ ساعت از آخرین دریافت موجودی کیف گذشته است.',
     'wallet','همگام‌سازی کیف')
 }
 for(const w of f.wallets??[]){
   const freshTx=c.latest?.(w)?.activity?.filter(t=>t.ts>(f.seen??'')).length??0
   if(freshTx>0){
     push('wallet-activity:'+w.id,'data_backup','low',25,'کیف پول',
       'فعالیت تازه در کیف '+w.name,
       freshTx+' رویداد جدید نیازمند بازبینی در بخش فعالیت شبکه‌ها است.',
       'activity','مشاهدهٔ فعالیت')
   }
 }
 const bh=backupHealth(c.backupMeta,nowMs)
 const hasData=(f.accounts?.length||f.assets?.length||f.entries?.length||f.wallets?.length)
 if(!f.demo&&hasData&&bh.overdue){
   push('backup-health','data_backup','medium',70,'پشتیبان',
     bh.status==='missing'?'پشتیبان رمزگذاری‌شده ثبت نشده':'یادآور هفتگی پشتیبان',
     bh.status==='missing'?'هنوز خروجی رمزگذاری‌شده نگرفته‌اید.':bh.daysSince+' روز از آخرین پشتیبان گذشته است.',
     'settings','ثبت پشتیبان')
 }

 // Keep all rule details and actions. Attribute portfolio HHI to the
 // largest holding while preserving its portfolio-wide description.
 const groups=new Map()
 for(const signal of byKey.values()){
   const key=signal.dedupeKey
   const assetId=key==='hhi'?exp.allocation.byItem[0]?.id
     :key.startsWith('price:')?key.slice(6,key.lastIndexOf(':'))
     :/^(stop|drift):/.test(key)?key.slice(key.indexOf(':')+1):null
   const groupKey=assetId?'asset:'+assetId:key
   if(!groups.has(groupKey))groups.set(groupKey,[])
   groups.get(groupKey).push(signal)
 }
 const alerts=Array.from(groups,([key,signals])=>{
   signals.sort((a,b)=>rank[a.severity]-rank[b.severity]||b.score-a.score)
   const lead=signals[0]
   return {...lead,id:key,dedupeKey:key,signals,
     rules:[...new Set(signals.map(s=>s.rule))],
     detail:signals.map((s,i)=>i?s.title+' — '+s.detail:s.detail).join(' · '),
     suppressed:isAlertSuppressed(ext,key,nowMs)||signals.every(s=>s.suppressed)}
 }).sort((a,b)=>{
   if(rank[a.severity]!==rank[b.severity])return rank[a.severity]-rank[b.severity]
   return b.score-a.score
 })
 const active=alerts.filter(a=>!a.suppressed)
 const suppressed=alerts.filter(a=>a.suppressed)
 const highCount=active.filter(a=>a.severity==='high').length
 const mediumCount=active.filter(a=>a.severity==='medium').length
 const lowCount=active.filter(a=>a.severity==='low').length
 const status=highCount?'نیازمند اقدام فوری':mediumCount?'نیازمند بازبینی':'پایدار'

 return {
   status,
   highCount,
   mediumCount,
   lowCount,
   suppressedCount:suppressed.length,
   alerts,
   active,
   suppressed,
   warnings:active
 }
}

// 2. Backward-compatible radarWarnings wrapper for existing callers & I2 test
export function radarWarnings(c){
 const res=evaluateSmartAlerts(c,c?.ext??null)
 return {
   status:res.status,
   highCount:res.highCount,
   mediumCount:res.mediumCount,
   lowCount:res.lowCount,
   warnings:res.active
 }
}

// 3. Helps decide: prioritized, mathematically grounded decision cards
// IMPORTANT (Counterexample 1): fresh-deposit amounts account for the expanding total base:
//   Reserve fresh deposit D = gap / (1 - r)   (510 / 0.85 = 600, NOT 510!)
//   Underweight fresh deposit D = gap / (1 - t) (850 / 0.75 = 1,133.33, NOT 850!)
export function decisionQueue(c){
 const exp=explainWealth(c)
 const v=c.v??{items:[],gross:0n}
 const f=c.f??{params:{stop:'20',tolerance:'5',reserve:'15'},targets:{}}
 const gross=v.gross??0n
 const decisions=[]

 // 1. Liquidity / Debt coverage (never silently drop Rial installments!)
 if(exp.liquidity.loans30dMissingFx){
   decisions.push({
     id:'fix-fx-for-loans',
     dedupeKey:'missing-fx-loans',
     priority:'high',
     score:95,
     basis:'data_fix',
     title:'ثبت نرخ دلار برای ارزیابی اقساط ریالی',
     rationale:'نرخ دلار ناموجود است و اقساط ریالی ۳۰ روز آینده نباید بدون تبدیل از محاسبه حذف شوند.',
     amountUsd:null,
     internalShiftUsd:null,
     route:'sources',
     actionLabel:'ثبت نرخ دلار'
   })
 }else if(exp.liquidity.freeLiquidityUsd<0n){
   decisions.push({
     id:'cover-loans',
     dedupeKey:'free-liq',
     priority:'high',
     score:90,
     basis:'liquidity_gap',
     title:'تأمین نقدینگی اقساط ۳۰ روز آینده',
     rationale:'اقساط پیش‌رو بیش از موجودی نقد فعلی است؛ پیش از سررسید نقدینگی را پوشش دهید.',
     amountUsd:-exp.liquidity.freeLiquidityUsd,
     internalShiftUsd:-exp.liquidity.freeLiquidityUsd,
     route:'loans',
     actionLabel:'بررسی اقساط'
   })
 }else if(gross>0n&&exp.liquidity.reserveGapUsd>0n){
   const freshDep=exp.liquidity.reserveFreshDepositUsd
   decisions.push({
     id:'topup-reserve',
     dedupeKey:'reserve-shortfall',
     priority:'medium',
     score:60,
     basis:'fresh_deposit',
     title:'تکمیل ذخیرهٔ نقدی با واریز تازه',
     rationale:'نقدینگی فعلی کمتر از هدف '+toNum(exp.liquidity.reserveTarget).toFixed(0)+'٪ است. با توجه به افزایش جمع کل سبد هنگام واریز تازه، مبلغ واریز لازم بیش از جابه‌جایی داخلی است.',
     amountUsd:freshDep??exp.liquidity.reserveGapUsd,
     internalShiftUsd:exp.liquidity.reserveGapUsd,
     route:'treasury',
     actionLabel:'مدیریت خزانه'
   })
 }

 // 2. Trim top overweight above stop% (internal shift — denominator unchanged)
 const stop=dec(String(f.params?.stop??'20'))
 if(gross>0n&&exp.daily.overConcentrated.length){
   const top=exp.daily.overConcentrated[0]
   const excessPct=top.weight-stop
   const trimUsd=div(mul(gross,excessPct),HUNDRED)
   if(trimUsd>0n){
     decisions.push({
       id:'trim-concentration',
       dedupeKey:'stop:'+top.id,
       priority:toNum(excessPct)>15?'high':'medium',
       score:toNum(excessPct)>15?84:65,
       basis:'internal_shift',
       title:'کاهش تمرکز در '+top.label,
       rationale:'وزن فعلی '+toNum(top.weight).toFixed(1)+'٪ از سقف '+toNum(stop).toFixed(0)+'٪ بیشتر است (مبلغ جابه‌جایی داخلی).',
       amountUsd:trimUsd,
       internalShiftUsd:trimUsd,
       route:'balance',
       actionLabel:'شبیه‌سازی بازتخصیص'
     })
   }
 }

 // 3. Deploy fresh cash to most underweight target (D = gap / (1 - target))
 if(gross>0n&&f.targets&&Object.keys(f.targets).length){
   const underweight=(v.items??[]).map(i=>{
     if(f.targets[i.id]==null)return null
     const tPct=dec(String(f.targets[i.id]))
     const targetUsd=div(mul(gross,tPct),HUNDRED)
     const internalGap=targetUsd-i.usd
     if(internalGap<=0n)return null
     const freshDeposit=tPct>=HUNDRED?null:div(internalGap,ONE-div(tPct,HUNDRED))
     return {id:i.id,label:i.label,internalGap,freshDeposit:freshDeposit??internalGap}
   }).filter(Boolean).sort((a,b)=>b.freshDeposit>a.freshDeposit?1:-1)
   if(underweight.length){
     const best=underweight[0]
     decisions.push({
       id:'deploy-underweight',
       dedupeKey:'drift:'+best.id,
       priority:'low',
       score:42,
       basis:'fresh_deposit',
       title:'هدایت واریز تازه به '+best.label,
       rationale:'بیشترین فاصلهٔ منفی نسبت به وزن هدف در این دارایی است؛ مبلغ واریز تازه با احتساب رشد جمع کل سبد محاسبه شده است.',
       amountUsd:best.freshDeposit,
       internalShiftUsd:best.internalGap,
       route:'balance',
       actionLabel:'بازتخصیص با پول تازه'
     })
   }
 }

 // 4. Backup action in private mode
 const bh=backupHealth(c.backupMeta)
 if(!f.demo&&(f.accounts?.length||f.assets?.length||f.entries?.length||f.wallets?.length)&&bh.overdue){
   decisions.push({
     id:'backup-now',
     dedupeKey:'backup-health',
     priority:'medium',
     score:72,
     basis:'backup',
     title:'ثبت نسخهٔ پشتیبان رمزگذاری‌شده',
     rationale:bh.status==='missing'?'پشتیبان رمزگذاری‌شده هنوز ثبت نشده است.':'بیش از ۷ روز از آخرین پشتیبان گذشته است.',
     amountUsd:null,
     internalShiftUsd:null,
     route:'settings',
     actionLabel:'تنظیمات پشتیبان'
   })
 }

 return decisions
}

// Top 3 Attention Items: unified, ranked, strictly deduplicated across alerts & decisions
export function topAttentionItems(c,ext=null,maxItems=3){
 const rank={high:0,medium:1,low:2}
 const smart=evaluateSmartAlerts(c,ext??c?.ext??null)
 const decisions=decisionQueue(c)
 const merged=new Map()

 for(const d of decisions){
   const raw=d.dedupeKey??d.id
   const key=raw.replace(/^(stop|drift):/,'asset:')
   if(merged.has(key)||isAlertSuppressed(ext??c?.ext??null,key)||isAlertSuppressed(ext??c?.ext??null,raw))continue
   merged.set(key,{
     id:key,
     severity:d.priority,
     score:d.score??50,
     category:d.basis==='backup'?'پشتیبان':d.basis==='data_fix'?'کیفیت داده':'اقدام',
     title:d.title,
     rationale:d.rationale,
     amountUsd:d.amountUsd,
     internalShiftUsd:d.internalShiftUsd,
     basis:d.basis,
     route:d.route,
     actionLabel:d.actionLabel
   })
 }

 for(const a of smart.active){
   const key=a.dedupeKey
   const existing=merged.get(key)
   if(existing){
     if(rank[a.severity]<rank[existing.severity]){
       existing.severity=a.severity
       existing.score=Math.max(existing.score,a.score)
     }
     continue
   }
   merged.set(key,{
     id:key,
     severity:a.severity,
     score:a.score,
     category:a.category,
     title:a.title,
     rationale:a.detail,
     amountUsd:null,
     internalShiftUsd:null,
     basis:'alert',
     route:a.route,
     actionLabel:a.actionLabel
   })
 }

 return [...merged.values()].sort((a,b)=>{
   if(rank[a.severity]!==rank[b.severity])return rank[a.severity]-rank[b.severity]
   return b.score-a.score
 }).slice(0,Math.max(0,maxItems))
}

// 4. Unified What-If delegation -> calls runScenarioStress (ONE calculation engine only!)
export function simulateDecision(c,scenario={}){
 const priceShock=dec(String(scenario.priceShockPct??'0'))
 const fxShock=dec(String(scenario.fxShockPct??'0'))
 if(priceShock<=dec('-100')||priceShock>dec('500'))throw Error('shock')
 if(fxShock<=dec('-100')||fxShock>dec('500'))throw Error('shock')

 const res=runScenarioStress(c,{
   shocks:{fxPct:fmt(fxShock)},
   singleAssetShock:scenario.assetId?{assetId:scenario.assetId,pct:fmt(priceShock)}:null,
   action:{
     assetId:scenario.assetId||'',
     cashDeltaUsd:String(scenario.cashDeltaUsd??'0'),
     tradeDeltaUsd:String(scenario.tradeDeltaUsd??'0')
   }
 })
 return {
   before:res.before,
   after:res.after,
   delta:{
     grossUsd:res.delta.grossUsd,
     netUsd:res.delta.netUsd,
     cashUsd:res.delta.cashUsd,
     liquidityPct:res.delta.liquidityPct,
     hhi:res.delta.hhi,
     breaches:res.delta.breaches
   },
   warnings:res.warnings,
   methodology:res.methodology,
   disclaimer:'شبیه‌سازی فرضی و بدون تغییر در داده‌های ذخیره‌شده؛ صرفاً برای بررسی حساسیت تصمیم پیش از اجرا و بدون قطعیت.'
 }
}

// Settle estimated sales before purchases. Solve for the investable total
// after both costs, then reconcile each rounded fee against the cash ledger.
export function rebalancePlan(items,targets,feePct,taxPct,cash='0',freshOnly=false){
 const fee=div(feePct,HUNDRED),tax=div(taxPct,HUNDRED)
 const weights=items.map(r=>dec(targets[r.id]??'0'))
 let free=dec(cash)
 if(sum(weights)!==HUNDRED||weights.some(v=>v<0n)||free<0n||
    fee<0n||tax<0n||tax>ONE/2n||fee+tax>=ONE)throw Error('targets')
 const gross=sum(items.map(r=>r.usd)),total=gross+free
 const expense=trade=>({
   charge:mul(trade<0n?-trade:trade,fee),
   tax:trade<0n?mul(-trade,tax):0n
 })
 const tradesAt=net=>items.map((r,i)=>net*weights[i]/HUNDRED-r.usd)
 let trades
 if(freshOnly){
   const budget=free*ONE/(ONE+fee)
   if(items.every(r=>r.usd>=0n)){
     trades=allocate(items.map((r,i)=>({id:r.id,value:r.usd,target:weights[i]})),budget).rows.map(r=>r.buy)
   }else{
     const gaps=tradesAt(gross+budget).map(x=>x>0n?x:0n)
     const need=sum(gaps)
     trades=gaps.map(x=>need?budget*x/need:0n)
   }
 }else{
   let low=0n,high=total
   const cost=net=>sum(tradesAt(net).map(trade=>{
     const e=expense(trade)
     return trade+e.charge+e.tax
   }))
   if(high<0n||cost(0n)>free)throw Error('cash')
   while(low<high){
     const mid=(low+high+1n)/2n
     if(cost(mid)<=free)low=mid
     else high=mid-1n
   }
   trades=tradesAt(low)
 }
 const rows=items.map((r,i)=>({...r,trade:trades[i]}))
   .sort((a,b)=>a.trade<b.trade?-1:a.trade>b.trade?1:0)
   .map(r=>{
     let trade=r.trade
     if(trade>0n&&trade+mul(trade,fee)>free)trade=free*ONE/(ONE+fee)
     const e=expense(trade)
     free-=trade+e.charge+e.tax
     return {...r,trade,...e,after:r.usd+trade,free}
   })
 const fees=sum(rows.map(r=>r.charge)),taxes=sum(rows.map(r=>r.tax))
 const after=sum(rows.map(r=>r.after))
 if(free<0n||after+free!==total-fees-taxes)throw Error('cash')
 return {rows,fees,taxes,free,after,net:after+free}
}
