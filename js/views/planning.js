import {h,button,field,form,row,stack,between,grid,panel,num,pct,table,when,today,n,toast,modal,close,select,tone,bar,pills,empty,confirmAction} from '../ui/dom.js'
import {classes,units,editor,remove,opts,money,age,dateField,download,names,now} from '../ui/financial.js'
import {dec,fmt,mul,div,sum,digits} from '../core/decimal.js'
import {dateAt,jalali,month,exchange,schedule,xirr,orders,csv,parseCSV} from '../core/books.js'
import {monthlyGrowth,shockFactor,forecast,simulation,goalsAt,radar} from '../core/finance.js'
import {chart,spark} from '../ui/chart.js'
import {calculate} from '../services/risk.js'
import {riskSummary} from '../services/analytics.js'
import {STRESS_PRESETS,runScenarioStress,compareScenarios} from '../services/scenarios.js'
import {contributionHistory,evaluateGoal,evaluateAllGoals,goalSlippageLabel} from '../services/goals.js'

const labels={annual:'بازده مؤثر سالانه ٪',inflation:'تورم مؤثر سالانه ٪',vol:'نوسان سالانه ٪',monthly:'واریز ماهانه دلار',duration:'افق ماه',
 reserve:'ذخیرهٔ فوری ٪',park:'پارک سرمایه ٪',levels:'تعداد پله',safety:'وزن امنیت',income:'وزن بازده',liquidity:'وزن نقدشوندگی',
 dip:'فاصلهٔ پله ٪',stop:'حد تمرکز ٪'}

function params(c,keys){
 return form(keys.map(k=>field(k,labels[k],c.f.params[k],'decimal')),v=>c.save(f=>{
   for(const k of keys)f.params[k]=fmt(v[k])
 }))
}
function projection(c,start,p){
 const rows=simulation(start??0n,p),end=rows.at(-1)
 return stack(h('p','muted','شبیه‌سازی آماری ۲۴۰ مسیر بر پایهٔ مفروضات ورودی (تضمین بازده آینده نیست) · میانه، صدک‌های ۱۰ و ۹۰، پول راکد و هدف حفظ قدرت خرید'),
   chart(rows,['mid','low','high','idle','real']),
   table(['محافظه‌کار','میانه','خوش‌بین','راکد','همگام تورم'],[[end.low,end.mid,end.high,end.idle,end.real].map(x=>money(c,x))]))
}

function openGoalPlanModal(c,goal){
 const base=c.f.params
 const current=c.ext?.goalPlans?.[goal.id]??{annual:base.annual,vol:base.vol,monthly:base.monthly,inflation:base.inflation}
 const f=form([
   field('annual','بازده مؤثر سالانه مفروض (٪)',current.annual,'decimal',true),
   field('vol','نوسان سالانه مفروض (٪)',current.vol,'decimal',true),
   field('monthly','پس‌انداز ماهانهٔ پایه (دلار)',current.monthly,'decimal',true),
   field('inflation','تورم سالانه مفروض (٪)',current.inflation,'decimal',true)
 ],async v=>{
   const annual=dec(digits(v.annual||'0')),vol=dec(digits(v.vol||'0')),monthly=dec(digits(v.monthly||'0')),inflation=dec(digits(v.inflation||'0'))
   if(annual<=-dec('75')||annual>dec('500')||vol<0n||vol>dec('100')||monthly<0n||inflation<=-dec('100'))throw Error()
   await c.saveExt(ext=>{
     ext.goalPlans=ext.goalPlans??{}
     ext.goalPlans[goal.id]={annual:fmt(annual),vol:fmt(vol),monthly:fmt(monthly),inflation:fmt(inflation)}
   })
   close()
 },'ذخیرهٔ مفروضات این هدف')
 const resetBtn=button('بازگشت به مفروضات عمومی',async()=>{
   await c.saveExt(ext=>{if(ext.goalPlans)delete ext.goalPlans[goal.id]})
   close()
 },'flat')
 modal('مفروضات برنامه‌ریزی: '+goal.name,stack(
   h('small','muted','این مفروضات در کلید مستقل ذخیره می‌شوند تا سازگاری پشتیبان‌های قدیمی v3 کاملاً حفظ شود.'),
   f,resetBtn))
}

// Item 3: Goals & Planning Engine (exact deadline horizon, empirical probability band, what-if sliders)
export function goals(c){
 const hist=contributionHistory(c)
 const evaluated=evaluateAllGoals(c,c.ext)
 let selectedId=evaluated[0]?.id??null
 const labBox=stack()

 const renderLab=()=>{
   const goal=c.f.goals.find(g=>g.id===selectedId)??c.f.goals[0]
   if(!goal){
     labBox.replaceChildren(empty('برای تحلیل احتمالی و شبیه‌ساز «چه می‌شود اگر»، ابتدا یک هدف مالی ثبت کنید.'))
     return
   }
   selectedId=goal.id
   const baseEval=evaluateGoal(c,goal,c.ext,{historyOverride:hist})

   const extraMonthlyInput=h('input','slider');extraMonthlyInput.type='range';extraMonthlyInput.min='0';extraMonthlyInput.max='2000';extraMonthlyInput.step='25';extraMonthlyInput.value='0'
   extraMonthlyInput.setAttribute('aria-label','افزایش پس‌انداز ماهانه به دلار')
   const extraMonthsInput=h('input','slider');extraMonthsInput.type='range';extraMonthsInput.min='0';extraMonthsInput.max='60';extraMonthsInput.step='1';extraMonthsInput.value='0'
   extraMonthsInput.setAttribute('aria-label','تمدید مهلت هدف به ماه')

   const extraMonthlyVal=h('span'),extraMonthsVal=h('span'),out=stack()
   const update=()=>{
     const exM=extraMonthlyInput.value,exMo=Number(extraMonthsInput.value)
     const res=evaluateGoal(c,goal,c.ext,{extraMonthlyUsd:exM,extraMonths:exMo,historyOverride:hist})
     extraMonthlyVal.replaceChildren(money(c,dec(exM),'USD'))
     extraMonthsVal.textContent=n(String(exMo),0)+' ماه (مهلت: '+when(res.effectiveDeadline)+')'

     const probBox=res.probability.status==='ok'
       ?h('div','kpiCard',
           h('small','','بازهٔ احتمال (از سابقهٔ واقعی)'),
           h('strong',res.probability.midPct>=70?'gain':res.probability.midPct>=40?'warn':'loss',
             n(String(res.probability.lowPct),0)+'٪ تا '+n(String(res.probability.highPct),0)+'٪'),
           h('small','muted','میانه: '+n(String(res.probability.midPct),0)+'٪ · '+n(String(res.probability.observedMonths),0)+' ماه داده'))
       :h('div','kpiCard',
           h('small','','بازهٔ احتمال (از سابقهٔ پس‌انداز)'),
           h('strong','warn',res.probability.label),
           h('small','muted',res.probability.basis))

     const chartView=res.projection&&res.projection.rows.length>1
       ?stack(
           h('small','muted','افق نمودار دقیقاً برابر مهلت هدف ('+n(String(res.projection.horizonMonths),0)+' ماه) · ۲۴۰ مسیر تا '+when(res.effectiveDeadline)+' · تا ۳۱ روز یک واریز و پس از آن ماه‌های تقویمی با احتساب ماه ناقص'),
           chart(res.projection.rows,['mid','low','high','idle','real']),
           table(['محافظه‌کار (صدک ۱۰)','میانه (صدک ۵۰)','خوش‌بین (صدک ۹۰)','پول راکد','همگام تورم'],
             [[res.projection.low,res.projection.mid,res.projection.high,res.projection.idle,res.projection.real].map(x=>money(c,x,'USD'))]))
       :empty('برای رسم مسیر هدف، نرخ ارز و مهلت آینده لازم است.')

     out.replaceChildren(
       h('div','kpiStrip',
         h('div','kpiCard',h('small','','پس‌انداز ماهانهٔ لازم در مهلت جدید'),
           money(c,res.requiredMonthlyUsd,'USD'),
           h('small','muted','افق: '+n(String(res.horizonMonths),0)+' ماه')),
         h('div','kpiCard',h('small','','پس‌انداز ماهانهٔ برنامه‌ریزی‌شده'),
           money(c,res.plannedMonthlyUsd,'USD'),
           res.gapMonthlyUsd!=null?h('small','muted',res.gapMonthlyUsd>0n?row('کسری:',money(c,res.gapMonthlyUsd,'USD','loss')):row('مازاد:',money(c,-res.gapMonthlyUsd,'USD','gain'))):null),
         probBox,
         h('div','kpiCard',h('small','','وضعیت مسیر'),
           h('strong',res.slippage==='on_track'||res.slippage==='achieved'?'gain':res.slippage==='slipping'?'warn':'loss',goalSlippageLabel(res.slippage)),
           res.negativeStart?h('small','warn','ثروت خالص فعلی منفی است؛ از صفر + جبران بدهی محاسبه شد.'):h('small','muted','پیشرفت فعلی: '),!res.negativeStart?pct(res.progressPct,'muted'):null)),
       res.probability.status==='ok'?h('small','muted',res.probability.basis):null,
       chartView,
       h('small','muted',res.disclaimer))
   }
   extraMonthlyInput.oninput=update
   extraMonthsInput.oninput=update

   const assumpRow=h('div','intelBrief',
     between(
       row(h('strong','',goal.name),
         h('span','badge '+(baseEval.assumptions.isCustom?'accent':'muted'),baseEval.assumptions.isCustom?'مفروضات اختصاصی هدف':'مفروضات عمومی')),
       button('ویرایش مفروضات این هدف',()=>openGoalPlanModal(c,goal),'flat')),
     row('بازده مفروض:',pct(baseEval.assumptions.annual,'muted'),
       '· نوسان:',pct(baseEval.assumptions.vol,'muted'),
       '· تورم:',pct(baseEval.assumptions.inflation,'muted'),
       '· پس‌انداز پایه:',money(c,dec(baseEval.assumptions.monthly),'USD'),
       '· افق دقیق:',n(String(baseEval.baseMonths),0)+' ماه'))

   const sliders=h('div','sliderGrid',
     h('label','sliderBox',between('افزایش پس‌انداز ماهانه',extraMonthlyVal),extraMonthlyInput),
     h('label','sliderBox',between('تمدید مهلت هدف',extraMonthsVal),extraMonthsInput))

   labBox.replaceChildren(assumpRow,sliders,out)
   update()
 }

 const goalRows=evaluated.map(g=>{
   const rawGoal=c.f.goals.find(x=>x.id===g.id)
   return [
     g.name,
     when(g.deadline)+' ('+n(String(g.baseMonths),0)+' ماه)',
     money(c,g.targetUsd,'USD'),
     pct(g.progressPct,'muted'),
     money(c,g.requiredMonthlyUsd,'USD'),
     g.probability.status==='ok'
       ?n(String(g.probability.lowPct),0)+'٪ تا '+n(String(g.probability.highPct),0)+'٪'
       :h('span','badge warn',g.probability.label),
     h('span','badge '+(g.slippage==='on_track'||g.slippage==='achieved'?'gain':g.slippage==='slipping'?'warn':'loss'),goalSlippageLabel(g.slippage)),
     row(
       button('تحلیل',()=>{selectedId=g.id;renderLab()},'flat'),
       button('مفروضات',()=>openGoalPlanModal(c,rawGoal),'flat'),
       button('ویرایش',()=>editor(c,'goals','ویرایش هدف',[['name','عنوان'],['amount','مبلغ دلار','decimal'],['date','مهلت','date']],rawGoal),'flat'),
       remove(c,'goals',g.id))
   ]
 })

 renderLab()
 return grid(
   panel(12,'موتور اهداف مالی (افق دقیق برابر مهلت هر هدف)',stack(
     button('هدف جدید',()=>editor(c,'goals','هدف',[['name','عنوان'],['amount','مبلغ دلار','decimal'],['date','مهلت','date']]),'primary','plus'),
     table(['نام','مهلت (افق)','مبلغ','پیشرفت','پس‌انداز ماهانهٔ لازم','بازهٔ احتمال','وضعیت','عملیات'],goalRows,'مبلغ و تاریخ هدف را ثبت کنید.'))),
   panel(12,'آزمایشگاه «چه می‌شود اگر» و بازهٔ احتمال هدف',labBox),
   panel(12,'مفروضات عمومی سالانه (ذخیرهٔ سازگار با نسخه‌های قبل)',params(c,['annual','vol','monthly','inflation','duration'])))
}

export function treasury(c){
 const cash=sum(c.v.items.filter(a=>['cash','bank','broker'].includes(a.kind)).map(a=>a.usd))
 const p=c.f.params,annual=mul(cash,p.annual)/100n,out=stack()
 const f=form([field('amount','سرمایهٔ دلار',fmt(cash),'decimal'),field('style','ریسک',[['0','پایه'],['10','محافظه‌کار · ۱۰٪ ذخیره بیشتر'],['-10','جسور · ۱۰٪ ذخیره کمتر']]),
   field('months','افق ماه',p.duration,'decimal')],v=>{
   const reserve=mul(v.amount,dec(p.reserve)+dec(v.style))/100n,park=mul(v.amount,p.park)/100n
   const dry=dec(v.amount)-reserve-park,count=+p.levels,duration=+digits(v.months)
   if(reserve<0n||dry<0n||!Number.isInteger(duration)||duration<1||duration>120)throw Error()
   const part=dry/BigInt(count)
   out.replaceChildren(table(['ذخیرهٔ فوری','درآمد ثابت و طلا','نقد آمادهٔ ورود'],[[reserve,park,dry].map(x=>money(c,x))]),
     table(['پله','زمان','مبلغ'],Array.from({length:count},(_,i)=>[n(String(i+1)),when(month(today(),Math.floor(i*duration/count))),
       money(c,i===count-1?dry-part*BigInt(i):part)])),projection(c,v.amount,{...p,duration}))
 },'محاسبهٔ تخصیص')
 queueMicrotask(()=>{if(f.isConnected)f.requestSubmit()})
 return grid(panel(12,'هزینهٔ فرصت نقد راکد',row('نقد',money(c,cash),'ماه',money(c,mul(cash,monthlyGrowth(p.annual)-dec('1'))),'سال',money(c,annual))),
   panel(12,'مفروضات قابل تغییر',params(c,['annual','inflation','vol','monthly','reserve','park','levels'])),
   panel(12,'خزانه و ورود پلکانی',stack(f,out)))
}

export function opportunities(c){
 const p=c.f.params,ks=['income','safety','liquidity'],total=sum(ks.map(k=>p[k]))
 function edit(r){editor(c,'opportunities','فرصت سرمایه‌گذاری',[['name','عنوان'],['income','امتیاز بازده','decimal'],
   ['safety','امنیت','decimal'],['liquidity','نقدشوندگی','decimal']],r)}
 const list=c.f.opportunities.map(r=>({...r,score:total?div(sum(ks.map(k=>mul(r[k],p[k]))),total):0n})).sort((a,b)=>a.score>b.score?-1:1)
 return grid(panel(12,'امتیاز از صد · میانگین وزنی',stack(params(c,ks),row(button('افزودن فرصت',()=>edit())),
   table(['عنوان','بازده','امنیت','نقدشوندگی','امتیاز',''],list.map(r=>[r.name,...ks.map(k=>num(r[k])),num(r.score),
     row(button('ویرایش',()=>edit(r)),remove(c,'opportunities',r.id))]),'امتیاز هر معیار را از صفر تا صد وارد کنید.'))),
   panel(12,'رادار خرید · میانگین سقف و میانگین قیمت ۳۰ روز اخیر با تخفیف پلکانی',stack(params(c,['dip']),
    table(['دارایی','پله','میانگین','سقف','سطح','فاصله'],radar(c.history,p.dip).map(r=>[r.id,n(String(r.step)),num(r.avg),num(r.high),
      num(r.zone,r.id==='USDT'?'IRT':'USD'),pct(r.dist)]),'برای رادار حداقل هفت قیمت روزانه لازم است.'))))
}

// Item 2: Unified Scenario & Stress Lab on #risk (single system replacing parallel What-If simulator!)
export function risk(c){
 const result=stack(),matrix=stack(),compareBox=stack(),v=c.v
 const rs=riskSummary(c)
 const summaryPanel=panel(12,'خلاصهٔ ریسک پرتفوی',stack(
   h('small','muted','شاخص‌های زیر بر پایهٔ داده‌های ثبت‌شدهٔ موجود محاسبه شده‌اند و پیش‌بینی قطعی آینده نیستند.'),
   h('div','kpiStrip',
     h('div','kpiCard',
       h('small','','تمرکز پرتفوی (HHI و سهم برتر)'),
       h('strong','',rs.concentration.hhi!=null?rs.concentration.tier+' · HHI '+n(String(rs.concentration.hhi),0):'ناموجود'),
       h('small','muted',rs.concentration.top1?
         row('دارایی اول: '+rs.concentration.top1.label,pct(rs.concentration.top1.w.toFixed(1),'muted'),'· ۳ دارایی اول:',pct(rs.concentration.top3.toFixed(1),'muted'),'· '+n(String(rs.concentration.breaches),0)+' نقض سقف'):
         'دارایی ارزش‌گذاری‌شده ثبت نشده است.')),
     h('div','kpiCard',
       h('small','','نوسان سالانهٔ تحقق‌یافته'),
       h('strong','',rs.volatility.annualizedPct!=null?n(rs.volatility.annualizedPct.toFixed(2),2)+'٪':'دادهٔ کافی نیست'),
       h('small','muted',rs.volatility.from&&rs.volatility.to?
         'بازه: '+when(rs.volatility.from)+' تا '+when(rs.volatility.to)+' ('+n(String(rs.volatility.observations),0)+' بازده روزانه'+(rs.volatility.hasGap?' · پس از وقفه':'')+')':
         'حداقل ۵ مشاهدهٔ پیوسته لازم است.')),
     h('div','kpiCard',
       h('small','','بیشترین افت ثبت‌شده (Drawdown)'),
       h('strong',rs.drawdown.worstPct?'loss':'muted',rs.drawdown.worstPct!=null?'−'+n(rs.drawdown.worstPct.toFixed(2),2)+'٪':'ناموجود'),
       h('small','muted',rs.drawdown.from&&rs.drawdown.trough?
         when(rs.drawdown.from)+' ← '+when(rs.drawdown.trough)+(rs.drawdown.hasGap?' · بخش پیوسته':''):
         rs.drawdown.rangeFrom?'بدون افت در بازهٔ '+when(rs.drawdown.rangeFrom)+' تا '+when(rs.drawdown.rangeTo):'سابقهٔ پیوسته موجود نیست.')))))

 // Editable unified scenario state
 let current={
   crypto:STRESS_PRESETS.all.crypto,
   stock:STRESS_PRESETS.all.stock,
   gold:STRESS_PRESETS.all.gold,
   fx:STRESS_PRESETS.all.fx,
   loanRate:STRESS_PRESETS.all.loanRate,
   assetId:'',
   cutUsd:'0',
   cashDeltaUsd:'0'
 }

 const assetOpts=[['','بدون اقدام پیش از شوک'],...v.items.filter(i=>!['cash','bank','broker'].includes(i.kind)).map(i=>[i.id,i.label])]
 const fCrypto=field('a0','رمزارز ٪ (مبنای USD)',current.crypto,'decimal')
 const fStock=field('a1','سهام تهران ٪ (مبنای IRT)',current.stock,'decimal')
 const fGold=field('a2','طلا و سکه ٪ (مبنای IRT)',current.gold,'decimal')
 const fFx=field('a3','تغییر نرخ دلار ٪',current.fx,'decimal')
 const fLoan=field('a4','شوک نرخ سود وام (واحد درصد · اقساط آینده)',current.loanRate,'decimal')
 const fAsset=field('assetId','دارایی هدف برای کاهش فرضی',current.assetId,assetOpts)
 const fCut=field('cutUsd','مبلغ کاهش / فروش فرضی (دلار)',current.cutUsd,'decimal')
 const fCash=field('cashDeltaUsd','واریز (+) یا برداشت (−) نقد فرضی (دلار)',current.cashDeltaUsd,'decimal')
 const fName=field('scName','نام سناریو برای ذخیره','','text')

 const inputsBox=h('div','actions',fCrypto,fStock,fGold,fFx,fLoan,fAsset,fCut,fCash)
 const scOut=stack()

 const readInputs=()=>({
   crypto:digits(fCrypto.querySelector('input').value||'0')||'0',
   stock:digits(fStock.querySelector('input').value||'0')||'0',
   gold:digits(fGold.querySelector('input').value||'0')||'0',
   fx:digits(fFx.querySelector('input').value||'0')||'0',
   loanRate:digits(fLoan.querySelector('input').value||'0')||'0',
   assetId:fAsset.querySelector('select').value,
   cutUsd:digits(fCut.querySelector('input').value||'0')||'0',
   cashDeltaUsd:digits(fCash.querySelector('input').value||'0')||'0'
 })

 const loadInputs=s=>{
   fCrypto.querySelector('input').value=s.crypto??'0'
   fStock.querySelector('input').value=s.stock??'0'
   fGold.querySelector('input').value=s.gold??'0'
   fFx.querySelector('input').value=s.fx??'0'
   fLoan.querySelector('input').value=s.loanRate??'0'
   fAsset.querySelector('select').value=s.assetId??''
   fCut.querySelector('input').value=s.cutUsd??'0'
   fCash.querySelector('input').value=s.cashDeltaUsd??'0'
   draw()
 }

 function draw(){
   try{
     current=readInputs()
     if(dec(current.cutUsd)<0n||(!current.assetId&&dec(current.cutUsd)>0n))throw Error('cut')
     const res=runScenarioStress(c,{
       shocks:{crypto:current.crypto,stock:current.stock,gold:current.gold,fx:current.fx,loanRate:current.loanRate},
       action:{assetId:current.assetId,cutUsd:current.cutUsd,cashDeltaUsd:current.cashDeltaUsd}
     })
     saveBtn.disabled=false
     const warns=res.warnings.map(w=>h('div','strip '+(w.severity==='high'?'loss':'warn'),w.message))
     const kpis=h('div','kpiStrip',
       h('div','kpiCard',h('small','','ثروت خالص فوری (قبل ← بعد)'),
         row(money(c,res.before.net,'USD'),h('span','muted','←'),money(c,res.after.net,'USD',tone(res.delta.netUsd))),
         h('small','muted',row('تغییر:',money(c,res.delta.netUsd,'USD',tone(res.delta.netUsd)),res.delta.netPct!=null?pct(res.delta.netPct):null))),
       h('div','kpiCard',h('small','','ثروت خالص پس از شوک (تومان)'),
         num(res.afterNetIrt,'تومان',0,tone(res.delta.netIrt)),
         h('small','muted','نرخ دلار جدید: '),res.fx.after!=null?num(res.fx.after,'تومان',0):'ناموجود'),
       h('div','kpiCard',h('small','','بازهٔ ۱۲ ماهه پس از شوک (بدون قطعیت)'),
         res.range12m?row(money(c,res.range12m.low,'USD'),h('span','muted','تا'),money(c,res.range12m.high,'USD')):'ناموجود',
         h('small','muted',res.range12m?row('میانه:',money(c,res.range12m.mid,'USD')):'نرخ ارز لازم است.')),
       h('div','kpiCard',h('small','','تمرکز HHI و نقدینگی'),
         h('strong','',n(String(res.before.hhi),0)+' ← '+n(String(res.after.hhi),0)),
         h('small','muted',n(String(res.before.breaches),0)+' ← '+n(String(res.after.breaches),0)+' نقض سقف · نقد: '+n(res.after.liquidityPct.toFixed(1),1)+'٪')),
       h('div','kpiCard',h('small','','اثر نرخ سود وام (فقط اقساط آینده)'),
         res.loans.impacts.length
           ?(res.loans.missingFx?h('span','warn','ناموجود · نرخ دلار'):money(c,res.loans.deltaFutureInterestUsd,'USD',tone(res.loans.deltaFutureInterestUsd)))
           :h('span','muted','وام فعالی نیست'),
         res.loans.impacts.length?h('small','muted',n(String(res.loans.totalDoneInstallmentsUnchanged),0)+' قسط گذشته دست‌نخورده است'):null))

     const allocRows=res.allocationShift.map(a=>[
       classes[a.kind]??a.kind,
       money(c,a.beforeUsd,'USD'),
       money(c,a.afterUsd,'USD'),
       pct(a.beforePct.toFixed(1),'muted'),
       pct(a.afterPct.toFixed(1),'muted'),
       pct(a.deltaPct.toFixed(1))
     ])
     const goalRows=res.goalsImpact.map(g=>[
       g.name,
       pct(g.beforePct,'muted'),
       pct(g.afterPct,'muted'),
       money(c,g.reqAfter,'USD'),
       g.rangeAtDeadline?row(money(c,g.rangeAtDeadline.low,'USD'),'تا',money(c,g.rangeAtDeadline.high,'USD')):'ناموجود'
     ])
     const loanRows=res.loans.impacts.map(l=>[
       l.name,
       n(String(l.doneCount),0)+' (دست‌نخورده)',
       n(String(l.remainingCount),0)+' قسط آینده',
       pct(l.oldRate,'muted'),
       pct(l.newRate,'muted'),
       money(c,l.deltaMonthlyPayment,l.ccy,tone(l.deltaMonthlyPayment)),
       money(c,l.deltaFutureInterest,l.ccy,tone(l.deltaFutureInterest))
     ])

     const methodBox=h('div','intelBrief',
       h('strong','','مبنای ارزی و ترتیب اعمال شوک‌ها (دارایی‌های دلاری هرگز دو بار متأثر نمی‌شوند)'),
       ...res.methodology.multiplicationOrder.map(line=>h('small','muted',line)),
       h('small','muted',res.disclaimer))

     scOut.replaceChildren(stack(
       warns,
       kpis,
       methodBox,
       allocRows.length?stack(h('h3','','اثر بر تخصیص سبد'),
         table(['گروه','قبل','بعد','وزن قبل','وزن بعد','تغییر وزن'],allocRows)):null,
       loanRows.length?stack(h('h3','','اثر شوک نرخ سود فقط بر اقساط باقی‌ماندهٔ آینده'),
         table(['وام','اقساط گذشته','اقساط آینده','نرخ فعلی','نرخ جدید','تغییر قسط ماهانه','تغییر کل سود آینده'],loanRows)):null,
       goalRows.length?stack(h('h3','','اثر بر اهداف مالی'),
         table(['هدف','پیشرفت قبل','پیشرفت بعد','پس‌انداز ماهانهٔ لازم جدید','بازهٔ برآوردی در مهلت'],goalRows)):null))
   }catch{
     saveBtn.disabled=true
     scOut.replaceChildren(h('p','loss','نرخ ارز و ورودی‌ها را بررسی کنید.'))
   }
 }

 const renderComparison=()=>{
   const saved=c.ext?.scenarios??[]
   const compared=compareScenarios(c,saved)
   const rows=compared.map(({scenario:s,result:r,error})=>[
     s.name,
     'رمزارز '+s.shocks.crypto+'٪ · بورس '+s.shocks.stock+'٪ · طلا '+s.shocks.gold+'٪ · دلار '+s.shocks.fx+'٪ · وام '+s.shocks.loanRate+'٪',
     error?'خطا':money(c,r.after.net,'USD',tone(r.delta.netUsd)),
     error?'—':money(c,r.delta.netUsd,'USD',tone(r.delta.netUsd)),
     error?'—':r.delta.netPct!=null?pct(r.delta.netPct):'—',
     error?'—':n(String(r.after.hhi),0),
     error?'—':r.loans.missingFx?'ناموجود':money(c,r.loans.deltaFutureInterestUsd,'USD'),
     row(
       button('بارگذاری',()=>loadInputs({...s.shocks,...s.action}),'flat'),
       button('حذف',()=>confirmAction(()=>c.saveExt(ext=>{ext.scenarios=ext.scenarios.filter(x=>x.id!==s.id)})),'flat loss'))
   ])
   compareBox.replaceChildren(
     table(['نام سناریو','شوک‌ها','ثروت پس از شوک','تغییر دلاری','تغییر درصدی','HHI پس از شوک','تغییر سود آیندهٔ وام','عملیات'],rows,
       'هنوز سناریویی ذخیره نشده است؛ از دکمهٔ «ذخیرهٔ این سناریو» استفاده کنید.'))
 }

 inputsBox.oninput=draw
 const saveBtn=button('ذخیرهٔ این سناریو برای مقایسه',async()=>{
   const name=(fName.querySelector('input').value||'').trim()
   if(!name){toast('یک نام برای سناریو وارد کنید.');return}
   const cur=readInputs()
   await c.saveExt(ext=>{
     ext.scenarios=[{
       id:crypto.randomUUID(),
       name:name.slice(0,80),
       createdAt:now(),
       shocks:{crypto:cur.crypto,stock:cur.stock,gold:cur.gold,fx:cur.fx,loanRate:cur.loanRate},
       action:{assetId:cur.assetId,cutUsd:cur.cutUsd,cashDeltaUsd:cur.cashDeltaUsd},
       note:''
     },...(ext.scenarios??[])]
   })
   fName.querySelector('input').value=''
   toast('سناریو ذخیره شد.')
 },'primary')

 result.replaceChildren(stack(
   select(Object.entries(STRESS_PRESETS).map(([k,a])=>[k,a.label]),'all',k=>{
     const p=STRESS_PRESETS[k];loadInputs({...current,crypto:p.crypto,stock:p.stock,gold:p.gold,fx:p.fx,loanRate:p.loanRate})
   },'سناریو'),
   inputsBox,
   row(fName,saveBtn),
   scOut))
 draw()
 renderComparison()

 async function recalc(days){
   const series=Object.fromEntries(c.ids.map(id=>[id,c.history.map(r=>({date:r.date,value:r.prices[id]}))]))
   series.portfolio=c.points.map(p=>({date:p.date,value:p.twr}))
   matrix.replaceChildren(h('div','skeleton'))
   try{
     const r=await calculate(series,+days)
     const keys=Object.keys(series).filter(k=>r.risk[k])
     const label=k=>k==='portfolio'?'سبد':k
     matrix.replaceChildren(table(['نام','نوسان سالانه',...keys.map(label)],keys.map(k=>[label(k),pct((r.risk[k].volatility*100).toFixed(4),'muted'),
       ...keys.map(j=>{
         const x=r.matrix[k][j]
         return typeof x==='number'?h('span',x<0?'cold':'warm',n(x.toFixed(5))):'—'
       })]),'برای محاسبه به سابقهٔ قیمت نیاز است.'))
   }catch{matrix.replaceChildren(button('تلاش دوباره',()=>recalc(days)))}
 }
 recalc(90)

 return grid(summaryPanel,
  panel(12,'آزمایشگاه یکپارچهٔ سناریو و آزمون تنش (یک سیستم واحد)',result),
  panel(12,'مقایسهٔ کنارهم سناریوهای ذخیره‌شده',compareBox),
  panel(12,'تمرکز دارایی',params(c,['stop']),v.items.filter(r=>v.gross&&div(r.usd,v.gross)*100n>dec(c.f.params.stop)).map(r=>
    row(h('span','warn',r.label),pct(div(r.usd,v.gross)*100n,'warn')))),
  panel(12,'همبستگی بازده · حداقل ۳۰ مشاهده',select(['30','90','180'],'90',recalc,'روز'),matrix),
  panel(12,'شبیه‌سازی مونت‌کارلو (احتمالی، بدون قطعیت)',params(c,['annual','monthly','duration','vol','inflation']),v.net==null?null:projection(c,v.net,c.f.params)))
}
