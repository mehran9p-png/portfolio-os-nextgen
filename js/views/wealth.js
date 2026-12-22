import {chip,insights,attentionPanel,hero,allocation,welcome} from '../ui/studio.js'
import {entry} from './books.js'
import {h,button,field,form,row,stack,between,grid,panel,num,pct,table,when,today,n,toast,modal,close,select,tone,bar,pills,empty,confirmAction} from '../ui/dom.js'
import {classes,units,editor,remove,opts,money,age,dateField,download,names,now} from '../ui/financial.js'
import {dec,fmt,mul,div,sum,digits} from '../core/decimal.js'
import {dateAt,jalali,month,exchange,xirrDetail} from '../core/books.js'
import {chart} from '../ui/chart.js'
import {drawdown} from '../core/ledger.js'
import {dailyBreakdown,monthlyBreakdown,performanceAttribution} from '../services/analytics.js'
import {rebalancePlan,explainWealth,evaluateSmartAlerts,topAttentionItems,allocationDrift} from '../services/intelligence.js'
import {evaluateAllGoals,goalSlippageLabel} from '../services/goals.js'
import {createDecision,computeDecisionComparison,reviewDecision,dismissAlert,snoozeAlert,restoreAllAlerts} from '../services/workspace.js'

const ONE=dec('1')
const HUNDRED=dec('100')

function returns(c,days){
 const xs=c.points.slice(-days-1),a=xs[0],b=xs.at(-1)
 if(xs.length<=days||xs.some(r=>r.usd==null)||xs.slice(1).some(r=>r.flow==null))return null
 return b.usd-a.usd-sum(xs.slice(1).map(r=>r.flow))
}
function summary(c,points){
 const gap=points.findLastIndex(r=>r.usd==null||r.flow==null||r.twr==null)
 const xs=points.slice(gap+1),first=xs[0],last=xs.at(-1),d=drawdown(xs)
 if(xs.length<2||!first?.usd||last.usd==null||xs.some(r=>r.usd==null||r.flow==null))return empty('برای بازده، سابقهٔ پیوستهٔ قیمت و جریان پول لازم است.')
 const {rate,reason}=xirrDetail([{date:first.date,amount:-first.usd},...xs.slice(1).map(r=>({date:r.date,amount:-r.flow})),{date:last.date,amount:last.usd}])
 const metric=(title,val,hint)=>{
   const el=stack(h('small','',title),val)
   if(hint)el.title=hint
   return el
 }
 return h('div','periodSummary',
   gap>=0?h('small','wide','بازهٔ پیوسته از '+when(first.date)):null,
   metric('بازده سرمایه‌گذاری',pct(first.twr?div(last.twr-first.twr,first.twr)*100n:null),'بدون درآمد و هزینه'),
   metric('بازده پول‌وزن سالانه',rate==null?h('small','muted','ناموجود · '+reason):pct(rate*100n),'XIRR'),
   metric('بیشترین افت',pct(-d.worst*100n),d.from?when(d.from)+' تا '+when(d.trough):null))

}

function decompositionPanel(c){
 const box=stack()
 const show=mode=>{
   const d=mode==='month'?monthlyBreakdown(c):dailyBreakdown(c)
   const isMonth=mode==='month'
   const kpis=h('div','kpiStrip',
     h('div','kpiCard',h('small','',isMonth?'اثر خالص قیمت (۳۰ روز)':'اثر قیمت امروز'),
       money(c,d.grossPriceEffectUsd??d.priceEffect,'USD',tone(d.grossPriceEffectUsd??d.priceEffect)),
       d.feesUsd!=null&&d.feesUsd>0n?h('small','muted','خالص پس از کارمزد: ',money(c,d.priceEffect,'USD')):null),
     h('div','kpiCard',h('small','','جریان نقدی خارجی (واریز/برداشت)'),
       money(c,d.netFlow,'USD',tone(d.netFlow))),
     h('div','kpiCard',h('small','','کارمزد و گس'),
       d.feesIncomplete?h('span','warn','ناقص · نرخ ارز مفقود'):money(c,d.feesUsd,'USD',d.feesUsd>0n?'loss':'muted')),
     h('div','kpiCard',h('small','',isMonth?'تغییر کل ماه':'تغییر کل امروز'),
       money(c,d.totalChange,'USD',tone(d.totalChange))))

   const reconNote=d.fromDate&&d.toDate
     ?'بازه: '+when(d.fromDate)+' تا '+when(d.toDate)+(d.hasGap?' (بخش پیوسته پس از وقفه)':'')+
      (d.reconciled?' · تطبیق کامل: اثر قیمت + جریان نقدی − کارمزد = تغییر کل':' · تطبیق ناقص به‌علت نبود قیمت یا نرخ کارمزد')+
      (!isMonth&&d.missingCount?' · '+n(String(d.missingCount),0)+' دارایی بدون قیمت دیروز':'')
     :'برای تفکیک '+ (isMonth?'ماهانه':'روزانه') +'، سابقهٔ پیوستهٔ قیمت لازم است.'

   if(!isMonth){
     const rows=(d.byClass??[]).map(g=>[
       classes[g.kind]??g.label??g.kind,
       g.isResidual?'—':money(c,g.usd,'USD'),
       g.priced?money(c,g.pnlUsd,'USD',tone(g.pnlUsd)):'ناموجود',
       g.isResidual?'تطبیق با اثر قیمت':g.missing?'ناقص · '+n(String(g.missing),0)+' مورد بدون قیمت دیروز':'پوشش کامل ('+n(String(g.priced),0)+')'
     ])
     box.replaceChildren(
       between(h('h2','','تفکیک تغییر ثروت'),pills(['روزانه','ماهانه'],isMonth?'ماهانه':'روزانه',x=>show(x==='ماهانه'?'month':'day'))),
       h('small','muted',reconNote),
       kpis,
       rows.length?table(['گروه دارایی','ارزش فعلی','سود/زیان قیمتی امروز','وضعیت داده'],rows):null)
   }else{
     const rows=(d.attribution??[]).map(g=>[
       classes[g.kind]??g.kind,
       g.priced?money(c,g.startUsd,'USD'):'ناموجود',
       money(c,g.endUsd,'USD'),
       g.priced?money(c,g.pnlUsd,'USD',tone(g.pnlUsd)):'ناموجود',
       pct(g.returnPct),
       g.missing?'ناقص · '+n(String(g.missing),0)+' بدون قیمت':'کامل'
     ])
     box.replaceChildren(
       between(h('h2','','تفکیک تغییر ثروت'),pills(['روزانه','ماهانه'],isMonth?'ماهانه':'روزانه',x=>show(x==='ماهانه'?'month':'day'))),
       h('small','muted',reconNote),
       kpis,
       d.portfolioTwr!=null?row('بازده TWR بازهٔ پیوسته:',pct(d.portfolioTwr)):null,
       rows.length?table(['گروه دارایی','ابتدای دوره','فعلی','سود/زیان دوره','بازده گروه','وضعیت'],rows):null)
   }
 }
 show('day')
 const section=panel(12,null,box)
 section.classList.add('breakdown')
 return section
}

function intelligencePanel(c){
 const exp=explainWealth(c)
 const drift=exp.allocation
 const rw=exp.runway
 const db=exp.debt
 const liq=exp.liquidity

 const runwayText=()=>{
   if(rw.status==='missing_fx')return h('strong','warn','ناموجود · نرخ دلار')
   if(rw.status==='no_expenses')return h('strong','muted','هزینهٔ ماهانه ثبت نشده')
   if(rw.status==='negative_cash')return h('strong','loss','نقدینگی منفی')
   if(rw.status==='zero_cash')return h('strong','loss','۰ ماه')
   return row(num(rw.runwayMonths,'ماه',1,rw.runwayMonths<dec('3')?'loss':rw.runwayMonths<dec('6')?'warn':'gain'))
 }
 const debtText=()=>{
   if(db.missingFx)return h('strong','warn','ناموجود · نرخ دلار')
   if(!db.loanCount)return h('strong','gain','بدون بدهی')
   return row(money(c,db.totalDebtUsd,'USD'),db.debtToGrossPct!=null?pct(db.debtToGrossPct,'muted'):null)
 }

 const kpis=h('div','kpiStrip',
   h('div','kpiCard',h('small','','تفکیک ارزی / ریالی'),
     row(num(exp.currencyExposure.fxPct,'٪ ارزی',1),h('span','muted','·'),num(exp.currencyExposure.irtPct,'٪ ریالی',1)),
     h('small','muted',row('ارزی',money(c,exp.currencyExposure.fxUsd,'USD'),'· ریالی',money(c,exp.currencyExposure.irtUsd,'USD')))),
   h('div','kpiCard',h('small','','نقدینگی آزاد (پس از اقساط ۳۰ روز)'),
     liq.loans30dMissingFx?h('strong','warn','ناموجود · نرخ دلار ثبت نشده'):money(c,liq.freeLiquidityUsd,'USD',liq.freeLiquidityUsd<0n?'loss':'gain'),
     h('small','muted',row('نقد',pct(liq.liquidityPct,'muted'),'هدف',pct(liq.reserveTarget,'muted')))),
   h('div','kpiCard',h('small','','باند نقدینگی (Runway)'),
     runwayText(),
     h('small','muted',rw.basis+(rw.monthlyBurnUsd!=null?' · خرج ماهانه: ':''),rw.monthlyBurnUsd!=null?money(c,rw.monthlyBurnUsd,'USD'):null)),
   h('div','kpiCard',h('small','','بار بدهی (نسبت به دارایی کل)'),
     debtText(),
     h('small','muted',db.debtServiceRatioPct!=null?row('نسبت قسط به درآمد:',pct(db.debtServiceRatioPct,'muted')):db.loanCount?n(String(db.loanCount),0)+' وام فعال':'ثبت بدهی در بخش وام‌ها')))

 const driftLabel={ok:'در محدوده',warn:'نزدیک حد',breach:'خارج از دامنه',untargeted:'بدون هدف'}
 const driftTone={ok:'gain',warn:'warn',breach:'loss',untargeted:'muted'}
 const driftTable=drift.hasTargets&&drift.byClass.length
   ?stack(h('h3','','تخصیص فعلی در برابر هدف و انحراف'),
     table(['گروه دارایی','ارزش','وزن فعلی','هدف','انحراف','وضعیت'],drift.byClass.map(g=>[
       classes[g.kind]??g.kind,
       money(c,g.usd,'USD'),
       pct(g.actualPct,'muted'),
       g.targetPct!=null?pct(g.targetPct,'muted'):'—',
       g.deltaPct!=null?pct(g.deltaPct):'—',
       h('span',driftTone[g.status],driftLabel[g.status])
     ])))
   :null

 const driverLine=exp.daily.priceEffect==null
   ?h('p','','سابقهٔ دو روز برای تفسیر تغییر امروز کامل نیست.')
   :h('p','',row(
       'تغییر قیمتی امروز:',money(c,exp.daily.priceEffect,'USD',tone(exp.daily.priceEffect)),
       '· جریان خارجی:',money(c,exp.daily.netFlow,'USD',tone(exp.daily.netFlow)),
       exp.topGain?'· بیشترین رشد: '+(classes[exp.topGain.kind]??exp.topGain.kind):null,
       exp.topLoss?'· بیشترین افت: '+(classes[exp.topLoss.kind]??exp.topLoss.kind):null))

 const brief=h('div','intelBrief',driverLine)

 return panel(12,'هوشمندی ثروت: نقدینگی، بدهی و انحراف تخصیص',stack(kpis,brief,driftTable))
}

export function home(c){
 const v=c.v,p=c.points,box=h('div','trend'),distribution=h('div','distribution')
 const emptyBook=!c.f.demo&&![c.f.accounts,c.f.assets,c.f.entries,c.f.wallets,c.f.loans,c.f.goals].some(list=>list.length)
 const attention=attentionPanel(c,topAttentionItems(c,c.ext,3))
 if(emptyBook)return [welcome(c,entry),grid(hero(c,null),attention,
   panel(12,'شروع ثبت دارایی‌ها',h('p','muted','برای شروع، ماندهٔ یک حساب یا دارایی را ثبت کنید. اگر از قبل فایل پشتیبان دارید، آن را از تنظیمات بازیابی کنید.'),
     h('div','actions',
       button('حساب‌ها و دارایی‌ها',()=>c.go('accounts'),'','accounts'),
       button('بررسی قیمت‌ها',()=>c.go('sources'),'','sources'),
       button('بازیابی پشتیبان',()=>c.go('settings'),'','refresh'))))]
 function draw(range){
   const rows=p.slice(-({'1M':30,'3M':90,'6M':180,'1Y':365,All:Infinity}[range]))
   const first=rows.find(r=>r.usd&&r.irt)
   const canPlot=!!first&&rows.filter(r=>r.usd!=null&&r.irt!=null).length>1
   const labels={'1M':n('1')+' ماه','3M':n('3')+' ماه','6M':n('6')+' ماه','1Y':n('1')+' سال',All:'همه'}
   const periods=pills(Object.keys(labels),range,draw)
   periods.classList.add('periods')
   for(const el of periods.children){
     const code=el.textContent
     el.setAttribute('aria-label',code)
     el.textContent=labels[code]
   }
   box.replaceChildren(between(h('h2','','روند ثروت خالص'),periods),
    canPlot?h('small','baseline','شاخص پایه ۱۰۰'):null,
    canPlot?chart(rows.map(r=>({date:jalali(r.date),usd:r.usd!=null?div(r.usd,first.usd)*100n:null,
      irt:r.irt!=null?div(r.irt,first.irt)*100n:null})),['usd','irt']):empty('برای مقایسه، قیمت دو روز و نرخ دلار لازم است.'),canPlot?summary(c,rows):null)
 }
 draw('3M')
 function group(key){
   const groups=new Map()
   for(const i of v.items){
     const label=(key==='kind'?classes[i.kind]:i[key])||'دستی'
     const g=groups.get(label)??{v:0n}
     g.v+=i.usd;groups.set(label,g)
   }
   allocation(distribution,groups,v.gross)
 }
 group('kind')
 const delta=returns(c,1)
 const ranked=v.assets.filter(a=>a.units&&a.cost&&c.p[a.id])
   .map(a=>({name:a.name,rate:div(mul(a.units,c.p[a.id])-a.cost,a.cost)*100n}))
   .sort((a,b)=>a.rate>b.rate?-1:1)
 return [welcome(c,entry),grid(hero(c,delta),
   panel(8,null,box),panel(4,null,between(h('h2','','ترکیب سبد'),select([['kind','گروه دارایی'],['network','شبکه'],['wallet','کیف'],['ccy','ارز']],'kind',group,'تفکیک')),distribution,button('مدیریت تخصیص',()=>c.go('balance'),'allocationLink','balance')),
   attention,
   decompositionPanel(c),
   intelligencePanel(c),
   insights(c,returns),
   ranked.length>1?panel(12,'بازده نسبت به بهای خرید',between(row('بهترین',ranked[0].name,pct(ranked[0].rate)),
     row('ضعیف‌ترین',ranked.at(-1).name,pct(ranked.at(-1).rate)))):null)]
}

// Item 4: Calm Notification Center (all 5 rules incl. goal slippage, deduplicated, zero amounts in alert text)
export function alertsView(c){
 const smart=evaluateSmartAlerts(c,c.ext)
 const sevLabel={high:'بحرانی',medium:'هشدار',low:'توجه'}
 const sevTone={high:'loss',medium:'warn',low:'muted'}
 const ruleLabels={
   all:'همهٔ قواعد',
   price:'قیمت',
   allocation_risk:'تخصیص و تمرکز',
   liquidity_debt:'نقدینگی و بدهی',
   goal_slippage:'اهداف',
   data_backup:'داده و پشتیبان'
 }
 let statusFilter='active',ruleFilter='all'
 const listBox=stack()
 const draw=()=>{
   const pool=statusFilter==='active'?smart.active:statusFilter==='suppressed'?smart.suppressed:smart.alerts
   const rowsData=pool.filter(a=>ruleFilter==='all'||a.rules.includes(ruleFilter))
   const rows=rowsData.map(a=>[
     h('span','badge '+sevTone[a.severity],sevLabel[a.severity]),
     a.rules.map(rule=>ruleLabels[rule]).join(' · '),
     a.title,
     a.detail,
     row(
       a.signals.map(signal=>button(signal.actionLabel,()=>c.go(signal.route),'flat')),
       !a.suppressed?button('تأیید مطالعه',()=>c.saveExt(ext=>dismissAlert(ext,a.dedupeKey)),'flat'):null,
       !a.suppressed?button('تعویق ۷ روزه',()=>c.saveExt(ext=>snoozeAlert(ext,a.dedupeKey,7)),'flat'):null)
   ])
   listBox.replaceChildren(
     row(
       pills(['فعال','همه','بایگانی / تعویق'],statusFilter==='active'?'فعال':statusFilter==='suppressed'?'بایگانی / تعویق':'همه',x=>{
         statusFilter=x==='فعال'?'active':x==='بایگانی / تعویق'?'suppressed':'all';draw()
       }),
       smart.suppressedCount?button('بازگردانی اعلان‌های بایگانی‌شده ('+n(String(smart.suppressedCount),0)+')',()=>c.saveExt(ext=>restoreAllAlerts(ext)),'flat'):null),
     pills(Object.values(ruleLabels),ruleLabels[ruleFilter],x=>{
       const found=Object.entries(ruleLabels).find(([,lbl])=>lbl===x)
       ruleFilter=found?found[0]:'all';draw()
     }),
     table(['اولویت','قاعده','اعلان','شرح بدون مبلغ','عملیات'],rows,
       statusFilter==='active'?'اعلان فعالی در این دسته وجود ندارد؛ وضعیت آرام است.':'مورد بایگانی‌شده یا به تعویق افتاده‌ای نیست.'))
 }
 draw()
 return grid(
   panel(12,'مرکز اعلان‌های آرام (فقط درون‌برنامه · بدون مبلغ در متن اعلان)',stack(
     row(h('span','badge '+(smart.highCount?'loss':smart.mediumCount?'warn':'gain'),smart.status),
       h('small','muted',n(String(smart.highCount),0)+' بحرانی · '+n(String(smart.mediumCount),0)+' هشدار · '+n(String(smart.lowCount),0)+' توجه · '+n(String(smart.suppressedCount),0)+' بایگانی')),
     listBox)),
   panel(12,'آستانهٔ قیمت',stack(
     button('هشدار جدید',()=>editor(c,'rules','هشدار',[['asset','نماد',Object.keys(c.p)],
       ['side','جهت',[['up','بالاتر'],['down','پایین‌تر']]],['amount','قیمت','decimal']])),
     table(['نماد','جهت','مبلغ',''],c.f.rules.map(r=>[r.asset,r.side==='up'?'بالاتر':'پایین‌تر',num(r.amount),remove(c,'rules',r.id)]),'از دکمهٔ هشدار جدید استفاده کنید.'))))
}

// Item 5: Decision Journal modal & panel
function openDecisionModal(c,prefill={}){
 const f=form([
   field('title','عنوان تصمیم',prefill.title??'','text',true),
   field('category','دسته',prefill.category??'rebalance',[['rebalance','بازتخصیص'],['risk','مدیریت ریسک'],['liquidity','نقدینگی'],['goal','اهداف'],['other','سایر']]),
   field('reason','دلیل و منطق تصمیم',prefill.reason??'','text',true),
   field('expectedOutcome','نتیجهٔ مورد انتظار',prefill.expectedOutcome??'','text',true),
   dateField('reviewDate','تاریخ بازبینی نتیجه',dateAt(today(),30)),
   field('assumptionsNote','مفروضات و یادداشت (کارمزد، مالیات، ریسک)',prefill.assumptionsNote??'','text')
 ],async v=>{
   const rec=createDecision(c,v,now())
   await c.saveExt(ext=>{ext.decisions=[rec,...(ext.decisions??[])]})
   close()
 },'ثبت در دفترچهٔ تصمیم‌ها')
 modal('ثبت تصمیم مالی',stack(h('small','muted','نمای لحظه‌ای ثروت خالص، نرخ دلار و وزن دارایی‌های برتر در لحظهٔ ثبت به‌صورت غیرقابل‌تغییر ذخیره می‌شود.'),f))
}

function openReviewModal(c,decision){
 const comp=computeDecisionComparison(c,decision,now())
 const info=h('div','kpiStrip',
   h('div','kpiCard',h('small','','ثروت خالص هنگام ثبت'),money(c,comp.startNetUsd,'USD')),
   h('div','kpiCard',h('small','','ثروت خالص اکنون'),money(c,comp.currentNetUsd,'USD')),
   h('div','kpiCard',h('small','','تغییر واقعی از زمان تصمیم'),money(c,comp.deltaNetUsd,'USD',tone(comp.deltaNetUsd)),
     comp.deltaNetPct!=null?pct(comp.deltaNetPct):null),
   h('div','kpiCard',h('small','','تغییر نرخ دلار / روزهای گذشته'),
     comp.deltaFxPct!=null?pct(comp.deltaFxPct,'muted'):'ناموجود',
     h('small','muted',n(String(comp.elapsedDays),0)+' روز گذشته')))
 const f=form([
   field('verdict','ارزیابی انطباق با انتظار',decision.review?.verdict??'mixed',[['aligned','همراستا با انتظار'],['mixed','نسبی / مختلط'],['diverged','متفاوت از انتظار']]),
   field('actualOutcome','نتیجهٔ واقعی مشاهده‌شده',decision.review?.actualOutcome??'','text',true),
   field('lesson','درس‌آموخته برای تصمیم‌های آینده',decision.review?.lesson??'','text')
 ],async v=>{
   const updated=reviewDecision(c,decision,v,now())
   await c.saveExt(ext=>{
     const idx=ext.decisions.findIndex(d=>d.id===decision.id)
     if(idx>=0)ext.decisions[idx]=updated
   })
   close()
 },'ثبت بازبینی')
 modal('بازبینی تصمیم: '+decision.title,stack(info,f))
}

function decisionJournalPanel(c){
 const decisions=c.ext?.decisions??[]
 const catLabel={rebalance:'بازتخصیص',risk:'ریسک',liquidity:'نقدینگی',goal:'اهداف',other:'سایر'}
 const verdictLabel={aligned:'همراستا',mixed:'نسبی',diverged:'متفاوت'}
 const verdictTone={aligned:'gain',mixed:'warn',diverged:'loss'}
 const rows=decisions.map(d=>{
   const comp=computeDecisionComparison(c,d,now())
   return [
     when(d.createdAt),
     d.title,
     catLabel[d.category]??'سایر',
     d.reason||'—',
     d.expectedOutcome||'—',
     d.status==='reviewed'
       ?h('span','badge '+verdictTone[d.review.verdict],verdictLabel[d.review.verdict])
       :h('span','badge warn','در انتظار بازبینی'),
     d.status==='reviewed'
       ?stack(money(c,d.review.deltaNetUsd!=null?dec(d.review.deltaNetUsd):null,'USD',tone(d.review.deltaNetUsd!=null?dec(d.review.deltaNetUsd):null)),
          h('small','muted',d.review.actualOutcome))
       :stack(money(c,comp.deltaNetUsd,'USD',tone(comp.deltaNetUsd)),
          h('small','muted','بازبینی تا '+when(d.reviewDate))),
     row(
       button(d.status==='reviewed'?'به‌روزرسانی بازبینی':'بازبینی نتیجه',()=>openReviewModal(c,d),'flat'),
       button('حذف',()=>confirmAction(()=>c.saveExt(ext=>{ext.decisions=ext.decisions.filter(x=>x.id!==d.id)})),'flat loss'))
   ]
 })
 const panelNode=panel(12,'دفترچهٔ تصمیم‌های مالی و بازبینی نتیجهٔ واقعی',stack(
   between(h('small','muted','تصمیم‌ها را همراه با دلیل، نتیجهٔ مورد انتظار و مفروضات ثبت کنید تا در موعد بازبینی با تغییر واقعی مقایسه شوند.'),
     button('ثبت تصمیم جدید',()=>openDecisionModal(c),'primary','plus')),
   table(['تاریخ','عنوان','دسته','دلیل','انتظار','وضعیت','مقایسه','عملیات'],rows,
     'هنوز تصمیمی ثبت نشده است. از دکمهٔ ثبت تصمیم جدید یا برنامهٔ بازتخصیص استفاده کنید.')))
 panelNode.classList.add('decisionTable')
 return panelNode
}

// Item 5: Rebalancing Assistant (parallel single-asset whatIfPanel REMOVED — unified on #risk!)
export function balance(c){
 const v=c.v,targets=c.f.targets,out=h('div'),msg=h('span')
 const rebAssump=c.ext?.rebalanceAssumptions??{taxPct:'0',note:''}
 if(!v.items.length)return grid(panel(12,'بازتخصیص',empty()),decisionJournalPanel(c))

 let mode='full'
 const fields=v.items.map((r,i)=>field('x'+i,r.label,targets[r.id]??'0','decimal'))
 function weights(f){return Object.fromEntries(v.items.map((r,i)=>[r.id,fmt(f['x'+i])]))}

 const form1=form([
   ...fields,
   field('fee','کارمزد معامله (٪)',c.f.params.fee,'decimal'),
   field('taxPct','فرض مالیات/اسپرد (٪)',rebAssump.taxPct??'0','decimal'),
   field('tolerance','دامنهٔ انحراف (٪)',c.f.params.tolerance,'decimal'),
   field('cash','واریز تازه (دلار)','0','decimal'),
   field('taxNote','یادداشت مفروضات مالیات/اجرا',rebAssump.note??'','text'),
   msg
 ],async v1=>{
   const t=validateInputs(v1)
   const taxPct=fmt(v1.taxPct||'0')
   await c.save(f=>{f.targets=t;f.params.fee=fmt(v1.fee);f.params.tolerance=fmt(v1.tolerance)})
   await c.saveExt(ext=>{ext.rebalanceAssumptions={taxPct,note:String(v1.taxNote??'').slice(0,240)}})
 },'ذخیرهٔ اهداف و مفروضات')

 function validateInputs(v1){
   const t=weights(v1)
   msg.textContent='جمع '+n(sum(Object.values(t)))+'٪'
   if(sum(Object.values(t))!==HUNDRED||Object.values(t).some(x=>dec(x)<0n))throw Error('targets')
   const fee=dec(v1.fee),tax=dec(v1.taxPct||'0'),cash=dec(v1.cash||'0')
   if(cash<0n||fee<0n||fee+tax>=HUNDRED||tax<0n||tax>dec('50')||dec(v1.tolerance)<0n)throw Error('amount')
   return t
 }
 let lastPlanSummary=''
 function renderPlan(){
   try{
     msg.textContent=''
     const v1=Object.fromEntries(new FormData(form1)),t=validateInputs(v1)

     const freshCash=dec(digits(v1.cash||'0')||'0')
     const gross=v.gross??0n
     // Exact fresh-deposit-only calculation (accounts for expanding denominator: D = gap / (1 - t))
     const underweightSuggestions=v.items.map(r=>{
       const tPct=dec(t[r.id]??'0')
       const targetUsd=div(mul(gross,tPct),HUNDRED)
       const internalGap=targetUsd-r.usd
       const freshNeeded=internalGap>0n&&tPct<HUNDRED?div(internalGap,ONE-div(tPct,HUNDRED)):null
       return {id:r.id,label:r.label,internalGap,freshNeeded}
     }).filter(x=>x.internalGap>0n).sort((a,b)=>(b.freshNeeded??b.internalGap)>(a.freshNeeded??a.internalGap)?1:-1)

     const plan=rebalancePlan(v.items,t,v1.fee,v1.taxPct||'0',freshCash,mode==='fresh')
     const planRows=plan.rows.map(r=>{
       const change=dec(t[r.id])-(gross?div(r.usd,gross)*100n:0n)
       const unit=exchange(c.p[r.id]??'1',r.ccy,'USD',c.p)
       return [
         r.label,money(c,r.usd),pct(t[r.id],'muted'),pct(change),
         r.trade<0n?'فروش':r.trade>0n?'خرید':'حفظ',
         money(c,r.trade,'USD',tone(r.trade)),num(unit?div(r.trade,unit):null,'',8),
         money(c,r.charge,'USD'),money(c,r.tax,'USD'),
         plan.net>0n?row(money(c,r.after,'USD'),pct(div(r.after,plan.net)*100n,'muted')):money(c,r.after,'USD')
       ]
     })
     lastPlanSummary=plan.rows.map(r=>r.label+' '+(r.trade<0n?'فروش ':r.trade>0n?'خرید ':'حفظ ')+fmt(r.trade)+' USD').join('\n')+
       '\nکارمزد '+fmt(plan.fees)+' · مالیات '+fmt(plan.taxes)+' · نقد باقی‌مانده '+fmt(plan.free)+' · خالص '+fmt(plan.net)+' USD'
     const topUnder=underweightSuggestions[0]
     const freshNote=topUnder&&topUnder.freshNeeded!=null
       ?h('div','intelBrief',row(
           'برای رسیدن '+topUnder.label+' به وزن هدف بدون فروش هیچ دارایی:',
           'واریز تازهٔ لازم',money(c,topUnder.freshNeeded,'USD'),
           h('small','muted','(در برابر شکاف داخلی: '),money(c,topUnder.internalGap,'USD'),h('small','muted',')')))
       :null

     out.replaceChildren(stack(
       h('div','kpiStrip',
         h('div','kpiCard',h('small','','کل کارمزد فرضی'),money(c,plan.fees,'USD')),
         h('div','kpiCard',h('small','','مالیات/اسپرد فرضی فروش'),money(c,plan.taxes,'USD')),
         h('div','kpiCard',h('small','','نقد باقی‌مانده'),money(c,plan.free,'USD')),
         h('div','kpiCard',h('small','','جمع پس از معامله با نقد باقی‌مانده'),money(c,plan.net,'USD')),
         h('div','kpiCard',h('small','','وضعیت اجرا'),h('strong','warn','فقط محاسباتی · بدون اجرای خودکار'))),
       freshNote,
       table(['نام','فعلی','هدف','انحراف','ترتیب','مبلغ معامله','تعداد','کارمزد','مالیات','پس از معامله'],planRows),
       row(
         button('ذخیرهٔ برنامهٔ رمزدار',()=>download('plan.txt',lastPlanSummary)),
         button('ثبت در دفترچهٔ تصمیم‌ها',()=>openDecisionModal(c,{
           title:'برنامهٔ بازتخصیص ('+(mode==='full'?'کامل':'فقط پول تازه')+')',
           category:'rebalance',
           reason:'نزدیک‌کردن وزن دارایی‌ها به تخصیص هدف تعریف‌شده',
           expectedOutcome:'کاهش انحراف سبد با حفظ انضباط ریسک',
           assumptionsNote:'کارمزد '+(v1.fee||'0')+'٪ · مالیات/اسپرد فرضی '+(v1.taxPct||'0')+'٪ · بدون اجرای خودکار. '+(v1.taxNote||'')
         }),'primary'),
         button('آزمون در آزمایشگاه ریسک',()=>c.go('risk'),'flat'))))
   }catch(error){
     if(error.message==='cash'){
       out.replaceChildren(empty('ارزش سبد و واریز برای پوشش کسری و هزینه‌های معامله کافی نیست.'))
       return
     }
     out.replaceChildren(empty('جمع اهداف باید ۱۰۰٪ باشد. واریز و درصدها باید نامنفی، جمع کارمزد و مالیات کمتر از ۱۰۰٪ و مالیات حداکثر ۵۰٪ باشد.'))
   }
 }
 form1.oninput=renderPlan
 const modeBar=pills(['بازتخصیص کامل (فروش سپس خرید)','فقط با پول تازه (بدون فروش)'],'بازتخصیص کامل (فروش سپس خرید)',x=>{
   mode=x.includes('کامل')?'full':'fresh';renderPlan()
 })
 renderPlan()

 return grid(
   panel(12,'دستیار بازتخصیص به وزن هدف (هرگز به‌صورت خودکار اجرا نمی‌شود)',stack(
     h('small','muted','کارمزد از خرید و فروش و مالیات یا اسپرد فرضی فقط از فروش کسر می‌شود. جمع نهایی شامل نقد باقی‌مانده است. برای آزمون شوک و سناریوها از «آزمایشگاه ریسک» استفاده کنید.'),
     form1)),
   panel(12,'برنامهٔ پیشنهادی خرید و فروش',stack(modeBar,out)),
   decisionJournalPanel(c))
}

// Item 4: Performance Report + Printable Local Persian Monthly Report (TEDPIX only!)
export function report(c){
 const out=stack(),attrBox=stack()
 function draw(days){
   const rows=c.points.slice(-days),pl=returns(c,days),start=dateAt(today(),1-days)
   const fees={fee:0n,gas:0n}
   const charge=(k,x)=>{fees[k]=x==null||fees[k]==null?null:fees[k]+x}
   for(const e of c.f.entries.filter(e=>e.date>=start)){
     if(e.chainOnly)continue
     const a=c.v.accounts.find(i=>i.id===e.account)
     charge('fee',exchange(e.fee,a.ccy,'USD',c.p))
     if(e.type in fees)charge(e.type,exchange(mul(e.qty,e.price),a.ccy,'USD',c.p))
   }
   const seen=new Set()
   for(const w of c.f.wallets.filter(w=>w.enabled&&w.role!=='watch')){
     for(const t of c.latest(w)?.activity??[]){
       const k=w.chain+':'+t.txHash
       if(!t.fee||seen.has(k)||t.ts.slice(0,10)<start||t.type==='in')continue
       const quote=c.p[t.feeAsset??t.assetId]
       charge('gas',quote?mul(t.fee,quote):null);seen.add(k)
     }
   }
   out.replaceChildren(row(when(start),'تا',when(today()),'سود خالص',money(c,pl),'کارمزد',money(c,fees.fee),'گس',money(c,fees.gas)),
     chart(rows.map(r=>({...r,date:jalali(r.date)})),['usd','net']),
     table(['روز','خالص دلار','خالص تومان','جریان خارجی'],rows.map(r=>[when(r.date),num(r.usd),num(r.irt,'',0),num(r.flow)])),
     row(button('چاپ گزارش ماهانه (PDF / کاغذ)',()=>window.print(),'primary'),button('خروجی CSV رمزدار',()=>download('report.csv','date,usd,irt,flow\n'+rows.map(r=>
       [r.date,...[r.usd,r.irt,r.flow].map(v=>v==null?'':fmt(v))].join(',')).join('\n')))))

   const attr=performanceAttribution(c,days)
   const rangeNote=attr.historyRange.from&&attr.historyRange.to?
     'بازهٔ دادهٔ قیمت: '+when(attr.historyRange.from)+' تا '+when(attr.historyRange.to)+(attr.missingItems?' · '+n(String(attr.missingItems),0)+' دارایی فاقد قیمت ابتدای دوره (حذف از سهم)':''):
     'دادهٔ تاریخی کافی در این بازه موجود نیست.'
   const benchRows=[
     ['سبد (TWR پیوسته)',attr.continuousRange.from&&attr.continuousRange.to?when(attr.continuousRange.from)+' تا '+when(attr.continuousRange.to):'ناموجود',
       pct(attr.portfolioTwr),attr.continuousRange.hasGap?'ناقص · بخش پیوسته محاسبه شد':'کامل'],
     ...attr.benchmarks.map(b=>[
       b.label,
       b.from&&b.to?when(b.from)+' تا '+when(b.to):'ناموجود',
       pct(b.returnPct),
       b.returnPct==null?'داده ناموجود در بازه':'موجود'
     ])
   ]
   const attrRows=attr.attribution.map(g=>[
     classes[g.kind]??g.kind,
     g.priced?money(c,g.startUsd,'USD'):'ناموجود',
     money(c,g.endUsd,'USD'),
     g.priced?money(c,g.pnlUsd,'USD',tone(g.pnlUsd)):'ناموجود',
     pct(g.returnPct),
     pct(g.contributionPct),
     g.missing?'ناقص · '+n(String(g.missing),0)+' بدون قیمت':'کامل ('+n(String(g.priced),0)+')'
   ])
   if(attr.portfolioTwr!=null&&attrRows.length){
     attrRows.push(
       ['باقی‌ماندهٔ تطبیق (اثر ترکیب، جریان نقدی و کارمزد)','—','—','—','—',pct(attr.residualPct),'تطبیق با TWR'],
       ['جمع کل (= بازده TWR دوره)',money(c,attr.totalStartUsd,'USD'),money(c,c.v?.gross,'USD'),'—','—',pct(attr.reconciledTotalPct),'منطبق با TWR']
     )
   }
   attrBox.replaceChildren(
     h('small','muted',rangeNote),
     table(['گروه دارایی','ارزش ابتدای دوره','ارزش فعلی','سود/زیان دوره','بازده گروه','سهم در بازده کل','وضعیت'],attrRows,'برای تحلیل سهم گروه‌ها، سابقهٔ قیمت در ابتدای دوره لازم است.'),
     h('h3','','مقایسهٔ بازده دوره با شاخص کل بورس (TEDPIX)'),
     table(['شاخص','بازهٔ مشاهده','بازده دوره','وضعیت'],benchRows))
 }
 draw(30)

 // Local printable Persian monthly report (5 structured sections)
 const exp=explainWealth(c)
 const mb=exp.monthly
 const attr30=performanceAttribution(c,30)
 const goals30=evaluateAllGoals(c,c.ext)
 const printReport=panel(12,'گزارش جامع ماهانه (قابل چاپ · تولید محلی در مرورگر)',stack(
   h('div','printHeader',
     h('h3','','گزارش ماهانهٔ ثروت — '+(c.f.demo?'حالت نمایشی (اعداد فرضی)':'دفتر شخصی محلی')),
     h('small','muted','تاریخ تولید: '+when(today())+' · تازگی قیمت: '+exp.fresh.label+' · بدون ارسال داده به سرور')),
   h('section','printSection',
     h('h3','','۱) خلاصهٔ ثروت خالص در سه واحد'),
     h('div','kpiStrip',
       h('div','kpiCard',h('small','','ثروت خالص (دلار)'),num(c.v.net,'دلار',2)),
       h('div','kpiCard',h('small','','ثروت خالص (تومان)'),num(exchange(c.v.net,'USD','IRT',c.p),'تومان',0)),
       h('div','kpiCard',h('small','','ثروت خالص (تتر)'),num(exchange(c.v.net,'USD','USDT',c.p),'تتر',2)),
       h('div','kpiCard',h('small','','تازگی نرخ‌ها'),h('span','badge '+exp.fresh.tone,exp.fresh.label)))),
   h('section','printSection',
     h('h3','','۲) تجزیهٔ تغییر ماهانه (اثر قیمت، جریان نقدی و کارمزد)'),
     table(['بازه','اثر خالص قیمت','جریان نقدی خارجی','کارمزد و گس','تغییر کل','وضعیت تطبیق'],[[
       mb.fromDate&&mb.toDate?when(mb.fromDate)+' تا '+when(mb.toDate):'ناموجود',
       money(c,mb.grossPriceEffectUsd??mb.priceEffect,'USD',tone(mb.grossPriceEffectUsd??mb.priceEffect)),
       money(c,mb.netFlow,'USD',tone(mb.netFlow)),
       mb.feesIncomplete?'ناقص':money(c,mb.feesUsd,'USD'),
       money(c,mb.totalChange,'USD',tone(mb.totalChange)),
       mb.reconciled?'تطبیق کامل':'ناقص'
     ]])),
   h('section','printSection',
     h('h3','','۳) نسبت‌دهی عملکرد در برابر شاخص کل بورس (TEDPIX)'),
     table(['شاخص / سبد','بازه','بازده دوره','وضعیت'],[
       ['پرتفوی (TWR پیوسته)',attr30.continuousRange.from?when(attr30.continuousRange.from)+' تا '+when(attr30.continuousRange.to):'ناموجود',pct(attr30.portfolioTwr),attr30.continuousRange.hasGap?'بخش پیوسته':'کامل'],
       ...attr30.benchmarks.map(b=>[b.label,b.from?when(b.from)+' تا '+when(b.to):'ناموجود',pct(b.returnPct),b.returnPct==null?'ناموجود':'موجود'])
     ])),
   h('section','printSection',
     h('h3','','۴) نمای ریسک، نقدینگی و بدهی'),
     table(['شاخص','مقدار','مبنا / یادداشت'],[
       ['تمرکز HHI',exp.risk.concentration.hhi!=null?n(String(exp.risk.concentration.hhi),0)+' ('+exp.risk.concentration.tier+')':'ناموجود','سقف تک‌دارایی: '+n(String(exp.risk.concentration.stopPct),0)+'٪'],
       ['نوسان سالانه',exp.risk.volatility.annualizedPct!=null?num(exp.risk.volatility.annualizedPct.toFixed(2),'٪',2):'دادهٔ کافی نیست','بر پایهٔ بازده‌های روزانهٔ TWR'],
       ['بیشترین افت (Drawdown)',exp.risk.drawdown.worstPct!=null?num((-exp.risk.drawdown.worstPct).toFixed(2),'٪',2,'loss'):'ناموجود','بخش پیوستهٔ سابقه'],
       ['باند نقدینگی (Runway)',exp.runway.runwayMonths!=null?num(exp.runway.runwayMonths,'ماه',1):exp.runway.status==='missing_fx'?'ناموجود · نرخ دلار':'ناموجود',exp.runway.basis],
       ['بار بدهی کل',exp.debt.missingFx?'ناموجود · نرخ دلار':money(c,exp.debt.totalDebtUsd,'USD'),exp.debt.debtToGrossPct!=null?'نسبت به دارایی کل':'—']
     ])),
   h('section','printSection',
     h('h3','','۵) وضعیت اهداف مالی'),
     table(['هدف','مهلت','پیشرفت','پس‌انداز ماهانهٔ لازم','بازهٔ احتمال','وضعیت'],goals30.map(g=>[
       g.name,when(g.deadline),pct(g.progressPct,'muted'),money(c,g.requiredMonthlyUsd,'USD'),
       g.probability.status==='ok'?n(String(g.probability.lowPct),0)+'٪ تا '+n(String(g.probability.highPct),0)+'٪':g.probability.label,
       goalSlippageLabel(g.slippage)
     ]),'هدفی ثبت نشده است.'))))
 printReport.classList.add('printReport')

 return grid(
   panel(12,null,between(h('h2','','گزارش عملکرد'),row(button('هفته',()=>draw(7)),button('ماه',()=>draw(30)))),out),
   panel(12,'تحلیل سهم گروه‌های دارایی و مقایسه با شاخص کل بورس (TEDPIX)',attrBox),
   printReport)
}
