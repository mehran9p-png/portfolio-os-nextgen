import {dec,fmt,mul,div,sum} from '../core/decimal.js'
import {simulation,goalsAt} from '../core/finance.js'
import {monthsToDeadline} from './goals.js'

const ONE=dec('1')
const HUNDRED=dec('100')
const isCashKind=k=>['cash','bank','broker'].includes(k)
const isGoldKind=k=>['gold','coin','melt','fund'].includes(k)
const maxBig=(a,b)=>a>b?a:b
const toNum=v=>v==null?0:Number(fmt(v))

export const STRESS_PRESETS={
  all:{label:'ترکیبی (تنش کامل)',crypto:'-35',stock:'-25',gold:'20',fx:'40',loanRate:'4'},
  rial:{label:'افت ریال (جهش دلار)',crypto:'0',stock:'0',gold:'0',fx:'40',loanRate:'0'},
  crypto:{label:'ریزش رمزارز',crypto:'-40',stock:'0',gold:'0',fx:'0',loanRate:'0'},
  stocks:{label:'ریزش بورس تهران',crypto:'0',stock:'-30',gold:'0',fx:'0',loanRate:'0'},
  rally:{label:'جهش طلا و سکه',crypto:'0',stock:'0',gold:'25',fx:'0',loanRate:'0'},
  rates:{label:'افزایش نرخ سود وام',crypto:'0',stock:'0',gold:'0',fx:'0',loanRate:'6'}
}

function summarize(items,loansUsd,stopPct){
  // Reconcile gross, cash, and net strictly with home value() — NEVER drop negative cash!
  const gross=sum(items.map(i=>i.usd))
  const cash=sum(items.filter(i=>isCashKind(i.kind)).map(i=>i.usd))
  const net=loansUsd==null?null:gross-loansUsd
  const positiveItems=items.filter(i=>i.usd>0n)
  const positiveGross=sum(positiveItems.map(i=>i.usd))
  const weights=positiveGross>0n
    ?positiveItems.map(i=>({id:i.id,label:i.label,kind:i.kind,w:toNum(div(i.usd,positiveGross)*100n)})).sort((a,b)=>b.w-a.w)
    :[]
  const top1=weights[0]??null
  const hhi=Math.round(weights.reduce((s,x)=>s+x.w*x.w,0))
  const hhiTier=weights.length===0?'ناموجود':hhi<1500?'متنوع':hhi<2500?'تمرکز متوسط':'تمرکز بالا'
  const breaches=weights.filter(x=>x.w>stopPct).length
  const liquidityPct=gross>0n?toNum(div(cash,gross)*100n):cash<0n?-100:0

  const byKind=new Map()
  for(const item of items){
    const k=item.kind||'other'
    byKind.set(k,(byKind.get(k)??0n)+item.usd)
  }
  const allocation=[...byKind.entries()].map(([kind,usd])=>({
    kind,
    usd,
    pct:positiveGross>0n&&usd>0n?toNum(div(usd,positiveGross)*100n):0
  })).sort((a,b)=>b.usd>a.usd?1:b.usd<a.usd?-1:0)

  return {gross,positiveGross,net,cash,liquidityPct,top1,hhi,hhiTier,breaches,allocation}
}

// Re-amortize ONLY remaining future installments using the current remaining principal balance.
// Past paid installments (doneCount) are NEVER altered.
export function recalcLoanFutureOnly(loan,rateShockPct='0'){
  const shock=dec(String(rateShockPct??'0'))
  if(shock<-HUNDRED||shock>HUNDRED)throw Error('shock')
  const doneCount=Number(loan?.done??loan?.paid??0)
  const remaining=Array.isArray(loan?.remaining)?loan.remaining:[]
  const remainingCount=remaining.length
  const balance=loan?.balance!=null?dec(loan.balance):dec(loan?.amount??'0')
  const oldRate=dec(String(loan?.rate??'0'))
  const rawNewRate=oldRate+shock
  const newRate=rawNewRate<0n?0n:rawNewRate>HUNDRED?HUNDRED:rawNewRate
  const rateClamped=newRate!==rawNewRate

  const oldMonthlyPayment=remainingCount?dec(remaining[0].payment):0n
  const oldRemainingPayable=sum(remaining.map(r=>dec(r.payment)))

  if(remainingCount===0||balance<=0n){
    return {
      id:loan?.id??'',
      name:loan?.name??'وام',
      ccy:loan?.ccy??'IRT',
      doneCount,
      remainingCount:0,
      pastUnchanged:true,
      remainingPrincipal:balance<0n?0n:balance,
      oldRate,
      newRate,
      rateClamped,
      oldMonthlyPayment:0n,
      newMonthlyPayment:0n,
      deltaMonthlyPayment:0n,
      oldRemainingPayable:0n,
      newRemainingPayable:0n,
      deltaFutureInterest:0n,
      oldSchedule:[],
      newSchedule:[]
    }
  }

  const monthlyRate=newRate/1200n
  let factor=ONE
  for(let i=0;i<remainingCount;i++)factor=mul(factor,ONE+monthlyRate)
  const basePayment=monthlyRate>0n?div(mul(mul(balance,monthlyRate),factor),factor-ONE):balance/BigInt(remainingCount)

  let remBal=balance
  const newSchedule=remaining.map((orig,i)=>{
    const interest=mul(remBal,monthlyRate)
    const principal=i===remainingCount-1?remBal:basePayment-interest
    remBal-=principal
    return {
      date:orig.date,
      interest,
      principal,
      payment:interest+principal,
      balance:remBal
    }
  })

  const newMonthlyPayment=newSchedule[0].payment
  const newRemainingPayable=sum(newSchedule.map(r=>r.payment))

  return {
    id:loan?.id??'',
    name:loan?.name??'وام',
    ccy:loan?.ccy??'IRT',
    doneCount,
    remainingCount,
    pastUnchanged:true,
    remainingPrincipal:balance,
    oldRate,
    newRate,
    rateClamped,
    oldMonthlyPayment,
    newMonthlyPayment,
    deltaMonthlyPayment:newMonthlyPayment-oldMonthlyPayment,
    oldRemainingPayable,
    newRemainingPayable,
    deltaFutureInterest:newRemainingPayable-oldRemainingPayable,
    oldSchedule:remaining,
    newSchedule
  }
}

function parseShock(raw,minPct,maxPct){
  const v=dec(String(raw??'0'))
  if(v<dec(String(minPct))||v>dec(String(maxPct)))throw Error('shock')
  return v
}

// Unified Scenario & Stress Lab engine (replaces parallel single-asset simulator).
// Explicit currency basis and 4-step order:
//   Step 1: Hypothetical pre-shock action (cash deposit/withdrawal, asset cut/buy) with explicit warnings
//   Step 2: Native-currency market shocks (crypto in USD; stock/gold in native currency)
//   Step 3: FX translation (IRT-denominated items and loans divide by (1 + fx/100); USD/USDT items NEVER double-hit)
//   Step 4: Loan-rate shock applied ONLY to remaining future installments (past paid installments unchanged)
export function runScenarioStress(c,scenario={}){
  const v=c?.v??{items:[],loans:[],gross:0n,net:0n}
  const stopPct=toNum(dec(String(c?.f?.params?.stop??'20')))
  const fx0=c?.p?.fx?dec(c.p.fx):null

  const shocksIn=scenario.shocks??{}
  const cryptoPct=parseShock(shocksIn.crypto??shocksIn.cryptoPct??'0',-100,500)
  const stockPct=parseShock(shocksIn.stock??shocksIn.stockPct??'0',-100,500)
  const goldPct=parseShock(shocksIn.gold??shocksIn.goldPct??'0',-100,500)
  const fxPct=parseShock(shocksIn.fx??shocksIn.fxPct??'0',-99.999999,500)
  const loanRatePct=parseShock(shocksIn.loanRate??shocksIn.loanRatePct??'0',-100,100)

  const singleAsset=scenario.singleAssetShock?.assetId?{
    assetId:scenario.singleAssetShock.assetId,
    pct:parseShock(scenario.singleAssetShock.pct??'0',-100,500)
  }:null

  const fxFactor=ONE+div(fxPct,HUNDRED)
  if(fxFactor<=0n)throw Error('fx')

  const loansList=(v.loans??[]).map(l=>({
    ...l,
    ccy:l.ccy??'IRT',
    usd:l.usd==null?null:dec(l.usd)
  }))
  const hasIrtExposure=(v.items??[]).some(i=>i.ccy==='IRT')||loansList.some(l=>l.ccy==='IRT')
  const missingFx=hasIrtExposure&&(!fx0||fx0<=0n||loansList.some(l=>l.ccy==='IRT'&&l.usd==null))
  const newFx=fx0&&fx0>0n?mul(fx0,fxFactor):null

  const baseLoansUsd=loansList.some(l=>l.usd==null)?null:sum(loansList.map(l=>l.usd))
  const baseItems=(v.items??[]).map(i=>({id:i.id,label:i.label,kind:i.kind,ccy:i.ccy??'USD',usd:dec(i.usd)}))
  const before=summarize(baseItems,baseLoansUsd,stopPct)

  const warnings=[]
  if(before.cash<0n){
    warnings.push({
      code:'NEGATIVE_CASH',
      severity:'warn',
      message:'ماندهٔ نقد فعلی منفی است؛ شبیه‌ساز دقیقاً همان ماندهٔ منفی خانه را بدون صفرکردن پنهان اعمال می‌کند.'
    })
  }
  if(missingFx){
    warnings.push({
      code:'MISSING_FX',
      severity:'high',
      message:'نرخ دلار ناموجود است؛ دارایی‌ها و اقساط ریالی بدون نرخ ارز به‌صورت دلاری محاسبه نمی‌شوند.'
    })
  }

  // Deep clone items for simulation — never mutate source context
  const simItems=baseItems.map(i=>({...i}))
  const ensureCash=()=>{
    let cashItem=simItems.find(i=>isCashKind(i.kind)&&i.ccy==='USD')??simItems.find(i=>isCashKind(i.kind))
    if(!cashItem){
      cashItem={id:'__sim_cash',label:'نقد شبیه‌سازی',kind:'cash',ccy:'USD',usd:0n}
      simItems.push(cashItem)
    }
    return cashItem
  }

  // Step 1: Pre-shock cash delta and asset cut/trade
  const act=scenario.action??{}
  const cashDelta=dec(String(act.cashDeltaUsd??'0'))
  const cutUsd=dec(String(act.cutUsd??'0'))
  const tradeDelta=cutUsd>0n?-cutUsd:dec(String(act.tradeDeltaUsd??'0'))
  const targetId=act.assetId||''

  if(cashDelta!==0n){
    const cashItem=ensureCash()
    const availBefore=cashItem.usd
    if(cashDelta<0n&&-cashDelta>maxBig(0n,availBefore)){
      const excess=-cashDelta-maxBig(0n,availBefore)
      warnings.push({
        code:'WITHDRAW_EXCEEDS_CASH',
        severity:'warn',
        requestedUsd:-cashDelta,
        availableUsd:availBefore,
        excessUsd:excess,
        message:'مبلغ برداشت فرضی بیش از نقد موجود است؛ ماندهٔ نقد به وضعیت منفی‌تر منتقل شد.'
      })
    }
    // Never silently clamp negative cash to zero!
    cashItem.usd+=cashDelta
  }

  if(targetId&&tradeDelta!==0n){
    const asset=simItems.find(i=>i.id===targetId)
    if(asset&&!isCashKind(asset.kind)){
      const cashItem=ensureCash()
      if(tradeDelta<0n){
        const requestedCut=-tradeDelta
        const holding=asset.usd>0n?asset.usd:0n
        if(requestedCut>holding){
          warnings.push({
            code:'CUT_EXCEEDS_HOLDINGS',
            severity:'high',
            assetId:asset.id,
            label:asset.label,
            requestedUsd:requestedCut,
            holdingUsd:holding,
            excessUsd:requestedCut-holding,
            appliedUsd:holding,
            message:'مبلغ کاهش درخواستی برای '+asset.label+' بیشتر از موجودی فعلی است؛ فقط تا سقف موجودی اعمال شد و مابه‌التفاوت قابل فروش نیست.'
          })
          asset.usd-=holding
          cashItem.usd+=holding
        }else{
          asset.usd-=requestedCut
          cashItem.usd+=requestedCut
        }
      }else{
        const availCash=cashItem.usd>0n?cashItem.usd:0n
        if(tradeDelta>availCash){
          warnings.push({
            code:'BUY_EXCEEDS_CASH',
            severity:'warn',
            assetId:asset.id,
            label:asset.label,
            requestedUsd:tradeDelta,
            availableUsd:availCash,
            excessUsd:tradeDelta-availCash,
            appliedUsd:availCash,
            message:'مبلغ خرید فرضی بیش از نقد در دسترس است؛ فقط تا سقف نقد موجود اعمال شد.'
          })
          cashItem.usd-=availCash
          asset.usd+=availCash
        }else{
          cashItem.usd-=tradeDelta
          asset.usd+=tradeDelta
        }
      }
    }
  }

  // Steps 2 & 3: Apply native market shock, then FX translation ONLY on IRT-denominated items.
  // USD / USDT assets are NEVER divided by fxFactor (zero double-hit!).
  const cryptoFactor=ONE+div(cryptoPct,HUNDRED)
  const stockFactor=ONE+div(stockPct,HUNDRED)
  const goldFactor=ONE+div(goldPct,HUNDRED)
  const singleFactor=singleAsset?ONE+div(singleAsset.pct,HUNDRED):null

  const itemImpacts=simItems.map(item=>{
    let shockFactor=ONE
    let shockBasis='بدون شوک مستقیم'
    if(singleAsset&&item.id===singleAsset.assetId){
      shockFactor=singleFactor
      shockBasis='شوک مستقیم دارایی انتخابی'
    }else if(item.kind==='crypto'){
      shockFactor=cryptoFactor
      shockBasis='مبنای دلاری (USD)'
    }else if(item.kind==='stock'){
      shockFactor=stockFactor
      shockBasis=item.ccy==='IRT'?'مبنای ریالی/تومانی (IRT) + تبدیل به دلار جدید':'مبنای دلاری (USD)'
    }else if(isGoldKind(item.kind)){
      shockFactor=goldFactor
      shockBasis=item.ccy==='IRT'?'مبنای ریالی/تومانی (IRT) + تبدیل به دلار جدید':'مبنای دلاری (USD)'
    }

    const beforeShockUsd=item.usd
    if(item.ccy==='IRT'){
      // Native IRT value multiplies by shockFactor, then divides by fxFactor to translate at FX_new
      item.usd=div(mul(item.usd,shockFactor),fxFactor)
    }else{
      // USD / USDT holdings multiply strictly by shockFactor — NEVER divided by fxFactor
      item.usd=mul(item.usd,shockFactor)
    }
    return {
      id:item.id,
      label:item.label,
      kind:item.kind,
      ccy:item.ccy,
      shockBasis,
      beforeUsd:beforeShockUsd,
      afterUsd:item.usd,
      deltaUsd:item.usd-beforeShockUsd
    }
  })

  // Step 3 (loans principal) & Step 4 (loan-rate shock on future installments ONLY)
  const simLoansUsd=loansList.some(l=>l.usd==null)
    ?null
    :sum(loansList.map(l=>l.ccy==='IRT'?div(l.usd,fxFactor):l.usd))

  const loanImpacts=loansList.map(l=>recalcLoanFutureOnly(l,fmt(loanRatePct)))
  let deltaFutureInterestUsd=0n,deltaMonthlyPaymentUsd=0n,loanUsdIncomplete=false
  let deltaFutureInterestIrt=0n,deltaMonthlyPaymentIrt=0n
  for(const li of loanImpacts){
    if(li.ccy==='IRT'){
      deltaFutureInterestIrt+=li.deltaFutureInterest
      deltaMonthlyPaymentIrt+=li.deltaMonthlyPayment
      if(newFx&&newFx>0n){
        deltaFutureInterestUsd+=div(li.deltaFutureInterest,newFx)
        deltaMonthlyPaymentUsd+=div(li.deltaMonthlyPayment,newFx)
      }else{
        loanUsdIncomplete=true
      }
    }else{
      deltaFutureInterestUsd+=li.deltaFutureInterest
      deltaMonthlyPaymentUsd+=li.deltaMonthlyPayment
    }
  }
  const totalDoneInstallmentsUnchanged=loanImpacts.reduce((s,l)=>s+l.doneCount,0)

  const after=summarize(simItems,simLoansUsd,stopPct)
  const deltaNetUsd=after.net!=null&&before.net!=null?after.net-before.net:null
  const deltaNetPct=deltaNetUsd!=null&&before.net!==0n
    ?div(deltaNetUsd,before.net<0n?-before.net:before.net)*100n
    :null
  const afterNetIrt=newFx&&after.net!=null?mul(after.net,newFx):null
  const beforeNetIrt=fx0&&before.net!=null?mul(before.net,fx0):null

  // Allocation comparison table
  const allocKinds=new Set([...before.allocation.map(a=>a.kind),...after.allocation.map(a=>a.kind)])
  const allocationShift=[...allocKinds].map(kind=>{
    const b=before.allocation.find(x=>x.kind===kind)
    const a=after.allocation.find(x=>x.kind===kind)
    return {
      kind,
      beforeUsd:b?.usd??0n,
      afterUsd:a?.usd??0n,
      beforePct:b?.pct??0,
      afterPct:a?.pct??0,
      deltaPct:(a?.pct??0)-(b?.pct??0)
    }
  }).sort((a,b)=>b.afterUsd>a.afterUsd?1:b.afterUsd<a.afterUsd?-1:0)

  // 12-month stressed range (non-deterministic percentile fan)
  const params=c?.f?.params??{annual:'12',vol:'15',monthly:'0',inflation:'20'}
  const baseMonthlyUsd=dec(String(params.monthly??'0'))
  const adjustedMonthlyUsd=loanUsdIncomplete?baseMonthlyUsd:maxBig(0n,baseMonthlyUsd-deltaMonthlyPaymentUsd)
  let range12m=null
  if(after.net!=null){
    const simRows=simulation(after.net<0n?0n:after.net,{
      annual:String(params.annual??'12'),
      vol:String(params.vol??'15'),
      inflation:String(params.inflation??'20'),
      monthly:fmt(adjustedMonthlyUsd),
      duration:'12'
    })
    const end=simRows.at(-1)
    range12m={low:end.low,mid:end.mid,high:end.high,negativeStartClamped:after.net<0n}
  }

  // Impact on goals
  const todayStr=c?.points?.at(-1)?.date??new Date().toISOString().slice(0,10)
  const goalsImpact=(c?.f?.goals??[]).map(g=>{
    const target=dec(g.amount)
    const hMonths=monthsToDeadline(todayStr,g.date)
    const beforePct=before.net!=null&&target>0n?div(before.net,target)*100n:null
    const afterPct=after.net!=null&&target>0n?div(after.net,target)*100n:null
    const reqBefore=before.net!=null&&hMonths>0&&hMonths<=1200
      ?goalsAt(before.net<0n?0n:before.net,before.net<0n?target-before.net:target,hMonths,params.annual)
      :null
    const reqAfter=after.net!=null&&hMonths>0&&hMonths<=1200
      ?goalsAt(after.net<0n?0n:after.net,after.net<0n?target-after.net:target,hMonths,params.annual)
      :null
    let rangeAtDeadline=null
    if(after.net!=null&&hMonths>0){
      const rows=simulation(after.net<0n?0n:after.net,{
        annual:String(params.annual??'12'),
        vol:String(params.vol??'15'),
        inflation:String(params.inflation??'20'),
        monthly:fmt(adjustedMonthlyUsd),
        duration:String(Math.min(hMonths,600))
      })
      const end=rows.at(-1)
      rangeAtDeadline={low:end.low,mid:end.mid,high:end.high}
    }
    return {
      id:g.id,
      name:g.name,
      deadline:g.date,
      horizonMonths:hMonths,
      targetUsd:target,
      beforePct,
      afterPct,
      reqBefore,
      reqAfter,
      rangeAtDeadline
    }
  })

  return {
    shocks:{cryptoPct,stockPct,goldPct,fxPct,loanRatePct},
    fx:{before:fx0,after:newFx,factor:fxFactor,missing:missingFx},
    before,
    after,
    afterNetIrt,
    beforeNetIrt,
    delta:{
      grossUsd:after.gross-before.gross,
      netUsd:deltaNetUsd,
      netPct:deltaNetPct,
      netIrt:afterNetIrt!=null&&beforeNetIrt!=null?afterNetIrt-beforeNetIrt:null,
      cashUsd:after.cash-before.cash,
      liquidityPct:after.liquidityPct-before.liquidityPct,
      hhi:after.hhi-before.hhi,
      breaches:after.breaches-before.breaches
    },
    loans:{
      impacts:loanImpacts,
      deltaFutureInterestUsd:loanUsdIncomplete?null:deltaFutureInterestUsd,
      deltaFutureInterestIrt,
      deltaMonthlyPaymentUsd:loanUsdIncomplete?null:deltaMonthlyPaymentUsd,
      deltaMonthlyPaymentIrt,
      missingFx:loanUsdIncomplete,
      totalDoneInstallmentsUnchanged
    },
    itemImpacts,
    allocationShift,
    range12m,
    goalsImpact,
    warnings,
    methodology:{
      currencyBasis:{
        crypto:'دلار آمریکا (USD) — نرخ ارز دوباره بر آن اعمال نمی‌شود.',
        stock:'ارز بومی دارایی (IRT برای سهام تهران، سپس تبدیل به USD با نرخ جدید).',
        gold:'ارز بومی دارایی (IRT برای طلا/سکه/صندوق طلا، سپس تبدیل به USD با نرخ جدید).',
        fx:'ضریب تغییر نرخ دلار: FX_new = FX_0 × (1 + fxShock/100). فقط اقلام ریالی تقسیم بر این ضریب می‌شوند.',
        loanRate:'تغییر نرخ سود سالانه (واحد درصد) فقط بر اقساط باقی‌ماندهٔ آینده و ماندهٔ اصل فعلی اعمال می‌شود.',
        other:'نقد، بانک، کارگزاری، توکن غیرمثلی، دیفای و سایر بدون شوک قیمتی مستقیم‌اند.'
      },
      multiplicationOrder:[
        '۱) اعمال اقدام فرضی پیش از شوک (واریز/برداشت نقد یا کاهش/خرید دارایی؛ حفظ ماندهٔ نقد منفی و هشدار صریح اگر کاهش بیش از موجودی باشد).',
        '۲) اعمال شوک قیمت بازار به ارز بومی هر دارایی (رمزارز دلاری؛ سهام و طلای ایران تومانی).',
        '۳) تبدیل اقلام و ماندهٔ بدهی ریالی به دلار با نرخ جدید (دارایی‌های دلاری و تتری هرگز دو بار متأثر نمی‌شوند).',
        '۴) بازمحاسبهٔ اقساط آیندهٔ وام‌ها با نرخ جدید (اقساط پرداخت‌شدهٔ گذشته دست‌نخورده باقی می‌مانند).'
      ]
    },
    disclaimer:'سناریوی فرضی برای تحلیل حساسیت است و پیش‌بینی قطعی آینده یا توصیهٔ مالی نیست؛ سایر بدون شوک مستقیم‌اند.'
  }
}

export function compareScenarios(c,savedList=[]){
  return (savedList??[]).map(s=>{
    try{
      const result=runScenarioStress(c,{shocks:s.shocks??{},action:s.action??{}})
      return {scenario:s,result,error:null}
    }catch(e){
      return {scenario:s,result:null,error:String(e?.message??'error')}
    }
  })
}
