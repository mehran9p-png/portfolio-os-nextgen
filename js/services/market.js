import {blank} from '../core/user.js'
import {dec,fmt} from '../core/decimal.js'

export async function load(path) {
  const response=await fetch('./'+path,{cache:'no-cache'})
  if(!response.ok)throw Error('load')
  return response.json()
}
export async function history(from,to) {
  const jobs=[]
  const years=await load('config/years.json')
  for(let y=+from.slice(0,4);y<=+to.slice(0,4);y++)
    if(years.includes(String(y)))jobs.push(load('data/history/'+y+'.json').catch(()=>[]))
  return (await Promise.all(jobs)).flat().filter(r=>r.date>=from&&r.date<=to)
}
export async function market(settings) {
  const names=['prices','news','signals','briefing','meta']
  const result=Object.fromEntries(await Promise.all(names.map(async k=>[k,await load('data/'+k+'.json')])))
  const now=new Date().toISOString().slice(0,10)
  result.history=await history(settings.from??now.slice(0,4)+'-01-01',now)
  return result
}

export async function demo() {
  const f=await load('demo.json'), user=blank()
  const date=d=>new Date(Date.now()-86400000*d).toISOString()
  const history=[]
  let seed=1209
  const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return BigInt(seed%431)-215n}
  const indices=Object.keys(f.assets).map(()=>9000n)
  for(let i=0;i<=366;i++) {
    const prices={}
    Object.entries(f.assets).forEach(([id,base],j)=>{
      const move=next()
      indices[j]+=move/2n+6n+(i>240&&i<265?-85n:0n)
      const idx=id.startsWith('USD')?10000n+move/60n:indices[j]
      prices[id]=fmt(dec(base)*idx/10000n)
    })
    history.push({date:date(366-i).slice(0,10),prices,usdIrt:fmt(dec(f.fx)*BigInt(9000+i*4)/10000n)})
  }
  user.events=f.events.map(([assetId,qty,d],i)=>({id:'10000000-0000-4000-8000-00000000000'+i,ts:date(d),
    assetId,type:'deposit',qty,unitPrice:history[366-d].prices[assetId],usdIrt:history[366-d].usdIrt,
    priceCcy:'USD',note:'',tags:[]}))
  user.targets=f.targets;user.wallets=f.wallets
  for(const w of f.wallets) for(const d of [30,7,1,0]) {
    const qty=d?'0.35':'0.4'
    user.snapshots.push({id:w.id+d,walletId:w.id,ts:date(d),tokens:[{id:'1:ETH',symbol:'ETH',assetId:'ETH',
      price:history[366-d].prices.ETH,qty}],activity:d?[]:[{txHash:'0x'+'1'.repeat(64),logIndex:'0',
        assetId:'ETH',qty:'0.05',type:'in',ts:date(0)}]})
  }
  const last=history.at(-1),meta={source:'demo',stale:false,asOf:date(0)}
  const prices={generatedAt:date(0),schemaVersion:2,usdIrt:{value:last.usdIrt,...meta},assets:{}}
  for(const [id,priceUsd] of Object.entries(last.prices))prices.assets[id]={priceUsd,...meta}
  const news=f.stories.map(([id,title],i)=>({id,title,assets:[id],ts:date(i),source:'demo',url:'',lang:'fa',
    sentiment:'auto:neutral',snippet:'',score:40-i*3}))
  return {user,prices,history,news,briefing:{auto:true,date:last.date,bullets:news.map(i=>({text:i.title,assets:i.assets,urls:[]}))},
    signals:{pegs:{USDT:'-0.02'},moves:[{assetId:'SOL',pct:'5.2'}],gasGwei:'12',btcDominance:'54'}}
}
