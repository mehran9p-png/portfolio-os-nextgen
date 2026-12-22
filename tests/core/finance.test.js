import test from 'node:test'
import assert from 'node:assert/strict'
import {dec,fmt,mul,div,sum} from '../../js/core/decimal.js'
import {curve,drawdown,fold,positions,convert} from '../../js/core/ledger.js'
import {logs,risk,correlation,matrix,peers} from '../../js/core/returns.js'
import {allocate,stress,project,drift,ladder} from '../../js/core/plan.js'

const date=i=>new Date(Date.UTC(2024,0,i)).toISOString().slice(0,10)
const trade=(i,type,qty,unitPrice='100')=>({id:String(i),ts:date(i)+'T12:00:00Z',type,qty,unitPrice,
  assetId:'X',priceCcy:'USD',usdIrt:'10'})

test('localized decimal fully preserves 18 places and huge balances',()=>{
  assert.equal(fmt(dec('۹٬۰۰۷٬۱۹۹٬۲۵۴٬۷۴۰٬۹۹۳٫۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۰۱')),'9007199254740993.000000000000000001')
  assert.equal(fmt(mul('٠.٠٠٠٠٠٠٠٠٠٠٠٠٠٠٠٠٠١','9')),'0.000000000000000009')
  assert.equal(fmt(div('-1','3')),'-0.333333333333333333')
  for(const s of ['1e4','NaN','1.0000000000000000001',3]) assert.throws(()=>dec(s))
})

test('chronological average cost and partial sales',()=>{
  const sell=trade(3,'sell','1','180'), buy=trade(1,'buy','2')
  const book=fold([sell,buy,buy,{...trade(2,'buy','1','1600'),priceCcy:'IRT'}])
  assert.deepEqual(book.X,{qty:dec('2'),cost:dec('240'),average:dec('120'),realized:dec('60')})
  assert.equal(positions(book,{X:'130'}).rows[0].unrealized,dec('20'))
  assert.equal(positions(book,{}).total,null)
  assert.throws(()=>fold([sell]),/oversell/)
  assert.equal(fold([buy,trade(2,'transfer','1'),trade(3,'fee','0.5')]).X.qty,dec('1.5'))
})

test('daily series and drawdown ignore external cash movement',()=>{
  const history=['100','100','80','100'].map((X,i)=>({date:date(i+1),prices:{X},usdIrt:'10'}))
  const events=[trade(1,'deposit','1'),trade(2,'deposit','2'),trade(3,'withdraw','1','80')]
  const points=curve(events,history)
  assert.deepEqual(points.map(p=>fmt(p.twr)),['1','1','0.8','1'])
  assert.deepEqual(points.map(p=>fmt(p.net)),['100','300','220','220'])
  assert.equal(points[2].irt,dec('1600'))
  assert.deepEqual(drawdown(points),{worst:dec('0.2'),from:date(2),trough:date(3),recovery:date(4),duration:2})
  assert.equal(peers(history,points,'1D','IRT')[0].change,dec('0.25'))
  const gaps=curve(events,[history[0],{date:date(6),prices:{},usdIrt:null}],1)
  assert.equal(gaps[1].usd,dec('300'))
  assert.equal(gaps[1].irt,null)
  assert.equal(gaps[2].usd,null)
  assert.equal(convert('100','GOLD18',{GOLD18:'50'}),dec('2'))
  assert.equal(convert('100','BTC',{}),null)
})

test('risk uses aligned dates, rejects low sample size and constant returns',()=>{
  const s=Array.from({length:40},(_,i)=>({date:date(i+1),value:String(100+i%7)}))
  const r=logs(s)
  assert.equal(correlation(r,r.slice(12)),'insufficient_data')
  assert.equal(correlation(r,r.map(p=>({...p,value:1e-12}))),'insufficient_variance')
  assert.equal(matrix({a:s,b:s},30).a.b,1)
  assert.ok(risk(s).volatility>0 && risk(s).var95>0)
  assert.equal(logs([s[0],s[2]]).length,0)
})

test('every period has a rank in both currencies',()=>{
  const h=Array.from({length:367},(_,i)=>({date:date(i+1),prices:{X:String(i+1),Y:'1'},usdIrt:'2'}))
  const equity=curve([trade(1,'deposit','2','1')],h)
  for(const ccy of ['USD','IRT']) for(const period of ['1D','7D','30D','90D','YTD','1Y']) {
    const rows=peers(h,equity,period,ccy)
    assert.equal(rows.length,3)
    assert.ok(rows.every(r=>r.rank&&r.spark.length))
  }
})

test('cash apportions to gaps and respects lots, bounds and minimums',()=>{
  const rows=[{id:'a',value:'90',target:'40'},{id:'b',value:'10',target:'30'},{id:'c',value:'10',target:'30'}]
  assert.throws(()=>allocate(rows.slice(1),'10'))
  assert.deepEqual(allocate(rows,'10').rows.map(p=>fmt(p.buy)),['0','5','5'])
  rows[1].minTrade='12'
  rows[2].lotSize='3'
  const result=allocate(rows,'10')
  assert.equal(result.remaining,dec('1'))
  assert.equal(result.rows[2].buy,dec('9'))
  for(let i=0;i<80;i++) {
    const cash=String(i)
    const p=allocate(rows,cash)
    assert.equal(sum(p.rows.map(r=>r.buy))+p.remaining,dec(cash))
    assert.ok(p.rows.every(r=>r.buy>=0n&&r.buy<=r.gap))
  }
  assert.equal(drift('12','10','2'),'warn')
  assert.equal(drift('12','10','10',true),'breach')
  assert.equal(drift('10','10','0'),'ok')
})

test('two-currency scenario, DCA and lognormal range',()=>{
  const result=stress({X:'100'},{X:'-5'},'10','20')
  assert.equal(result.usd,dec('95'))
  assert.equal(result.irt,dec('1140'))
  const path=project('100','10','200','0','20',12)
  assert.equal(path.reached,10)
  const last=path.path.at(-1)
  assert.equal(last.value,dec('220'))
  assert.ok(last.p90>last.p50 && last.p50>last.p10)
  assert.equal(sum(ladder('100','40',3,'10').map(r=>r.amount)),dec('100'))
})
