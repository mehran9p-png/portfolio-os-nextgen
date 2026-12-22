import {dec} from './decimal.js'
import {fold} from './ledger.js'
import {valid} from './wallet.js'

export const blank=()=>({version:2,events:[],wallets:[],snapshots:[],settings:{},targets:{},
  rules:[],goals:[],liabilities:[]})
const object=x=>x!==null && typeof x==='object' && !Array.isArray(x)
const text=x=>typeof x==='string'
const requireValid=x=>{if(!x) throw Error('invalid')}
const timestamp=x=>text(x)&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(x)&&Number.isFinite(Date.parse(x))
const safe=x=>text(x)&&x.length>0&&!['__proto__','constructor','prototype'].includes(x)
const money=x=>text(x)&&/^-?\d+(\.\d{1,18})?$/.test(x)
const currency=x=>['USD','IRT'].includes(x)

export function migrate(data) {
  requireValid(object(data))
  if(data.version===1) {
    requireValid(Array.isArray(data.events))
    data={...blank(),...data,version:2,events:data.events.map(e=>({tags:[],note:'',...e}))}
  }
  return validate(data)
}

export function validate(data) {
  requireValid(object(data)&&data.version===2&&object(data.settings)&&object(data.targets))
  requireValid(Object.keys(data).every(k=>Object.hasOwn(blank(),k)))
  for(const [k,v] of Object.entries(blank())) if(Array.isArray(v)) {
    requireValid(Array.isArray(data[k]))
    const ids=new Set()
    for(const row of data[k]) {
      requireValid(object(row)&&safe(row.id)&&!ids.has(row.id))
      ids.add(row.id)
    }
  }
  for(const e of data.events) {
    requireValid(/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(e.id)&&timestamp(e.ts)&&
      'buy sell deposit withdraw transfer fee adjust'.split(' ').includes(e.type)&&safe(e.assetId)&&
      currency(e.priceCcy)&&[e.qty,e.unitPrice,e.usdIrt].every(money)&&text(e.note)&&
      Array.isArray(e.tags)&&e.tags.every(text))
    for(const k of ['reason','emotion','horizon','confidence','txHash','logIndex'])
      requireValid(e[k]===undefined||text(e[k]))
  }
  fold(data.events)
  const s=data.settings
  for(const [k,allowed] of Object.entries({theme:['dark','light'],digits:['fa','latin'],
    calendar:['persian','gregory'],denom:['USD','IRT','BTC','GOLD18']}))
    requireValid(s[k]===undefined||allowed.includes(s[k]))
  if(s.manualPrices!==undefined) {
    requireValid(object(s.manualPrices))
    for(const [id,q] of Object.entries(s.manualPrices))
      requireValid(safe(id)&&object(q)&&money(q.value)&&dec(q.value)>0n&&timestamp(q.ts))
  }
  if(s.band!==undefined)requireValid(money(s.band)&&dec(s.band)>=0n)
  if(s.minutes!==undefined)requireValid(/^\d+$/.test(s.minutes)&&+s.minutes>=1&&+s.minutes<=1440)
  for(const k of ['manual','relative','private'])if(k in s)requireValid(typeof s[k]==='boolean')
  if('indexerKey' in s)requireValid(object(s.indexerKey)&&s.indexerKey.kdf==='PBKDF2-SHA256'&&text(s.indexerKey.ct))
  for(const g of data.goals)requireValid(text(g.name)&&[g.monthly,g.amount,g.annual,g.vol].every(money)&&
    Number.isInteger(g.months)&&g.months>=0&&g.months<=1200&&dec(g.annual)>dec('-100')&&
    dec(g.annual)<=dec('10000')&&dec(g.monthly)>=0n&&dec(g.amount)>=0n&&dec(g.vol)>=0n&&dec(g.vol)<=dec('500'))
  for(const r of data.rules)requireValid(['news','price','drift','wallet','peg'].includes(r.type)&&
    money(r.limit)&&dec(r.limit)>0n&&safe(r.assetId))
  for(const w of data.wallets) requireValid(text(w.label)&&valid(w.address)&&['mine','watch'].includes(w.role)&&
    typeof w.enabled==='boolean'&&Array.isArray(w.chains)&&w.chains.every(safe))
  for(const l of data.liabilities) requireValid(currency(l.ccy)&&text(l.name)&&money(l.balance)&&
    dec(l.balance)>=0n&&(l.rate==null||money(l.rate)))
  for(const [id,v] of Object.entries(data.targets)) requireValid(safe(id)&&money(v)&&dec(v)>=0n&&dec(v)<=dec('100'))
  for(const s of data.snapshots) requireValid(timestamp(s.ts)&&safe(s.walletId)&&Array.isArray(s.tokens)&&
    s.tokens.every(t=>safe(t.id)&&money(t.qty)&&dec(t.qty)>=0n&&(t.price==null||money(t.price)&&dec(t.price)>0n))&&
    (s.activity==null||Array.isArray(s.activity)&&s.activity.every(a=>safe(a.txHash)&&text(a.logIndex)&&
      safe(a.assetId)&&timestamp(a.ts)&&money(a.qty))))
  return data
}

export function merge(current,incoming) {
  const a=validate(current), b=migrate(incoming), out=blank()
  for(const [k,v] of Object.entries(out)) {
    if(Array.isArray(v)) out[k]=[...new Map([...a[k],...b[k]].map(r=>[r.id,r])).values()]
    else if(object(v)) out[k]={...a[k],...b[k]}
  }
  return validate(out)
}

export const matches=(item,assets)=>item.assets.some(id=>assets.includes(id))

export function alerts(rules,previous,current) {
  return rules.filter(r=>{
    const id=r.assetId
    switch(r.type) {
      case 'price': {
        const a=previous.prices?.[id], b=current.prices?.[id]
        if(a==null || b==null) return false
        const x=dec(a)-dec(r.limit), y=dec(b)-dec(r.limit)
        return x<0n&&y>=0n || x>0n&&y<=0n
      }
      case 'drift': return current.drift?.[id]==='breach' && previous.drift?.[id]!=='breach'
      case 'peg': {
        const p=dec(current.pegs?.[id]??'0'), old=dec(previous.pegs?.[id]??'0'), limit=dec(r.limit)
        return (p>=limit||p<=-limit)&&old<limit&&old>-limit
      }
      case 'wallet': return !!current.changed?.includes(r.walletId)
      case 'news': return current.news?.some(i=>i.score>=r.limit&&matches(i,current.held)&&
        !previous.news?.some(p=>p.id===i.id))
      default:return false
    }
  })
}
