import test from 'node:test'
import assert from 'node:assert/strict'
import {walletFlow,canonicalAddress} from '../../js/core/custody.js'
import {extendEvm} from '../../js/services/routescan.js'
import {dec} from '../../js/core/decimal.js'
import {fresh,timeseries} from '../../js/core/finance.js'

test('quantity change does not become profit when unreviewed',()=>{
 const make=(qty,day)=>new Map([['w:ETH',{wallet:'w',symbol:'ETH',qty:dec(qty),price:'2000',stamp:day}]])
 const a=make('1','2025-01-01'),b=make('2','2025-01-02')
 const last=new Map([['w','2025-01-01']])
 assert.equal(walletFlow(a,b,[],last,'2025-01-02'),null)
 const e={account:'w',category:'ETH',date:'2025-01-02',qty:'1',direction:'in',type:'deposit',chainOnly:true}
 assert.equal(walletFlow(a,b,[e],last,e.date),dec('2000'))
 assert.equal(walletFlow(a,b,[{...e,type:'transfer'}],last,e.date),0n)
 assert.equal(walletFlow(a,a,[],last,e.date),0n)
})
test('contributions and withdrawals reconcile through actual snapshots',()=>{
 const f=fresh();f.since='2025-01-01'
 f.wallets=[{id:'a',chain:'1',enabled:true,role:'mine',address:'owner'}]
 f.snaps=['2','3','2'].map((qty,i)=>({walletId:'a',ts:'2025-01-0'+(i+1)+'T12:00:00Z',
  tokens:[{symbol:'ETH',id:'1:ETH',qty,price:'100'}]}))
 f.entries=['deposit','withdraw'].map((type,i)=>({id:String(i),qty:'1',account:'a',price:'100',fee:'0',type,
   chainOnly:true,category:'ETH',ref:'x'+i,date:'2025-01-0'+(i+2)}))
 const series=timeseries(f,[],{},'2025-01-03')
 assert.deepEqual(series.map(x=>x.twr),[dec('1'),dec('1'),dec('1')])
 assert.equal(series.at(-1).net,dec('200'))
 assert.equal(canonicalAddress('1','0xaBc'),'0xabc')
})
test('Routescan honors pagination and token decimals and deduplicates transfer events',async()=>{
 const address='0x'+'1'.repeat(40)
 const t={chainId:'43114',tokenSymbol:'T',tokenAddress:address,tokenDecimals:6,tokenQuantity:'1200000',tokenPrice:'2'}
 const s={tokens:[],activity:[],missing:['43114:indexer']}
 let count=0
 await extendEvm(s,{chain:'43114',address},async url=>{
   count++
   if(url.includes('holdings'))return {items:[t],link:url.includes('next=')?{}:{nextToken:'test'}}
   return {items:[0,0].map(logIndex=>({...t,txHash:'fake',to:address,logIndex,amount:'1000',timestamp:'2025-01-01'}))}
 })
 assert.equal(count,3)
 assert.equal(s.tokens.length,1)
 assert.equal(s.tokens[0].qty,'1.2')
 assert.equal(s.activity.length,1)
 assert.equal(s.activity[0].qty,'0.001')
})
