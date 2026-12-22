import {dec, mul, div, sum} from './decimal.js'

function ordered(events) {
  const seen = new Set()
  return events.filter(e => !seen.has(e.id) && seen.add(e.id))
    .sort((a,b) => Date.parse(a.ts) - Date.parse(b.ts))
}

function apply(book, e) {
  const p = book[e.assetId] ??= {qty:0n,cost:0n,realized:0n,average:0n}
  const q = dec(e.qty), unit = dec(e.unitPrice)
  if ((q <= 0n && e.type !== 'adjust') || !q || unit < 0n || dec(e.usdIrt)<=0n)
    throw Error('invalid')
  const price = e.priceCcy === 'IRT' ? div(unit,e.usdIrt) : unit
  const outgoing = ['sell','withdraw','fee'].includes(e.type) || q < 0n
  if (e.type === 'transfer') return 0n
  if (outgoing) {
    const size = q < 0n ? -q : q
    if (size > p.qty) throw Error('oversell')
    const cost = p.cost * size / p.qty
    p.cost -= cost
    p.qty -= size
    if (e.type === 'sell') p.realized += mul(size,price) - cost
    if (e.type === 'fee') p.realized -= cost
  } else {
    p.cost += mul(q,price)
    p.qty += q
  }
  p.average = p.qty ? div(p.cost,p.qty) : 0n
  return e.type === 'deposit' ? mul(q,price) : e.type === 'withdraw' ? -mul(q,price) : 0n
}

export function fold(events, until='9999-12-31') {
  const book = Object.create(null)
  for (const e of ordered(events)) if (e.ts.slice(0,10) <= until) apply(book,e)
  return book
}

export function positions(book, prices) {
  const rows = Object.entries(book).map(([id,p]) => {
    const value = !p.qty ? 0n : prices[id] == null ? null : mul(p.qty,prices[id])
    return {...p,id,value,unrealized:value == null ? null : value-p.cost}
  })
  const total = rows.some(r=>r.value==null) ? null : sum(rows.map(r=>r.value))
  for (const r of rows) r.weight = total ? div(r.value,total) : null
  return {rows,total}
}

export function convert(value,ccy,prices,fx) {
  if (value==null) return null
  if (ccy==='USD') return dec(value)
  if (ccy==='IRT') return fx ? mul(value,fx) : null
  return prices[ccy] ? div(value,prices[ccy]) : null
}

const day = 86400000
export function curve(events,history,maxAge=3) {
  const queue=ordered(events), book=Object.create(null), last=new Map(), result=[]
  let index=0, net=0n, netIrt=0n, prior=null, priorFx=null, twr=dec('1'), twrIrt=dec('1')
  const rows = new Map(history.map(r=>[r.date,r]))
  const dates = [...rows.keys()].sort()
  if (!dates.length) return result
  for(let t=Date.parse(dates[0]); t<=Date.parse(dates.at(-1)); t+=day) {
    const date=new Date(t).toISOString().slice(0,10), row=rows.get(date)
    for (const [k,v] of Object.entries(row?.prices ?? {})) if(v!=null) last.set(k,{v,t})
    const prices=Object.create(null), carried=[]
    for(const [k,item] of last) if(t-item.t <= maxAge*day) {
      prices[k]=item.v
      if(t!==item.t) carried.push(k)
    }
    let flow=0n, flowIrt=0n
    while(queue[index]?.ts.slice(0,10)<=date) {
      const e=queue[index++], amount=apply(book,e)
      flow+=amount
      flowIrt+=mul(amount,e.usdIrt)
    }
    if (!index) continue
    net+=flow
    netIrt+=flowIrt
    const usd=positions(book,prices).total
    const irt=convert(usd,'IRT',prices,row?.usdIrt)
    // End-of-day external flows. Never link a return across an unpriced interval.
    if (prior && usd!=null) twr=twr*(usd-flow)/prior
    if (priorFx && irt!=null) twrIrt=twrIrt*(irt-flowIrt)/priorFx
    prior=usd
    priorFx=irt
    result.push({date,usd,irt,net,netIrt,flow,carried,twr:usd==null?null:twr,
      twrIrt:irt==null?null:twrIrt,incomplete:usd==null || irt==null})
  }
  return result
}

export function drawdown(points) {
  let peak=0n, start=null, worst=0n, level=0n, trough=null, from=null, recovery=null
  for(const {date,twr} of points) {
    if(twr==null) continue
    if(level && !recovery && twr>=level) recovery=date
    if(twr>=peak) { peak=twr; start=date }
    const loss=peak ? div(peak-twr,peak) : 0n
    if(loss>worst) {
      worst=loss; level=peak; trough=date; from=start; recovery=null
    }
  }
  return {worst,from,trough,recovery,duration:from ?
    (Date.parse(recovery ?? points.at(-1).date)-Date.parse(from))/day : 0}
}
