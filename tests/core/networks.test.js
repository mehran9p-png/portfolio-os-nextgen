import test from 'node:test'
import assert from 'node:assert/strict'
import {scan} from '../../js/services/networks.js'

const ok=data=>({ok:true,status:200,json:async()=>data})
test('SPL balance, raw transaction and independent token price',async()=>{
 const mint='A'.repeat(33)
 const w={id:'mock',chain:'SOL',address:'B'.repeat(34)}
 const send=async(url,params)=>{
  if(url.includes('dexscreener'))return ok([{chainId:'solana',baseToken:{address:mint},priceUsd:'2.25',liquidity:{usd:200000}}])
  const q=JSON.parse(params.body)
  if(q.method==='getBalance')return ok({result:{value:1000000000}})
  if(q.method==='getTokenAccountsByOwner')return ok({result:{value:q.params[1].programId.startsWith('Tokenk')?
    [{pubkey:'tok',account:{data:{parsed:{info:{mint,tokenAmount:{amount:'1000000',decimals:6}}}}}}]:[]}})
  return ok({result:[{signature:'dummy',blockTime:1234}]})
 }
 const s=await scan(w,{SOL:'100'},send)
 assert.equal(s.tokens[0].qty,'1')
 assert.equal(s.tokens[1].price,'2.25')
 assert.equal(s.activity.length,1)
})
test('TRX, TRC20 and TON quantities preserve unverified units',async()=>{
 const tron=await scan({id:'m',address:'T'+'a'.repeat(33),chain:'TRX'},{TRX:'1'},async url=>{
   if(url.includes('transactions/trc20'))return ok({data:[{transaction_id:'x',block_timestamp:10000,
     token_info:{address:'y',symbol:'test',decimals:6},value:'1000001'}]})
   if(url.includes('transactions'))return ok({data:[]})
   return ok({data:[{balance:2100000,trc20:[{y:'1000001'}]}]})
 })
 assert.equal(tron.tokens[1].qty,'1.000001')
 const ton=await scan({id:'t',address:'EQ'+'A'.repeat(46),chain:'TON'},{TON:'3'},async url=>{
   if(url.includes('Balance'))return ok({ok:true,result:'2000000000'})
   return ok({transactions:[],nft_items:[],jetton_wallets:[{jetton:'test',balance:'100000'}]})
 })
 assert.equal(ton.tokens[1].price,null)
 assert.equal(ton.tokens[0].qty,'2')
})
