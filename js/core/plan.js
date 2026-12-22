import {dec,fmt,mul,div,sum} from './decimal.js'

const one=dec('1'), hundred=dec('100')
const min=(a,b)=>a<b?a:b
const max=(a,b)=>a>b?a:b
const factor=pct=>one+dec(pct)/100n

export function drift(actual,target,band,relative=false) {
  const d=dec(actual)-dec(target), distance=max(d,-d)
  const limit=relative?mul(target,band)/100n:dec(band)
  if(limit<0n) throw Error('band')
  return distance>limit?'breach':distance && distance*5n>=limit*4n?'warn':'ok'
}

export function allocate(rows,cash) {
  cash=dec(cash)
  if(cash<0n || sum(rows.map(r=>r.target))!==hundred) throw Error('targets')
  const before=sum(rows.map(r=>r.value)), total=before+cash
  const plan=rows.map(r=>{
    const value=dec(r.value), target=dec(r.target), price=dec(r.price??'1')
    const lot=dec(r.lotSize??'0'), minimum=dec(r.minTrade??'0')
    if(value<0n || target<0n || price<=0n || minimum<0n || lot<0n) throw Error('bounds')
    const gap=max(0n,total*target/hundred-value)
    return {id:r.id,value,target,price,lot,minimum,gap,buy:0n,qty:0n}
  })
  let remaining=cash
  function spend(p,budget) {
    const cap=min(p.gap,p.buy+min(remaining,budget))
    const units=cap*one/p.price
    const qty=p.lot?units/p.lot*p.lot:units
    const amount=mul(qty,p.price)
    if(amount<=p.buy || amount<p.minimum || !qty) return
    remaining-=amount-p.buy
    p.buy=amount; p.qty=qty
  }
  const gaps=sum(plan.map(p=>p.gap))
  if(gaps) for(const p of plan) spend(p,cash*p.gap/gaps)
  // Redistribute residual units without crossing a target or making a short sale.
  for(let pass=0;remaining && pass<=plan.length;pass++) {
    const initial=remaining
    const open=plan.filter(p=>p.buy<p.gap && p.target>0n)
    const weights=sum(open.map(p=>p.target))
    for(const p of open) spend(p,initial*p.target/weights)
    if(remaining===initial) {
      for(const p of open.sort((a,b)=>a.target>b.target?-1:1)) spend(p,remaining)
      if(remaining===initial) break
    }
  }
  return {total,remaining,rows:plan.map(p=>({...p,after:p.value+p.buy,
    beforePct:before?p.value*hundred/before:0n,afterPct:total?(p.value+p.buy)*hundred/total:0n}))}
}

export function stress(values,shocks,fx,fxShock) {
  const rate=mul(fx,factor(fxShock))
  const rows=Object.entries(values).map(([id,value])=>{
    const change=factor(shocks[id]??'0')
    if(change<0n || rate<0n) throw Error('shock')
    const usd=mul(value,change)
    return {id,usd,irt:mul(usd,rate)}
  })
  const usd=sum(rows.map(r=>r.usd))
  return {rows,usd,irt:mul(usd,rate)}
}

// Fixed-point log and exponential for monthly growth and lognormal quantiles.
export function ln(x) {
  if(x<=0n) throw Error('domain')
  let k=0n
  while(x>2n*one) { x/=2n; k++ }
  while(x<one) { x*=2n; k-- }
  const z=div(x-one,x+one)
  let result=0n
  for(let i=1n,p=z;p && i<99n;i+=2n,p=mul(p,mul(z,z))) result+=p/i
  return 2n*result+k*dec('0.693147180559945309')
}

export function exp(x) {
  if(x<0n) return div(one,exp(-x))
  if(x>one) { const half=exp(x/2n); return mul(half,half) }
  let result=one,term=one
  for(let i=1n;term;i++) { term=mul(term,x)/i; result+=term }
  return result
}

export function project(start,monthly,goal,annual,volatility,months) {
  const sigma=dec(volatility)/100n
  if(!Number.isInteger(months) || months<0 || months>1200 || sigma<0n || sigma>dec('5') ||
    dec(start)<0n || dec(monthly)<0n || dec(goal)<0n) throw Error('projection')
  const growth=exp(ln(factor(annual))/12n)
  const variance=mul(sigma,sigma)
  let value=dec(start)
  const path=[]
  for(let m=0;m<=months;m++) {
    const t=BigInt(m)*one/12n
    const median=mul(value,exp(-mul(variance,t)/2n))
    const spread=m?mul(dec('1.281551565544600467'),mul(sigma,exp(ln(t)/2n))):0n
    path.push({m,value,p10:mul(median,exp(-spread)),p50:median,p90:mul(median,exp(spread))})
    value=mul(value,growth)+dec(monthly)
  }
  return {path,reached:path.find(p=>p.value>=dec(goal))?.m??null}
}

export function ladder(cash,price,steps,discount) {
  if(!Number.isInteger(steps)||steps<1||steps>100||dec(cash)<=0n||dec(discount)<0n) throw Error('steps')
  const slice=dec(cash)/BigInt(steps)
  return Array.from({length:steps},(_,i)=>{
    const unit=mul(price,factor(-BigInt(i)*dec(discount)))
    if(unit<=0n) throw Error('price')
    const amount=i===steps-1?dec(cash)-slice*BigInt(i):slice
    return {price:fmt(unit),amount:fmt(amount),qty:fmt(div(amount,unit))}
  })
}
