import test from 'node:test'
import assert from 'node:assert/strict'
import {fresh,timeseries} from '../../js/core/finance.js'
import {value} from '../../js/core/books.js'
import {dec} from '../../js/core/decimal.js'
import {dailyBreakdown} from '../../js/services/analytics.js'
import {searchKey} from '../../js/ui/dom.js'

test('Persian search handles mixed digits, spacing and Arabic letter variants',()=>{
 assert.equal(searchKey(' كيف‌ پول ١٬۲۳۴ '),searchKey('کیف پول 1234'))
 assert.equal(searchKey('BTC ۰٫۲'),searchKey('btc 0.2'))
})

test('An FX override must not change the USD value of a USD quote tracked in toman',()=>{
 const start='2026-01-01',yesterday='2026-01-02',today='2026-01-03'
 const f=fresh()
 f.since=start
 f.assets=[{id:'BTC',name:'Bitcoin',start,kind:'crypto',ccy:'IRT',qty:'2',avg:'1000',price:'1000',priceDate:start}]
 f.manual.fx={value:'200',ts:yesterday+'T08:00:00Z'}
 const history=[start,yesterday,today].map(date=>({date,prices:{BTC:'10',fx:'100'}}))
 const p={BTC:'2000',fx:'200'}
 const points=timeseries(f,history,p,today)
 assert.deepEqual(points.map(r=>r.usd),[dec('20'),dec('20'),dec('20')])
 assert.deepEqual(points.map(r=>r.irt),[dec('2000'),dec('4000'),dec('4000')])
 const detail=dailyBreakdown({f,p,points,history,v:value(f,p,today)})
 assert.equal(detail.byClass.find(g=>g.kind==='crypto').pnlUsd,0n)
})
