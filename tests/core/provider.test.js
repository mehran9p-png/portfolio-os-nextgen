import test from 'node:test'
import assert from 'node:assert/strict'
import {discover,rpc} from '../../js/services/wallet.js'
import {register,inspect} from '../../js/services/protocols/index.js'

const owner='0x'+'0'.repeat(40)
const wallet={address:owner,enabled:true,chains:['1'],id:'x'}
const url='https://mock.invalid'
const config={chains:{1:{native:'ETH'}},rpc:{chains:{1:[url]}},prices:{ETH:'3000'},
  indexer:{chains:{1:{origin:url,trustExchangeRates:true}}},overrides:{allow:[],deny:[]}}
const response=data=>({ok:true,status:200,json:async()=>data})
test('checksum before I/O, rate limiting, wrong chain and malformed RPC fallbacks',async()=>{
  let count=0
  const send=async(url,o)=>{
    count++
    if(url.endsWith('/busy'))return {status:429}
    const id=JSON.parse(o.body).method==='eth_chainId'
    return response({id:1,result:url.endsWith('/wrong')?'0x2':id?'0x1':url.endsWith('/bad')?'0xzz':'0x1'})
  }
  await assert.rejects(rpc([url],'1','0xbad',send))
  assert.equal(count,0)
  assert.equal(await rpc(['/busy','/wrong','/bad','/ok'].map(x=>url+x),'1',owner,send),'0.000000000000000001')
  assert.equal(count,6)
})
test('paginated discovery, unpriced, spam, partial failure and activity',async()=>{
  const send=async(url,options)=>{
    if(options.method)return response({id:1,result:'0x1'})
    if(url.includes('transactions'))throw Error()
    if(url.includes('token-transfers'))return response({items:[{transaction_hash:'xyz',log_index:0,timestamp:'2024-01-01T10:00:00Z',
      from:{hash:owner},token:{type:'ERC-20',symbol:'S'},total:{value:'1000000',decimals:'6'}}]})
    const second=url.includes('?')
    return response({items:[{token:{type:'ERC-20',symbol:second?'claim.bad':'X',decimals:'6',
      address_hash:second?owner:owner.slice(0,-1)+'1',exchange_rate:second?null:'1.01'},value:'2234567'}],
      next_page_params:second?null:{page:2}})
  }
  const snap=await discover(wallet,config,null,send)
  assert.equal(snap.tokens[1].qty,'2.234567')
  assert.equal(snap.tokens[2].price,null)
  assert.ok(snap.tokens[2].hidden)
  assert.deepEqual(snap.missing,['1:transactions'])
  assert.equal(snap.activity[0].type,'out')
})
test('protocol extension can be registered and removed',async()=>{
  const remove=register({id:'synthetic',positions:async({chain})=>[{id:chain+':X',qty:'1',price:null}]})
  assert.equal((await inspect({chain:'1'}))[0].id,'1:X')
  remove()
  assert.deepEqual(await inspect({}),[])
})
