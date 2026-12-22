import test from 'node:test'
import assert from 'node:assert/strict'
import {dec,fmt} from '../../js/core/decimal.js'
import {explainWealth,radarWarnings,decisionQueue,simulateDecision} from '../../js/services/intelligence.js'

function syntheticCtx(){
  return {
    f:{
      demo:false,
      params:{stop:'25',tolerance:'5',reserve:'20'},
      targets:{BTC:'40',STOCK1:'30',CASH1:'30'},
      accounts:[{id:'CASH1',name:'نقد دلار',kind:'cash',ccy:'USD'}],
      assets:[{id:'BTC'},{id:'STOCK1'}],
      entries:[],
      wallets:[]
    },
    backupMeta:null,
    p:{BTC:'120',STOCK1:'2000000',fx:'100000'},
    oldQuotes:['fx'],
    history:[
      {date:'2026-12-19',usdIrt:'100000',prices:{BTC:'100',fx:'100000'},tehran:{STOCK1:'2000000'}},
      {date:'2026-12-20',usdIrt:'100000',prices:{BTC:'120',fx:'100000'},tehran:{STOCK1:'2000000'}}
    ],
    points:[
      {date:'2026-12-19',usd:dec('900'),flow:dec('0'),twr:dec('1')},
      {date:'2026-12-20',usd:dec('1000'),flow:dec('0'),twr:dec('1.111111')}
    ],
    v:{
      gross:dec('1000'),
      net:dec('800'),
      excluded:[],
      accounts:[{id:'CASH1',name:'نقد دلار',cash:dec('100')}],
      assets:[
        {id:'BTC',linked:false,yesterday:'100'},
        {id:'STOCK1',linked:false,yesterday:'2000000'}
      ],
      items:[
        {id:'BTC',label:'بیت‌کوین',kind:'crypto',ccy:'USD',usd:dec('600')},
        {id:'STOCK1',label:'فولاد',kind:'stock',ccy:'IRT',usd:dec('300')},
        {id:'CASH1',label:'نقد دلار',kind:'cash',ccy:'USD',usd:dec('100')}
      ],
      loans:[
        {name:'وام آزمایشی',ccy:'IRT',usd:dec('200'),remaining:[{date:'2026-12-25',payment:dec('5000000')}]}
      ]
    }
  }
}

test('I1) explainWealth: exact currency exposure split, liquidity reserve gap, 30d loan coverage & caveats', () => {
  const ctx=syntheticCtx()
  const exp=explainWealth(ctx)
  // Currency split: $700 USD/crypto (70%), $300 IRT stock (30%)
  assert.equal(fmt(exp.currencyExposure.fxUsd),'700')
  assert.equal(fmt(exp.currencyExposure.irtUsd),'300')
  assert.equal(fmt(exp.currencyExposure.fxPct),'70')
  assert.equal(fmt(exp.currencyExposure.irtPct),'30')
  // Liquidity: $100 cash (10%) vs 20% target ($200) -> reserve gap $100
  assert.equal(fmt(exp.liquidity.cashUsd),'100')
  assert.equal(fmt(exp.liquidity.liquidityPct),'10')
  assert.equal(fmt(exp.liquidity.reserveGapUsd),'100')
  // Upcoming loan in 5 days: 5,000,000 IRT / 100,000 = $50 -> free liquidity = $100 - $50 = $50
  assert.equal(fmt(exp.liquidity.loans30dUsd),'50')
  assert.equal(fmt(exp.liquidity.freeLiquidityUsd),'50')
  assert.equal(exp.topGain.kind,'crypto')
  assert.ok(exp.caveats.some(t=>t.includes('کهنه')))
})

test('I2) radarWarnings: severity-ranked warnings covering concentration, liquidity, drift, stale quote & backup', () => {
  const ctx=syntheticCtx()
  const rad=radarWarnings(ctx)
  // BTC is 60% vs 25% stop (+35% > 15%) -> high severity warning
  assert.equal(rad.status,'نیازمند اقدام فوری')
  assert.ok(rad.highCount>=1)
  assert.ok(rad.warnings.flatMap(a=>a.signals).some(w=>w.category==='تمرکز'&&w.severity==='high'))
  assert.ok(rad.warnings.flatMap(a=>a.signals).some(w=>w.category==='نقدینگی'))
  assert.ok(rad.warnings.flatMap(a=>a.signals).some(w=>w.category==='تخصیص'))
  assert.ok(rad.warnings.flatMap(a=>a.signals).some(w=>w.category==='پشتیبان'))
  assert.ok(rad.warnings.flatMap(a=>a.signals).some(w=>w.category==='کیفیت داده'))
  // Strictly ordered: high before medium before low
  const order={high:0,medium:1,low:2}
  for(let i=1;i<rad.warnings.length;i++){
    assert.ok(order[rad.warnings[i-1].severity]<=order[rad.warnings[i].severity])
  }
})

test('I3) decisionQueue: exact trim amount, fresh-deposit reserve top-up, underweight deployment & backup action', () => {
  const ctx=syntheticCtx()
  const decs=decisionQueue(ctx)
  // Reserve top-up: internal gap $100 at 20% target -> fresh deposit = 100 / (1 - 0.20) = $125
  const topup=decs.find(d=>d.id==='topup-reserve')
  assert.ok(topup)
  assert.equal(fmt(topup.internalShiftUsd),'100')
  assert.equal(fmt(topup.amountUsd),'125')
  // Trim BTC from 60% to 25% stop -> 35% of $1000 = $350
  const trim=decs.find(d=>d.id==='trim-concentration')
  assert.ok(trim)
  assert.equal(fmt(trim.amountUsd),'350')
  // Underweight target: CASH1 is $100 vs 30% ($300) -> internal gap $200 -> fresh deposit = 200 / (1 - 0.30) = 285.714...
  const deploy=decs.find(d=>d.id==='deploy-underweight')
  assert.ok(deploy)
  assert.equal(fmt(deploy.internalShiftUsd),'200')
  assert.equal(Math.round(Number(fmt(deploy.amountUsd))),286)
  // Missing encrypted backup -> backup-now card
  assert.ok(decs.some(d=>d.id==='backup-now'))
})

test('I4) simulateDecision: in-memory What-If trade, price shock & FX shock without mutating source context', () => {
  const ctx=syntheticCtx()
  const beforeSnapshot=JSON.stringify(ctx.v.items.map(i=>[i.id,fmt(i.usd)]))
  // Sell $200 of BTC (BTC: 600->400, cash: 100->300), then -25% BTC shock (400->300), and +25% FX shock (IRT stock 300->240, IRT loan 200->160)
  const sim=simulateDecision(ctx,{
    assetId:'BTC',
    cashDeltaUsd:'0',
    tradeDeltaUsd:'-200',
    priceShockPct:'-25',
    fxShockPct:'25'
  })
  // Source context untouched
  assert.equal(JSON.stringify(ctx.v.items.map(i=>[i.id,fmt(i.usd)])),beforeSnapshot)
  // Before: gross 1000, net 800, HHI = 60^2 + 30^2 + 10^2 = 4600
  assert.equal(fmt(sim.before.gross),'1000')
  assert.equal(fmt(sim.before.net),'800')
  assert.equal(sim.before.hhi,4600)
  // After: BTC 300 + STOCK1 240 + CASH1 300 = gross 840; loan 160 -> net 680; HHI reduced significantly
  assert.equal(fmt(sim.after.gross),'840')
  assert.equal(fmt(sim.after.net),'680')
  assert.equal(fmt(sim.delta.netUsd),'-120')
  assert.ok(sim.after.hhi<sim.before.hhi)
  assert.ok(sim.disclaimer.includes('شبیه‌سازی'))
  // Reject invalid extreme shock
  assert.throws(()=>simulateDecision(ctx,{assetId:'BTC',priceShockPct:'-100'}))
})
