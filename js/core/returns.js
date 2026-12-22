import {dec,div,mul,ratio} from './decimal.js'

const day = 86400000
export function logs(series) {
  const out=[]
  for(let i=1;i<series.length;i++) {
    const a=series[i-1], b=series[i]
    if(a.value!=null && b.value!=null && dec(a.value)>0n && dec(b.value)>0n &&
      Date.parse(b.date)-Date.parse(a.date)===day)
      out.push({date:b.date,value:Math.log(ratio(b.value,a.value))})
  }
  return out
}

const mean = xs=>xs.reduce((a,b)=>a+b,0)/xs.length
export function correlation(a,b) {
  const right=new Map(b.map(p=>[p.date,p.value]))
  const shared=a.filter(p=>right.has(p.date))
  if(shared.length<30) return 'insufficient_data'
  const x=shared.map(p=>p.value), y=shared.map(p=>right.get(p.date))
  const mx=mean(x), my=mean(y)
  let xx=0, yy=0, xy=0
  for(let i=0;i<x.length;i++) {
    xx+=(x[i]-mx)**2; yy+=(y[i]-my)**2; xy+=(x[i]-mx)*(y[i]-my)
  }
  if(Math.min(xx,yy)/x.length<1e-16) return 'insufficient_variance'
  return Math.max(-1,Math.min(1,xy/Math.sqrt(xx*yy)))
}

export function risk(series) {
  const r=logs(series).map(p=>p.value).sort((a,b)=>a-b)
  if(r.length<2) return null
  const avg=mean(r)
  return {volatility:Math.sqrt(365*r.reduce((s,x)=>s+(x-avg)**2,0)/(r.length-1)),
    var95:Math.max(0,-Math.expm1(r[Math.ceil(.05*r.length)-1]))}
}

export function matrix(series,days) {
  const cutoff=Math.max(...Object.values(series).map(s=>Date.parse(s.at(-1)?.date)||0))-days*day
  const items=Object.entries(series).map(([id,s])=>[id,logs(s).filter(p=>Date.parse(p.date)>cutoff)])
  return Object.fromEntries(items.map(([id,x])=>[id,Object.fromEntries(
    items.map(([key,y])=>[key,correlation(x,y)]))]))
}

export function peers(history,equity,period,ccy) {
  const sorted=[...history].sort((a,b)=>a.date.localeCompare(b.date))
  if(!sorted.length) return []
  const end=sorted.at(-1).date, stamp=Date.parse(end)
  let start
  if(period==='YTD') start=end.slice(0,4)+'-01-01'
  else if(period==='1Y') {
    const previous=String(+end.slice(0,4)-1)+end.slice(4)
    start=new Date(previous).getUTCMonth()===new Date(end).getUTCMonth()?previous:previous.slice(0,8)+'28'
  } else start=new Date(stamp-parseInt(period,10)*day).toISOString().slice(0,10)
  const ids=new Set(sorted.flatMap(r=>Object.keys(r.prices)))
  const book=new Map(equity.map(r=>[r.date,r]))
  const rows=[...ids,'portfolio'].map(id=>{
    const samples=sorted.map(r=>{
      const p=r.prices[id]
      const value=id==='portfolio' ? book.get(r.date)?.[ccy==='IRT'?'twrIrt':'twr'] :
        p==null ? null : ccy==='IRT' ? (r.usdIrt?mul(p,r.usdIrt):null) : dec(p)
      return {date:r.date,value:value??null}
    })
    const gap=p=>Math.abs(Date.parse(p.date)-Date.parse(start))
    const b=samples.findLast(p=>p.value!=null&&stamp-Date.parse(p.date)<=3*day)
    const a=samples.filter(p=>p.value!=null&&p.date<b?.date&&gap(p)<=3*day).sort((x,y)=>gap(x)-gap(y))[0]
    const spark=samples.filter(p=>p.date>=(a?.date??start))
    const continuous=id!=='portfolio'||(a&&b&&b.date===end&&equity.filter(p=>p.date>=a.date&&p.date<=b.date)
      .every(p=>p[ccy==='IRT'?'twrIrt':'twr']!=null))
    const change=a?.value && b?.value!=null && continuous ? div(b.value-a.value,a.value) : null
    return {id,spark,change}
  }).sort((a,b)=>a.change===b.change?0:a.change==null?1:b.change==null?-1:a.change>b.change?-1:1)
  return rows.map((r,i)=>({...r,rank:r.change==null?null:i+1}))
}
