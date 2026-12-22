import test from 'node:test'
import assert from 'node:assert/strict'
import {fresh,check,timeseries} from '../../js/core/finance.js'
import {value,foldBook} from '../../js/core/books.js'
import {dec} from '../../js/core/decimal.js'
const start='2026-02-01',before='2026-01-31'
test('future accounts neither affect totals nor accept premature transfers',()=>{
 const f=fresh()
 f.since=before
 f.accounts=[{id:'one',start:before,initial:'40',ccy:'USD'},{id:'two',start,initial:'90',ccy:'USD'}]
 assert.equal(value(f,{},before).net,dec('40'))
 assert.equal(value(f,{},before,foldBook(f)).net,dec('40'))
 assert.equal(value(f,{},start).net,dec('130'))
 const chart=timeseries(f,[],{},start)
 assert.deepEqual(chart.map(p=>p.usd),[dec('40'),dec('130')])
 assert.equal(chart[1].twr,dec('1'))
 f.entries=[{id:'t',type:'transfer',account:'one',to:'two',date:before,qty:'1',price:'1',fee:'0'}]
 assert.throws(()=>check(f),/transfer/)
})
test('unpriced ticker collision and repeated token ID cannot suppress manual units',()=>{
 const f=fresh()
 f.assets=[{id:'SOL',name:'exchange',start,qty:'2',avg:'1',ccy:'USD'}]
 f.wallets=[{id:'w',role:'mine',enabled:true,chain:'1',address:'synthetic'}]
 const token={id:'1:mock',symbol:'SOL',qty:'3',price:null}
 f.snaps=[{walletId:'w',ts:start,tokens:[token,token]}]
 assert.equal(value(f,{SOL:'5'},start).gross,dec('10'))
 token.price='7'
 assert.equal(value(f,{SOL:'5'},start).gross,dec('31'))
 f.wallets[0].role='watch'
 assert.equal(value(f,{SOL:'5'},start).gross,dec('10'))
 assert.equal(value(f,{SOL:'5'},before).gross,0n)
})
