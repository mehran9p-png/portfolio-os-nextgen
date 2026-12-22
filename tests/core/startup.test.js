import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {sample} from '../../js/services/sample.js'
import {check,timeseries} from '../../js/core/finance.js'
import {dec} from '../../js/core/decimal.js'

test('first load initializes the complete demo and reconciles every visible day',async t=>{
  const today=new Date().toISOString().slice(0,10)
  const data=JSON.parse(await readFile(new URL('../../demo.json',import.meta.url),'utf8'))
  t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(url,'./demo.json')
    return {ok:true,json:async()=>data}
  })
  const {f,market}=await sample(today)
  check(f)
  assert.ok(f.demo)
  const prices=Object.fromEntries(Object.entries(market.quotes).map(([k,v])=>[k,v.value]))
  const points=timeseries(f,market.history.map(r=>({...r,usdIrt:r.prices.fx})),prices,today)
  assert.equal(points.length,366)
  assert.ok(points.every(r=>r.usd!=null&&r.twr!=null&&r.flow!=null))
  assert.ok(points.at(-1).usd>dec('1000')&&points.at(-1).usd<dec('100000'))
})
