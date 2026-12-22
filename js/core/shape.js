import {dec} from './decimal.js'
import {rpcURL} from '../services/rpc.js'
import {validateEnvelope} from '../services/crypto.js'

const requireValue=ok=>{if(!ok)throw Error('field')}
const text=v=>typeof v==='string'
const safe=k=>text(k)&&k.trim()&&!['proto','__proto__','constructor','prototype'].includes(k.toLowerCase())&&!Object.hasOwn(Object.prototype,k)
const date=v=>text(v)&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v
const stamp=v=>text(v)&&date(v.slice(0,10))&&(date(v)||/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v)))
function fields(obj,keys){
 requireValue(obj&&typeof obj==='object'&&Object.getPrototypeOf(obj)===Object.prototype)
 for(const k of Object.keys(obj))requireValue(safe(k)&&(!keys||keys.includes(k)))
}
const columns={
 accounts:'name kind ccy initial start',
 assets:'code name kind ccy qty avg price yesterday fee sector expected start priceDate override walletId tokenId',
 loans:'name amount ccy rate count paid asset units first start',
 goals:'name amount date',
 opportunities:'name income safety liquidity',
 rules:'asset side amount',
 recurring:'category type amount ccy start end',
 budgets:'category amount',
 wallets:'name label chain address role network symbol rpc enabled failed chains',
 entries:'date type account to asset loan qty price fee category note ref chainOnly ts direction',
 snaps:'walletId ts tokens activity missing'
}
const decimals='initial qty avg price yesterday fee expected amount rate units income safety liquidity'.split(' ')
const bools='override enabled failed chainOnly'.split(' ')
export function validateFields(f,defaults){
 fields(f,[...Object.keys(defaults),'demo','since','seen'])
 if('demo' in f)requireValue(typeof f.demo==='boolean')
 if('seen' in f)requireValue(stamp(f.seen))
 fields(f.params,Object.keys(defaults.params))
 fields(f.settings,['theme','digits','unit','private','calendar','rpcKey'])
 const s=f.settings
 requireValue(['light','dark'].includes(s.theme)&&['fa','latin'].includes(s.digits))
 if('private' in s)requireValue(typeof s.private==='boolean')
 if('calendar' in s)requireValue(['persian','gregory'].includes(s.calendar))
 if('rpcKey' in s){
   fields(s.rpcKey,['url','cipher'])
   rpcURL(s.rpcKey.url);validateEnvelope(s.rpcKey.cipher)
 }
 fields(f.manual);fields(f.targets)
 for(const m of Object.values(f.manual)){
   fields(m,['value','ts','vault'])
   requireValue(stamp(m.ts))
   if('vault' in m){
     fields(m.vault,['underlying','qty','block','shares'])
     requireValue(text(m.vault.underlying)&&text(m.vault.block)&&dec(m.vault.qty)>0n&&dec(m.vault.shares)>0n)
   }
 }
 requireValue(f.unhide.every(safe))
 for(const [key,list] of Object.entries(columns))for(const r of f[key]){
   fields(r,['id',...list.split(' ')])
   requireValue(safe(r.id))
   for(const [k,v] of Object.entries(r)){
     if(decimals.includes(k)){dec(v);continue}
     if(bools.includes(k))requireValue(typeof v==='boolean')
     else if(['paid','count'].includes(k))requireValue(Number.isInteger(v)&&v>=0)
     else if(['activity','tokens','missing','chains'].includes(k))requireValue(Array.isArray(v))
     else if(k==='ts')requireValue(stamp(v))
     else if(['date','start','priceDate','first'].includes(k)||k==='end'&&v)requireValue(date(v))
     else requireValue(text(v))
     if(['asset','account','to','loan','walletId','tokenId'].includes(k)&&v)requireValue(safe(v))
   }
   if(list.split(' ').includes('name'))requireValue(text(r.name)&&r.name.trim())
 }
 for(const w of f.wallets){
   if(w.rpc)rpcURL(w.rpc)
   requireValue(typeof w.enabled==='boolean'&&(!w.chains||w.chains.every(text)))
 }
 for(const a of f.assets){
   requireValue(!!a.walletId===!!a.tokenId)
   if(a.walletId)requireValue(f.wallets.some(w=>w.id===a.walletId)&&f.snaps.some(s=>s.walletId===a.walletId&&s.tokens.some(t=>t.id===a.tokenId)))
 }
 for(const l of f.loans)requireValue(date(l.first)&&Number.isInteger(l.paid)&&l.paid<=l.count)
 for(const r of f.recurring)requireValue(['income','expense'].includes(r.type)&&(!r.end||r.end>=r.start))
 for(const r of f.rules)requireValue(['up','down'].includes(r.side)&&safe(r.asset))
 for(const snap of f.snaps){
   requireValue(snap.missing?.every(text)&&f.wallets.some(w=>w.id===snap.walletId))
   for(const t of snap.tokens){
     fields(t,'id symbol qty price kind source assetId native cached hidden manual liquidity spam floor'.split(' '))
     requireValue(safe(t.id))
     for(const k of ['native','cached','hidden','manual','spam','floor'])if(k in t)requireValue(typeof t[k]==='boolean')
     for(const k of ['kind','source','assetId','liquidity'])if(k in t)requireValue(text(t[k]))
   }
   for(const t of snap.activity){
     fields(t,'txHash ts assetId qty type logIndex fee feeAsset direction'.split(' '))
     requireValue(stamp(t.ts)&&text(t.assetId)&&text(t.type))
     if(t.fee!=null)requireValue(dec(t.fee)>=0n)
     if(t.logIndex!=null)requireValue(text(t.logIndex)||Number.isSafeInteger(t.logIndex))
     for(const k of ['direction','feeAsset'])if(k in t)requireValue(text(t[k]))
   }
 }
}
