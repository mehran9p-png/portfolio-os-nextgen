import test from 'node:test'
import assert from 'node:assert/strict'
import {dec,fmt,sum} from '../../js/core/decimal.js'
import {foldBook,orders,value,xirr,schedule,exchange,csv,parseCSV,gregorian,jalali,month} from '../../js/core/books.js'
import {fresh,check,timeseries,simulation,goalsAt,forecast,radar} from '../../js/core/finance.js'
import {scan} from '../../js/services/networks.js'
import {encrypt,decrypt} from '../../js/services/crypto.js'

function portfolio(){
 const f=fresh()
 f.since='2025-01-01'
 f.accounts=['a','b'].map(id=>({id,ccy:'USD',initial:'100',name:id,start:f.since,kind:'cash'}))
 return f
}
const base={id:'1',date:'2025-01-02',qty:'20',price:'1',fee:'0',type:'transfer',to:'b',account:'a',
  asset:'',loan:'',category:'test',note:'گزارش, "test"\n۲',ref:''}

test('dates and fixed installment schedule',()=>{
 assert.equal(gregorian('۱۴۰۳/۰۱/۰۱'),'2024-03-20')
 assert.equal(jalali('2025-03-21'),'1404/01/01')
 assert.equal(jalali(month(gregorian('1403/06/31'),1)),'1403/07/30')
 assert.throws(()=>gregorian('1404/12/30'))
 const l={amount:'1200',rate:'0',count:12,first:'2025-03-21'}
 assert.equal(schedule(l)[0].payment,dec('100'))
 const interest=schedule({...l,rate:'12'})
 assert.equal(interest[0].interest,dec('12'))
 assert.equal(sum(interest.map(x=>x.principal)),dec('1200'))
 assert.equal(interest.at(-1).balance,0n)
})
test('XIRR and time-weighted cash flow exclusion',()=>{
 const rate=xirr([{date:'2025-01-01',amount:'-100'},{date:'2026-01-01',amount:'110'}])
 assert.ok(rate>dec('0.09999999')&&rate<dec('0.10000001'))
 assert.equal(xirr([{date:'2025-01-01',amount:'1'}]),null)
 const f=portfolio()
 f.entries.push(base,{...base,id:'2',type:'deposit',qty:'40'})
 const v=foldBook(f)
 assert.equal(v.accounts[0].cash,dec('120'))
 assert.equal(v.accounts[1].cash,dec('120'))
 const end=timeseries(f,[],{fx:'100'},'2025-01-03').at(-1)
 assert.equal(end.twr,dec('1'))
 assert.equal(end.usd,dec('240'))
 assert.equal(exchange('100','IRT','USD',{fx:'100'}),dec('1'))
})
test('schema, CSV and snapshot round trip',async()=>{
 const f=portfolio()
 f.entries.push(base)
 assert.deepEqual(parseCSV(csv(f.entries)),f.entries)
 const sealed=await encrypt(f,'test passphrase')
 assert.deepEqual(check(await decrypt(sealed,'test passphrase')),f)
 f.entries.push(base)
 assert.throws(()=>check(f))
})
test('separate custody, no zero quotes, 18-place assets',()=>{
 const f=portfolio()
 f.assets.push({id:'ETH',name:'manual ETH',qty:'1.000000000000000001',avg:'12',ccy:'USD'})
 f.wallets.push({id:'w',chain:'1',role:'mine',enabled:true})
 f.snaps.push({walletId:'w',ts:'2025-01-01',tokens:[{id:'eth',symbol:'ETH',qty:'2',price:'20'},{id:'u',symbol:'X',qty:'1',price:null}]})
 assert.equal(value(f,{ETH:'10'},'2025-01-02').gross,dec('250.00000000000000001'))
 assert.deepEqual(value(f,{},'2025-01-02').excluded,['manual ETH','X'])
 f.wallets[0].role='watch'
 assert.equal(value(f,{ETH:'10'},'2025-01-02').gross,dec('210.00000000000000001'))
})
test('fee-aware sales precede buys, cash reconciles',()=>{
 const items=[{id:'a',usd:dec('80')},{id:'b',usd:dec('20')}]
 const plan=orders(items,{a:'50',b:'50'},'1')
 assert.equal(plan[0].trade,dec('-30.3'))
 assert.equal(plan[1].trade,dec('29.7'))
 assert.equal(plan[1].free,0n)
 assert.throws(()=>orders(items,{a:'25'},'1'))
})
test('projection, goal, forecast and buy levels',()=>{
 const f=portfolio()
 const p=simulation('100',{...f.params,vol:'0',monthly:'10',annual:'0'})
 assert.equal(p.at(-1).low,dec('220'))
 assert.equal(goalsAt('100','220',12,'0'),dec('10'))
 f.recurring.push({amount:'5',ccy:'USD',start:f.since,type:'income'})
 const plan=forecast(f,{loans:[]},{},f.since)
 // 12 Dey: 19 of 30 days remain, followed by a full month.
 assert.equal(plan[0].delta,dec('3.166666666666666667'))
 assert.equal(plan[1].delta,dec('5'))
 assert.equal(fmt(radar(Array(8).fill({prices:{BTC:'100'}}),'5')[0].zone),'95')
})
test('confirmed BTC activity and provider failover',async()=>{
 const address='bc1'+'x'.repeat(30)
 const send=async url=>{
   if(url.includes('blockstream'))throw Error()
   return {ok:true,json:async()=>url.endsWith('chain')?[{txid:'t',vout:[{value:100,scriptpubkey_address:address}],vin:[],status:{block_time:100}}]:
    {chain_stats:{funded_txo_sum:110,spent_txo_sum:10}}}
 }
 const x=await scan({id:'1',chain:'BTC',address},{BTC:'10'},send)
 assert.equal(x.tokens[0].qty,'0.000001')
 assert.equal(x.activity[0].type,'in')
})
