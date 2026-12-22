import {dec,fmt,mul,div,sum} from '../core/decimal.js'
import {month,jalali} from '../core/books.js'
import {goalsAt,monthlyGrowth,simulation} from '../core/finance.js'

const ONE=dec('1')
const DAY_MS=86400000
const MIN_HISTORY_MONTHS=3

const sortBig=(arr)=>[...arr].sort((a,b)=>a>b?1:a<b?-1:0)
const maxBig=(a,b)=>a>b?a:b
const quantile=(sorted,num,den)=>{
  if(!sorted.length)return null
  const idx=Math.min(sorted.length-1,Math.max(0,Math.floor((sorted.length-1)*num/den)))
  return sorted[idx]
}

export function monthsToDeadline(todayStr,deadlineStr){
  if(!todayStr||!deadlineStr)return 0
  const a=Date.parse(todayStr),b=Date.parse(deadlineStr)
  if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a)return 0
  // A short first period is one deposit. Respect anniversaries in both
  // the Persian date selector and the ISO calendar used by saved goals.
  if(b-a<=31*DAY_MS)return 1
  const [y,m,d]=todayStr.split('-').map(Number)
  const [yy,mm,dd]=deadlineStr.split('-').map(Number)
  const iso=(yy-y)*12+mm-m+Number(dd>d)
  const [jy,jm]=jalali(todayStr).split('/').map(Number)
  const [jy2,jm2]=jalali(deadlineStr).split('/').map(Number)
  const periods=(jy2-jy)*12+jm2-jm
  if(jy2<1200||jy2>=1600)return iso
  // Use the later of the two calendar boundaries for each deposit.
  // Special-casing only the anniversary can make a longer term shorter.
  const persian=periods+Number(deadlineStr>month(todayStr,periods))
  return Math.min(iso,persian)
}

// Extract monthly net contribution series from continuous flow observations.
// Requires at least 3 distinct months to compute an empirical probability band.
export function contributionHistory(c){
  const pts=c?.points??[]
  const byMonth=new Map()
  let incompleteMonths=0

  if(pts.length>=2){
    for(const pt of pts.slice(1)){
      if(!pt?.date)continue
      const ym=pt.date.slice(0,7)
      const bucket=byMonth.get(ym)??{sum:0n,validDays:0,invalidDays:0}
      if(pt.flow==null){bucket.invalidDays++}
      else{bucket.sum+=dec(pt.flow);bucket.validDays++}
      byMonth.set(ym,bucket)
    }
    // Remove months containing missing flow data so missing days never distort savings pace
    for(const [ym,b] of [...byMonth.entries()]){
      if(b.invalidDays>0||b.validDays===0){byMonth.delete(ym);incompleteMonths++}
    }
  }

  // Fallback to explicit ledger flows when timeseries points are absent or empty
  let missingFx=false
  if(byMonth.size===0&&Array.isArray(c?.f?.entries)&&c.f.entries.length){
    const acctMap=new Map((c.f.accounts??[]).map(a=>[a.id,a]))
    const fx=c?.p?.fx?dec(c.p.fx):null
    const ledgerByMonth=new Map()
    for(const e of c.f.entries){
      if(e.chainOnly||!['deposit','withdraw','income','expense'].includes(e.type))continue
      const acct=acctMap.get(e.account)
      if(!acct||!e.date)continue
      const ym=e.date.slice(0,7)
      const raw=mul(e.qty,e.price)
      const signed=(e.type==='withdraw'||e.type==='expense')?-raw:raw
      let usd=null
      if(acct.ccy==='USD')usd=signed
      else if(acct.ccy==='IRT'){
        if(fx&&fx>0n)usd=div(signed,fx)
        else missingFx=true
      }else if(acct.ccy==='USDT'&&c?.p?.USDT){
        usd=mul(signed,c.p.USDT)
      }else{
        missingFx=true
      }
      if(usd==null){ledgerByMonth.set(ym,null);continue}
      const prev=ledgerByMonth.get(ym)
      if(prev===null)continue
      ledgerByMonth.set(ym,(prev??0n)+usd)
    }
    for(const [ym,val] of ledgerByMonth.entries()){
      if(val==null){incompleteMonths++;continue}
      byMonth.set(ym,{sum:val,validDays:1,invalidDays:0})
    }
  }

  const keys=[...byMonth.keys()].sort()
  if(keys.length<MIN_HISTORY_MONTHS){
    return {
      hasEnoughData:false,
      observedMonths:keys.length,
      requiredMonths:MIN_HISTORY_MONTHS,
      incompleteMonths,
      missingFx,
      monthlyValues:[],
      meanUsd:null,
      medianUsd:null,
      p25Usd:null,
      p75Usd:null,
      minUsd:null,
      maxUsd:null,
      fromMonth:keys[0]??null,
      toMonth:keys.at(-1)??null,
      reason:'برای برآورد بازهٔ احتمال از سابقهٔ پس‌انداز، دست‌کم ۳ ماه سابقهٔ جریان نقدی کامل لازم است (فعلاً '+keys.length+' ماه).'
    }
  }

  const vals=keys.map(k=>byMonth.get(k).sum)
  const sorted=sortBig(vals)
  const meanUsd=sum(vals)/BigInt(vals.length)
  return {
    hasEnoughData:true,
    observedMonths:keys.length,
    requiredMonths:MIN_HISTORY_MONTHS,
    incompleteMonths,
    missingFx,
    monthlyValues:vals,
    meanUsd,
    medianUsd:quantile(sorted,1,2),
    p25Usd:quantile(sorted,1,4),
    p75Usd:quantile(sorted,3,4),
    minUsd:sorted[0],
    maxUsd:sorted.at(-1),
    fromMonth:keys[0],
    toMonth:keys.at(-1),
    reason:''
  }
}

// Reproducible 240-path Monte Carlo probability of reaching goal by exact deadline
// for a given monthly contribution and annual return/volatility assumption.
function attainmentProbabilityPct(startUsd,goalUsd,months,monthlyUsd,annual,vol){
  if(months<=0)return startUsd>=goalUsd?100:0
  if(startUsd>=goalUsd)return 100
  const start=startUsd<0n?0n:startUsd
  const target=startUsd<0n?goalUsd-startUsd:goalUsd
  const m=maxBig(0n,monthlyUsd)
  const growth=monthlyGrowth(annual)
  const sigma=div(String(vol??'0'),'346.41016151377546')
  if(!sigma){
    let end=start
    for(let i=0;i<months;i++)end=mul(end,growth)+m
    return end>=target?100:0
  }
  const count=240
  let seed=341
  const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return BigInt(seed)*ONE/4294967296n}
  const paths=Array(count).fill(start)
  for(let i=0;i<months;i++){
    for(let j=0;j<count;j++){
      let z=-6n*ONE
      for(let k=0;k<12;k++)z+=rand()
      const factor=growth+mul(z,sigma)
      paths[j]=mul(paths[j],factor<0n?0n:factor)+m
    }
  }
  const hits=paths.filter(v=>v>=target).length
  return Math.round(hits*100/count)
}

// The frozen solver returns null beyond 100 years. Continue its recurrence
// over the whole term, including its final rounding correction.
function paymentAtDeadline(start,target,months,annual){
  const result=goalsAt(start,target,months,annual)
  if(result!=null)return result
  const growth=monthlyGrowth(annual)
  let capital=start,factor=0n
  for(let i=0;i<months;i++){capital=mul(capital,growth);factor=mul(factor,growth)+ONE}
  if(capital>=target)return 0n
  const payment=div(target-capital,factor)
  let end=start
  for(let i=0;i<months;i++)end=mul(end,growth)+payment
  return payment+maxBig(0n,target-end)
}

export function evaluateGoal(c,goal,ext=null,whatIf={}){
  const todayStr=c?.points?.at(-1)?.date??new Date().toISOString().slice(0,10)
  const baseParams=c?.f?.params??{annual:'12',vol:'15',monthly:'0',inflation:'20'}
  const override=ext?.goalPlans?.[goal.id]??null
  const assumptions={
    annual:String(override?.annual??baseParams.annual??'12'),
    vol:String(override?.vol??baseParams.vol??'15'),
    monthly:String(override?.monthly??baseParams.monthly??'0'),
    inflation:String(override?.inflation??baseParams.inflation??'20'),
    isCustom:Boolean(override)
  }

  const extraMonthlyUsd=dec(String(whatIf.extraMonthlyUsd??'0'))
  const extraMonths=Number.isFinite(Number(whatIf.extraMonths))?Math.max(0,Math.floor(Number(whatIf.extraMonths))):0
  const targetUsd=dec(goal.amount)
  const startUsd=whatIf.startUsdOverride!==undefined?whatIf.startUsdOverride:(c?.v?.net??null)
  const baseMonths=monthsToDeadline(todayStr,goal.date)
  const effectiveDeadline=extraMonths>0?month(goal.date,extraMonths):goal.date
  const horizonMonths=monthsToDeadline(todayStr,effectiveDeadline)
  const plannedMonthlyUsd=maxBig(0n,dec(assumptions.monthly)+extraMonthlyUsd)
  const negativeStart=startUsd!=null&&startUsd<0n

  // Required monthly saving strictly using goal deadline horizon (never generic params.duration)
  let requiredMonthlyUsd=null
  if(startUsd!=null&&horizonMonths>0){
    requiredMonthlyUsd=negativeStart
      ?paymentAtDeadline(0n,targetUsd-startUsd,horizonMonths,assumptions.annual)
      :paymentAtDeadline(startUsd,targetUsd,horizonMonths,assumptions.annual)
  }

  const progressPct=startUsd!=null&&targetUsd>0n?div(startUsd,targetUsd)*100n:null
  const gapMonthlyUsd=requiredMonthlyUsd!=null?requiredMonthlyUsd-plannedMonthlyUsd:null

  // Fan projection over exact deadline horizon
  const simRows=startUsd!=null&&horizonMonths>0
    ?simulation(negativeStart?0n:startUsd,{
        annual:assumptions.annual,
        vol:assumptions.vol,
        inflation:assumptions.inflation,
        monthly:fmt(plannedMonthlyUsd),
        duration:String(horizonMonths)
      })
    :[]
  const end=simRows.at(-1)??null
  const projection=end?{
    horizonMonths,
    capped:false,
    low:end.low,
    mid:end.mid,
    high:end.high,
    base:end.base,
    idle:end.idle,
    real:end.real,
    rows:simRows
  }:null

  // Empirical probability band from contribution history (honest insufficient-data state when < 3 months)
  const hist=whatIf.historyOverride??contributionHistory(c)
  let probability
  if(startUsd==null){
    probability={
      status:'unavailable',
      label:'نرخ ارز ناموجود',
      lowPct:null,midPct:null,highPct:null,
      observedMonths:hist.observedMonths,
      requiredMonths:MIN_HISTORY_MONTHS,
      basis:'برای محاسبهٔ بازهٔ احتمال، ارزش دلاری فعلی پرتفوی باید مشخص باشد.'
    }
  }else if(horizonMonths<=0){
    const hit=startUsd>=targetUsd?100:0
    probability={
      status:'past_due',
      label:hit?'محقق‌شده':'مهلت گذشته',
      lowPct:hit,midPct:hit,highPct:hit,
      observedMonths:hist.observedMonths,
      requiredMonths:MIN_HISTORY_MONTHS,
      basis:'مهلت هدف فرارسیده یا گذشته است.'
    }
  }else if(!hist.hasEnoughData){
    probability={
      status:'insufficient_data',
      label:'دادهٔ کافی نیست',
      lowPct:null,midPct:null,highPct:null,
      observedMonths:hist.observedMonths,
      requiredMonths:MIN_HISTORY_MONTHS,
      basis:hist.reason
    }
  }else{
    const pLow=attainmentProbabilityPct(startUsd,targetUsd,horizonMonths,maxBig(0n,hist.p25Usd+extraMonthlyUsd),assumptions.annual,assumptions.vol)
    const pMid=attainmentProbabilityPct(startUsd,targetUsd,horizonMonths,maxBig(0n,hist.medianUsd+extraMonthlyUsd),assumptions.annual,assumptions.vol)
    const pHigh=attainmentProbabilityPct(startUsd,targetUsd,horizonMonths,maxBig(0n,hist.p75Usd+extraMonthlyUsd),assumptions.annual,assumptions.vol)
    const ordered=[pLow,pMid,pHigh].sort((a,b)=>a-b)
    probability={
      status:'ok',
      label:'بازهٔ احتمال برآوردی',
      lowPct:ordered[0],
      midPct:ordered[1],
      highPct:ordered[2],
      observedMonths:hist.observedMonths,
      requiredMonths:MIN_HISTORY_MONTHS,
      observedP25Usd:hist.p25Usd,
      observedMedianUsd:hist.medianUsd,
      observedP75Usd:hist.p75Usd,
      fromMonth:hist.fromMonth,
      toMonth:hist.toMonth,
      basis:'۲۴۰ مسیر آماری بر پایهٔ صدک‌های ۲۵/۵۰/۷۵ سابقهٔ واقعی جریان نقدی ('+hist.observedMonths+' ماه) با مفروض بازده '+assumptions.annual+'٪ و نوسان '+assumptions.vol+'٪. برآورد احتمالی است و تضمین تحقق نیست.'
    }
  }

  let slippage='on_track'
  if(startUsd==null)slippage='unavailable'
  else if(startUsd>=targetUsd)slippage='achieved'
  else if(horizonMonths<=0)slippage='past_due'
  else if(
    (requiredMonthlyUsd!=null&&plannedMonthlyUsd<requiredMonthlyUsd)||
    (end!=null&&end.mid<targetUsd)||
    (probability.status==='ok'&&probability.midPct<50)
  )slippage='slipping'

  return {
    id:goal.id,
    name:goal.name,
    deadline:goal.date,
    effectiveDeadline,
    targetUsd,
    startUsd,
    negativeStart,
    baseMonths,
    horizonMonths,
    assumptions,
    extraMonthlyUsd,
    extraMonths,
    plannedMonthlyUsd,
    requiredMonthlyUsd,
    gapMonthlyUsd,
    progressPct,
    projection,
    probability,
    slippage,
    disclaimer:'محاسبات اهداف بر پایهٔ مفروضات قابل ویرایش و افق دقیق مهلت هدف انجام شده‌اند و پیش‌بینی قطعی آینده نیستند.'
  }
}

export function evaluateAllGoals(c,ext=null){
  const list=c?.f?.goals??[]
  if(!list.length)return []
  const hist=contributionHistory(c)
  return list.map(g=>evaluateGoal(c,g,ext,{historyOverride:hist}))
}

export const goalSlippageLabel=s=>({
  achieved:'محقق‌شده',
  on_track:'در مسیر هدف',
  slipping:'عقب از برنامه',
  past_due:'مهلت گذشته',
  unavailable:'ناموجود'
}[s]??'نامشخص')

export const goalDaysRemaining=(todayStr,deadlineStr)=>{
  const a=Date.parse(todayStr),b=Date.parse(deadlineStr)
  if(!Number.isFinite(a)||!Number.isFinite(b))return null
  return Math.floor((b-a)/DAY_MS)
}
