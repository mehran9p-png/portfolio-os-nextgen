import test from 'node:test'
import assert from 'node:assert/strict'
import {checksum,valid,quantity,changes,combined,proposals,visible,classify} from '../../js/core/wallet.js'
import {dec} from '../../js/core/decimal.js'

test('EIP-55 vectors and hex quantization',()=>{
  for(const sample of ['0x52908400098527886E0F7030069857D2E4169EE7',
    '0xde709f2102306220921060314715629080e2fb77','0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359']) {
    assert.equal(checksum(sample.toLowerCase()),sample)
    assert.equal(valid(sample),true)
  }
  assert.equal(valid('0xfb6916095ca1df60bB79Ce92cE3Ea74c37c5d359'),false)
  assert.equal(quantity('0xf4240',6),'1')
  assert.equal(quantity('0x1',18),'0.000000000000000001')
  for(const input of ['0xa!','0x','-1','1','0x'+'0'.repeat(65)]) assert.throws(()=>quantity(input,6))
})

test('price and quantity effects reconcile to wallet change',()=>{
  const token={id:'1:X',symbol:'X',assetId:'X',qty:'2',price:'4'}
  const before={walletId:'a',ts:'2024-01-01',tokens:[token]}
  const after={walletId:'a',ts:'2024-01-02',tokens:[{...token,qty:'3',price:'7'}]}
  const [change]=changes(before,after)
  assert.equal(change.quantityEffect,dec('7'))
  assert.equal(change.priceEffect,dec('6'))
  assert.equal(changes(after,{tokens:[]})[0].quantityEffect,dec('-21'))
  const wallets=['mine','watch'].map((role,i)=>({role,id:i?'b':'a',enabled:true,address:String(i)}))
  const result=combined(wallets,[before,after,{...before,walletId:'b'}])
  assert.equal(result.mine.X,dec('21'))
  assert.equal(result.watch.X,dec('8'))
  assert.equal(visible(token,['1:x']),false)
  assert.equal(visible({...token,symbol:'claim now'}),false)
  assert.equal(visible({...token,qty:'0.00001'}),false)
})

test('activity and proposal identities',()=>{
  const a={txHash:'0xab',logIndex:'0',from:'owner',to:'other'}
  const b={...a,to:'owner',from:'other',logIndex:'1'}
  assert.equal(classify(a,'owner'),'out')
  assert.equal(classify(b,'owner'),'in')
  assert.equal(classify({legs:[a,b]},'owner'),'swap')
  assert.equal(classify(a,'another'),'unknown')
  assert.deepEqual(proposals([a],[a,b,b]),[b])
})
