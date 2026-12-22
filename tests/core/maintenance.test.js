import test from 'node:test'
import assert from 'node:assert/strict'
import {dec,div,mul,fmt} from '../../js/core/decimal.js'
import {foldBook,value,exchange,dateAt,schedule,xirrDetail} from '../../js/core/books.js'
import {fresh,check,timeseries,shockFactor,forecast,simulation,goalsAt,budgetSpent,radar} from '../../js/core/finance.js'
import {peers} from '../../js/core/returns.js'
import {encrypt,decrypt,strong} from '../../js/services/crypto.js'
import {sender,rpcURL,lock,unlock} from '../../js/services/rpc.js'
import {vaultQuote} from '../../js/services/valuation.js'

const start='2025-01-01',d=i=>dateAt(start,i)
const account={id:'cash',name:'test',kind:'cash',ccy:'USD',start,initial:'100'}
const asset={id:'SOL',name:'manual',kind:'crypto',ccy:'USD',start,qty:'2',avg:'5',price:'5',priceDate:start,fee:'0',expected:'0',yesterday:'0'}
const wallet={id:'w',chain:'1',address:'synthetic',name:'mock',role:'mine',enabled:true}
const token={id:'1:mock',symbol:'SOL',qty:'3',price:'7'}
const snap=(i,t=token)=>({id:'s'+i,walletId:'w',ts:d(i)+'T01:00:00Z',tokens:[t],activity:[],missing:[]})
const book=()=>({...fresh(),since:start,accounts:[{...account}]})
const entry=(type,i,qty='10')=>({id:'e'+i,date:d(i),type,account:'cash',price:'1',qty,fee:'0'})
const fx={fx:'100000'}
test('01 | future 90 and 2 × 5 enter only on the correct date',()=>{
 const f=book()
 f.accounts.push({...account,id:'later',initial:'90',start:d(1)})
 f.assets=[{...asset,start:d(1)}]
 assert.deepEqual(timeseries(check(f),[],{SOL:'5'},d(1)).map(r=>fmt(r.usd)),['100','200'])
})
test('02 | SOL 2 × 5 + 3 × 7 = 31, explicit link = 21, watch = 10',()=>{
 const f={...fresh(),assets:[{...asset}],wallets:[{...wallet}],snaps:[snap(0)]}
 const total=()=>fmt(value(check(f),{SOL:'5'},start).net)
 assert.equal(total(),'31')
 Object.assign(f.assets[0],{walletId:'w',tokenId:token.id})
 assert.equal(total(),'21')
 f.wallets[0].role='watch'
 assert.equal(total(),'10')
 f.wallets[0].role='mine';f.since=start;f.snaps=[snap(1)]
 assert.equal(timeseries(f,[],{},d(1))[1].twr,dec('1'))
})
test('06/07 | missing 7 units, 36 h cutoff, stale wallet removed from total',()=>{
 const f={...book(),wallets:[wallet],snaps:[snap(0,{...token,qty:'7',price:null})]}
 const total=ms=>value(f,{},d(1),undefined,Date.parse(snap(0).ts)+ms)
 assert.deepEqual(total(0).missing,[{label:'SOL',qty:dec('7'),ccy:'واحد'}])
 f.snaps=[snap(0)]
 assert.equal(total(129600000).net,dec('121'))
 assert.equal(total(129600001).net,dec('100'))
 assert.ok(total(129600001).walletAges[0].stale)
 assert.equal(total(129600001).walletAges[0].subtotal,dec('21'))
})
test('08 | 100 + income 10 − expense 10 gives 1, 1, 1 investment index',()=>{
 const f=book()
 f.entries=[entry('income',1),entry('expense',2)]
 const xs=timeseries(check(f),[],{},d(2))
 assert.deepEqual(xs.map(x=>fmt(x.usd)),['100','110','100'])
 assert.deepEqual(xs.map(x=>fmt(x.twr)),['1','1','1'])
})
test('09 | reject cash transfer of 100 at 2, conserve cash at 1',()=>{
 const f=book()
 f.accounts.push({...account,id:'b',initial:'0'})
 f.entries=[{...entry('transfer',0,'100'),to:'b',price:'2'}]
 assert.throws(()=>check(f),/transfer/)
 f.entries[0].price='1'
 assert.deepEqual(foldBook(check(f)).accounts.map(r=>fmt(r.cash)),['0','100'])
})
test('10 | midperiod addition, 100 near deposit instead of closing 300, gap recovery',()=>{
 const t=(qty,price)=>({id:'1:ETH',symbol:'ETH',native:true,qty,price})
 const f={...book(),wallets:[wallet],snaps:[snap(1,t('1','75')),snap(2,t('2','300')),snap(3,t('3','300')),snap(4,t('3','400'))]}
 f.snaps[1].ts=d(2)+'T22:00:00Z'
 f.entries=[{...entry('deposit',2,'1'),chainOnly:true,account:'w',category:'ETH',ref:'mock',ts:d(2)+'T00:01:00Z'}]
 const xs=timeseries(check(f),[{date:d(2),prices:{ETH:'100'}}],{ETH:'400'},d(4))
 assert.deepEqual(xs.slice(0,2).map(r=>fmt(r.twr)),['1','1'])
 assert.equal(xs[2].flow,dec('100'))
 assert.equal(xs[3].twr,null)
 assert.equal(xs[4].twr,dec('1.3'))
})
test('11 | reject −100.01%, allow −100% price shock',()=>{
 assert.throws(()=>shockFactor('-100.01'))
 assert.equal(shockFactor('-100'),0n)
})
test('12 | 19/30 current month, inclusive end and overdue 40 exactly once',()=>{
 const f=book()
 f.recurring=[{id:'r',start,ccy:'USD',type:'income',amount:'300',end:d(20)}]
 const v={loans:[{ccy:'USD',remaining:[{date:d(-8),payment:'40'}]}]}
 const xs=forecast(check(f),v,fx,start)
 assert.equal(xs.length,12)
 assert.deepEqual(xs.slice(0,3).map(r=>[fmt(r.income),fmt(r.expense),r.late]),[['190','40',true],['20','0',false],['0','0',false]])
 assert.equal(xs[0].overdue,dec('40'))
 f.recurring[0].end=d(-1);assert.throws(()=>check(f))
})
test('13 | 100 to 220 in 12 months at 0% requires 10/month instead of 250',()=>{
 const required=goalsAt('100','220',12,'0')
 assert.equal(required,dec('10'))
 const rows=simulation('100',{...fresh().params,annual:'0',monthly:fmt(required)})
 assert.equal(rows.findIndex(r=>r.base>=dec('220')),12)
})
test('14 | missing FX remains unavailable and fee 2 raises 10 expense to 12',()=>{
 const f=book()
 f.entries=[{...entry('expense',0),fee:'2',category:'x'}]
 assert.equal(exchange('0','USD','IRT',{}),null)
 assert.equal(budgetSpent(f,'1403/10','x',{}),null)
 assert.equal(budgetSpent(f,'1403/10','x',fx),dec('1200000'))
 f.accounts[0].ccy='IRT'
 assert.equal(value(f,{},start).net,null)
})
test('19 | reject added fields, wrong names, plaintext RPC and prototype IDs',()=>{
 for(const change of [{secret:true},{name:5},{id:'proto'},{id:'__proto__'},{id:'constructor'}]){
   assert.throws(()=>check({...book(),accounts:[{...account,...change}]}))
 }
 assert.throws(()=>check({...book(),extra:1}))
 assert.throws(()=>check({...book(),settings:{...fresh().settings,rpcKey:'plaintext'}}))
})
test('20 | reject one character and preserve PBKDF2 600000 GCM envelope',async()=>{
 const phrase='Synthetic-only-123'
 await assert.rejects(encrypt(book(),'a'))
 assert.ok(!strong('aaaaaaaaaaaaaaaa'))
 const box=await encrypt(book(),phrase)
 assert.equal(box.iter,600000)
 assert.equal(box.kdf,'PBKDF2-SHA256')
 assert.deepEqual(check(await decrypt(box,phrase)),book())
 await assert.rejects(decrypt({...box,extra:1},phrase))
})
test('23 | scoped ERC-4626 read, explicit and automatic lock, reject URL credentials',async()=>{
 const c={},url='https://mock.invalid/rpc',key='synthetic-only-42'
 for(const s of ['/secret','?key=test','/rpc/secret','#x'])assert.throws(()=>rpcURL('https://mock.invalid'+s))
 assert.throws(()=>rpcURL('https://test:test@mock.invalid'))
 assert.throws(()=>unlock(c,{url,key:'a'}))
 const seen=[],vault='0x'+'1'.repeat(40),asset='0x'+'2'.repeat(40)
 const send=sender(c,{rpc:url},async(u,options)=>{
   seen.push(options.headers?.['X-API-Key'])
   if(!options.body)return
   const {method,params}=JSON.parse(options.body)
   assert.ok(['eth_call','eth_chainId','eth_blockNumber'].includes(method))
   let result=method==='eth_chainId'?'0x1':'0x55'
   if(method==='eth_call'){
     const {to,data}=params[0]
     const v=data==='0x38d52e0f'?BigInt(asset):data==='0x313ce567'?to===vault?18n:6n:2500000n
     result='0x'+v.toString(16).padStart(64,'0')
   }
   return {ok:true,json:async()=>({result,id:1})}
 })
 unlock(c,{url,key})
 try{
   const quote=await vaultQuote('1',{id:'1:'+vault,qty:'2'},[url],send)
   assert.equal(quote.qty,'2.5')
   assert.ok(seen.length>=5&&seen.every(x=>x===key))
   await send('https://other.invalid');assert.equal(seen.at(-1),undefined)
 }finally{lock(c)}
 await send(url);assert.equal(seen.at(-1),undefined)
 unlock(c,{url,key},15)
 await new Promise(resolve=>setTimeout(resolve,40))
 assert.equal(c.rpcKey,null)
 await send(url);assert.equal(seen.at(-1),undefined)
})
test('27 | signed half-up ties, loan 12%/12, cap, opening fee and XIRR reasons',()=>{
 assert.equal(mul('-0.000000000000000001','0.5'),-1n)
 assert.equal(div('0.000000000000000001','2'),1n)
 const loan={amount:'100',count:12,rate:'12',first:start}
 assert.equal(schedule(loan)[0].interest,dec('1'))
 assert.throws(()=>schedule({...loan,rate:'101'}))
 const f={...book(),assets:[asset],entries:[{...entry('opening',0,'100'),asset:'SOL',fee:'2'}]}
 assert.equal(foldBook(f).flows[0].amount,dec('98'))
 const irr=amounts=>xirrDetail(amounts.map((amount,i)=>({date:d(i*365),amount})))
 assert.match(irr(['-100','230','-132']).reason,/چند ریشه/)
 assert.match(irr(['-1','200']).reason,/خارج/)
})
test('27 | nearest peer day, nonnegative radar and 12% effective annual growth',()=>{
 const h=[0,2,5,10].map(i=>({date:d(i),prices:{BTC:String(i+1)}}))
 assert.equal(peers(h,[],'7D','USD').find(x=>x.id==='BTC').spark[0].date,d(2))
 assert.deepEqual(radar([...h,...h],'60').map(x=>x.zone>=0n),[true,true,true])
 const p={...fresh().params,monthly:'0',vol:'0',annual:'12',inflation:'12'}
 const r=simulation('100',p).at(-1)
 assert.equal(r.base,r.real)
 assert.ok(r.base-dec('112')<5000n&&r.base-dec('112')> -5000n)
 assert.equal(goalsAt('100',fmt(r.base),12,'12'),0n)
})
test('10 | first deposit and empty opening snapshot use nearest quote',()=>{
 const t={id:'1:ETH',symbol:'ETH',native:true,qty:'1',price:'300'}
 const closing={...snap(2,t),ts:d(2)+'T22:00:00Z'}
 const f={...book(),wallets:[wallet],entries:[{...entry('deposit',2,'1'),account:'w',chainOnly:true,ref:'first',category:'ETH',ts:d(2)+'T00:02:00Z'}]}
 for(const snaps of [[closing],[{...snap(1),tokens:[]},closing]]){
   const rows=timeseries(check({...f,snaps}),[{date:d(2),prices:{ETH:'100'}}],{ETH:'300'},d(2))
   assert.equal(rows[2].flow,dec('100'))
 }
})
test('27 | nearest valid end date and no portfolio comparison across a missing day',()=>{
 const h=[0,6,7].map(i=>({date:d(i),prices:i===7?{}:{ETH:i?'120':'100'}}))
 const eq=Array.from({length:8},(_,i)=>({date:d(i),twr:i===4?null:dec('1')}))
 const rows=peers(h,eq,'7D','USD')
 assert.equal(rows.find(x=>x.id==='ETH').change,dec('0.2'))
 assert.equal(rows.find(x=>x.id==='portfolio').change,null)
})
test('02 | manual ticker override is independent of native wallet quote',()=>{
 const f={...fresh(),wallets:[wallet],assets:[{...asset,override:true}],snaps:[snap(0,{...token,native:true})]}
 assert.equal(value(f,{SOL:'5'},start,undefined,Date.parse(start),{}).net,dec('31'))
 assert.equal(value(f,{SOL:'5'},start,undefined,Date.parse(start),{SOL:'8'}).net,dec('34'))
})
