import test from 'node:test'
import assert from 'node:assert/strict'
import {solanaLegs,tonLegs,jettonLeg} from '../../js/core/legs.js'
import {priceCollections,sharePrice,vaultQuote} from '../../js/services/valuation.js'

test('SOL fee excluded from a native change and token legs net by mint',()=>{
 const token=(amount)=>({owner:'me',mint:'fake',uiTokenAmount:{amount,decimals:6}})
 const tx={blockTime:1234,transaction:{message:{accountKeys:[{pubkey:'me'}]}},
  meta:{fee:5000,preBalances:[2000000000],postBalances:[999995000],
    preTokenBalances:[token('0')],postTokenBalances:[token('1200000'),token('300000')]}}
 const [a,b]=solanaLegs(tx,'me','s')
 assert.equal(a.type,'swap')
 assert.equal(a.direction,'out')
 assert.equal(a.qty,'1')
 assert.equal(a.fee,'0.000005')
 assert.equal(b.qty,'1.5')
 assert.equal(b.direction,'in')
 tx.meta.err='failed'
 assert.equal(solanaLegs(tx,'me','s')[0].qty,null)
})
test('native TON messages keep a single fee and failed messages do not post',()=>{
 const tx={hash:'h',now:1550,total_fees:'12000',out_msgs:[{value:'1000000000',destination:'other'},{value:'10',destination:'second'}]}
 const [a,b]=tonLegs(tx)
 assert.equal(a.qty,'1')
 assert.equal(a.type,'out')
 assert.equal(b.fee,'0')
 assert.equal(tonLegs({...tx,description:{aborted:true}})[0].qty,null)
 const jetton={transaction_hash:'h',transaction_now:1550,transaction_lt:'1',destination:'0:aaa',amount:'12000000'}
 assert.equal(jettonLeg(jetton,'0:aaa',6).qty,'12')
 assert.equal(jettonLeg(jetton,'0:aaa',null),null)
})
test('floor applies to the matching collection only',async()=>{
 const contract='0x'+'b'.repeat(40)
 const items=[0,1].map(n=>({id:'1:'+contract+':'+n,kind:'nft',price:null}))
 await priceCollections('1',items,async()=>({asset_platform_id:'ethereum',contract_address:'0x'+'c'.repeat(40),floor_price:{usd:7}}))
 assert.equal(items[0].price,null)
 await priceCollections('1',items,async()=>({asset_platform_id:'ethereum',contract_address:contract,floor_price:{usd:7}}))
 assert.deepEqual(items.map(i=>i.price),['7','7'])
})
test('vault reads chain, block and view calls and never counts underlying as another asset',async()=>{
 const asset='0x'+'a'.repeat(40),vault='0x'+'b'.repeat(40)
 const send=async(url,{body})=>{
  const {method,params}=JSON.parse(body)
  assert.ok(['eth_chainId','eth_blockNumber','eth_call'].includes(method))
  let result=method==='eth_chainId'?'0x1':'0x55'
  if(method==='eth_call'){
    assert.equal(params[1],'0x55')
    const {to,data}=params[0]
    const v=data==='0x38d52e0f'?BigInt(asset):data==='0x313ce567'?to===vault?18n:6n:2500000n
    result='0x'+v.toString(16).padStart(64,'0')
  }
  return {ok:true,json:async()=>({result,id:1})}
 }
 const item={id:'1:'+vault,qty:'2'}
 const q=await vaultQuote('1',item,['https://mock.invalid'],send)
 assert.equal(q.underlying,asset)
 assert.equal(q.qty,'2.5')
 assert.equal(sharePrice(q,'4'),'5')
 await assert.rejects(vaultQuote('2',item,['https://mock.invalid'],send))
})
