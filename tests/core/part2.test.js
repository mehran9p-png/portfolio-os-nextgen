import test from 'node:test'
import assert from 'node:assert/strict'
import {dec,fmt,sum} from '../../js/core/decimal.js'
import {value} from '../../js/core/books.js'
import {fresh,check,timeseries} from '../../js/core/finance.js'
import {encrypt,decrypt} from '../../js/services/crypto.js'
import {age} from '../../js/ui/financial.js'
import {
  backupHealth,dailyBreakdown,performanceAttribution,
  parseRawCSV,guessCSVMapping,inspectCSVImport,riskSummary,freshnessSummary
} from '../../js/services/analytics.js'

test('1) backupHealth: missing, healthy within 7d, overdue after 7d, and non-destructive encrypted restore round-trip', async () => {
  const nowMs=Date.parse('2026-12-20T12:00:00Z')
  assert.equal(backupHealth(null,nowMs).status,'missing')
  assert.equal(backupHealth({encryptedAt:'2026-12-18T12:00:00Z'},nowMs).status,'ok')
  assert.equal(backupHealth({encryptedAt:'2026-12-18T12:00:00Z'},nowMs).daysSince,2)
  const old=backupHealth({encryptedAt:'2026-12-10T12:00:00Z'},nowMs)
  assert.equal(old.status,'due')
  assert.equal(old.daysSince,10)
  assert.equal(old.overdue,true)

  // Non-destructive dry-run verification of encrypted backup
  const f=fresh()
  f.accounts.push({id:'a1',name:'حساب نمونه',kind:'bank',ccy:'USD',initial:'1000',start:'2026-01-01'})
  const pass='VaultTest#2026!'
  const env=await encrypt(f,pass)
  const restored=await decrypt(env,pass)
  assert.doesNotThrow(()=>check(restored))
  assert.equal(restored.accounts.length,1)
  assert.equal(restored.accounts[0].initial,'1000')
})

test('2) dailyBreakdown: splits price effect vs external flow, per-class P&L, honest missing count, concentration & loan alerts', () => {
  const ctx={
    f:{params:{stop:'20'}},
    p:{BTC:'120',UNKNOWN:'10',fx:'100000'},
    oldQuotes:['fx'],
    history:[
      {date:'2026-12-19',usdIrt:'100000',prices:{BTC:'100',fx:'100000'}},
      {date:'2026-12-20',usdIrt:'100000',prices:{BTC:'120',fx:'100000'}}
    ],
    points:[
      {date:'2026-12-19',usd:dec('1000'),flow:dec('0'),twr:dec('1')},
      {date:'2026-12-20',usd:dec('1250'),flow:dec('100'),twr:dec('1.15')}
    ],
    v:{
      gross:dec('1250'),
      excluded:['NOPRICE'],
      assets:[
        {id:'BTC',linked:false,yesterday:'100'},
        {id:'UNKNOWN',linked:false,yesterday:'0'}
      ],
      items:[
        {id:'BTC',label:'BTC',kind:'crypto',ccy:'USD',usd:dec('900')},
        {id:'UNKNOWN',label:'UNKNOWN',kind:'other',ccy:'USD',usd:dec('150')},
        {id:'a1',label:'نقد دلار',kind:'cash',ccy:'USD',usd:dec('200')}
      ],
      loans:[
        {name:'وام آزمایشی',ccy:'USD',remaining:[{date:'2026-12-23',payment:dec('50')}]}
      ]
    }
  }
  const d=dailyBreakdown(ctx)
  assert.equal(fmt(d.totalChange),'250')
  assert.equal(fmt(d.netFlow),'100')
  assert.equal(fmt(d.priceEffect),'150')
  assert.equal(d.reconciled,true)
  assert.equal(sum(d.byClass.map(x=>x.pnlUsd)),d.priceEffect)
  const crypto=d.byClass.find(x=>x.kind==='crypto')
  assert.equal(fmt(crypto.pnlUsd),'150')
  assert.equal(crypto.missing,0)
  const other=d.byClass.find(x=>x.kind==='other')
  assert.equal(other.priced,0)
  assert.equal(other.missing,1)
  assert.equal(d.missingCount,1)
  assert.equal(d.overConcentrated[0].id,'BTC')
  assert.equal(d.staleQuotes[0],'fx')
  assert.equal(d.upcomingLoans.length,1)
})

test('2b) dailyBreakdown: quantity changes while price is flat -> priceEffect and summed class P&L are both exactly 0', () => {
  const f=fresh()
  f.since='2026-12-19'
  f.accounts.push({id:'acc1',name:'حساب دلاری',kind:'cash',ccy:'USD',initial:'500',start:'2026-12-19'})
  f.assets.push({id:'BTC',name:'بیت‌کوین',kind:'crypto',ccy:'USD',qty:'10',avg:'100',price:'100',priceDate:'2026-12-19',start:'2026-12-19',override:false})
  // Day 2: deposit $400 cash and buy 3 BTC at unchanged price $100
  f.entries.push(
    {id:'e1',date:'2026-12-20',type:'deposit',account:'acc1',qty:'400',price:'1',fee:'0',category:'واریز',note:'واریز نقد'},
    {id:'e2',date:'2026-12-20',type:'buy',account:'acc1',asset:'BTC',qty:'3',price:'100',fee:'0',category:'خرید',note:'افزایش حجم بدون تغییر قیمت'}
  )
  const history=[
    {date:'2026-12-19',usdIrt:'100000',prices:{BTC:'100',fx:'100000'}},
    {date:'2026-12-20',usdIrt:'100000',prices:{BTC:'100',fx:'100000'}}
  ]
  const live={BTC:'100',fx:'100000'}
  const points=timeseries(f,history,live,'2026-12-20',Date.parse('2026-12-20'),live)
  const v=value(f,live,'2026-12-20',undefined,Date.parse('2026-12-20'),live)
  const d=dailyBreakdown({f,p:live,walletPrices:live,history,points,v,oldQuotes:[]})
  assert.equal(fmt(d.totalChange),'400')
  assert.equal(fmt(d.netFlow),'400')
  assert.equal(d.priceEffect,0n)
  assert.equal(sum(d.byClass.map(g=>g.pnlUsd)),0n)
  assert.equal(d.reconciled,true)
  for(const g of d.byClass)assert.equal(g.pnlUsd,0n)
})

test('2c) dailyBreakdown: quantity and price both change (with deposit & fee) -> per-class P&L reconciles to priceEffect', () => {
  const f=fresh()
  f.since='2026-12-19'
  f.accounts.push({id:'acc1',name:'حساب دلاری',kind:'cash',ccy:'USD',initial:'600',start:'2026-12-19'})
  f.assets.push({id:'BTC',name:'بیت‌کوین',kind:'crypto',ccy:'USD',qty:'10',avg:'100',price:'100',priceDate:'2026-12-19',start:'2026-12-19',override:false})
  // Day 2: BTC rises 100 -> 120; user deposits $600 and buys 5 BTC at $120 with $10 fee
  // Opening 10 BTC gain = +$200; fee = -$10; net priceEffect = +$190
  f.entries.push(
    {id:'e1',date:'2026-12-20',type:'deposit',account:'acc1',qty:'600',price:'1',fee:'0',category:'واریز',note:'واریز'},
    {id:'e2',date:'2026-12-20',type:'buy',account:'acc1',asset:'BTC',qty:'5',price:'120',fee:'10',category:'خرید',note:'خرید با کارمزد'}
  )
  const history=[
    {date:'2026-12-19',usdIrt:'100000',prices:{BTC:'100',fx:'100000'}},
    {date:'2026-12-20',usdIrt:'100000',prices:{BTC:'120',fx:'100000'}}
  ]
  const live={BTC:'120',fx:'100000'}
  const points=timeseries(f,history,live,'2026-12-20',Date.parse('2026-12-20'),live)
  const v=value(f,live,'2026-12-20',undefined,Date.parse('2026-12-20'),live)
  const d=dailyBreakdown({f,p:live,walletPrices:live,history,points,v,oldQuotes:[]})
  assert.equal(fmt(d.netFlow),'600')
  assert.equal(fmt(d.priceEffect),'190')
  assert.equal(fmt(d.byClass.find(g=>g.kind==='crypto').pnlUsd),'200')
  assert.equal(fmt(d.residualUsd),'-10')
  assert.equal(sum(d.byClass.map(g=>g.pnlUsd)),d.priceEffect)
  assert.equal(d.reconciled,true)
})

test('3) performanceAttribution: contributions + explicit residual = TWR, TEDPIX-only benchmark, honest missing labels', () => {
  const ctx={
    p:{BTC:'120',GOLD18:'11000000',NEWCOIN:'50',fx:'100000'},
    history:[
      {date:'2026-12-13',usdIrt:'100000',prices:{BTC:'100',GOLD18:'10000000',fx:'100000'},tehran:{TEDPIX:'2000000'}},
      {date:'2026-12-20',usdIrt:'100000',prices:{BTC:'120',GOLD18:'11000000',fx:'100000'},tehran:{TEDPIX:'2100000'}}
    ],
    points:[
      {date:'2026-12-13',usd:dec('2000'),flow:dec('0'),twr:dec('1')},
      {date:'2026-12-20',usd:dec('2600'),flow:dec('100'),twr:dec('1.25')}
    ],
    v:{
      items:[
        {id:'BTC',label:'BTC',kind:'crypto',ccy:'USD',usd:dec('1200')},
        {id:'GOLD18',label:'GOLD18',kind:'gold',ccy:'IRT',usd:dec('1100')},
        {id:'NEWCOIN',label:'NEWCOIN',kind:'other',ccy:'USD',usd:dec('300')}
      ]
    }
  }
  const attr=performanceAttribution(ctx,7)
  // TWR = +25%; BTC start 1000 -> +200; GOLD18 start 1000 -> +100; totalStartUsd = 2000
  // crypto contrib = +10%, gold contrib = +5%, sum = +15%, explicit residual = +10% -> 15% + 10% = 25% = TWR
  assert.equal(fmt(attr.portfolioTwr),'25')
  assert.equal(fmt(attr.attribution.find(g=>g.kind==='crypto').contributionPct),'10')
  assert.equal(fmt(attr.attribution.find(g=>g.kind==='gold').contributionPct),'5')
  assert.equal(attr.attribution.find(g=>g.kind==='other').missing,1)
  assert.equal(attr.attribution.find(g=>g.kind==='other').contributionPct,null)
  assert.equal(fmt(attr.sumContributionsPct),'15')
  assert.equal(fmt(attr.residualPct),'10')
  assert.equal(attr.sumContributionsPct+attr.residualPct,attr.portfolioTwr)
  assert.equal(attr.reconciledTotalPct,attr.portfolioTwr)
  // Only TEDPIX benchmark (no BTC, GOLD18, EMAMI, or fx)
  assert.equal(attr.benchmarks.length,1)
  assert.equal(attr.benchmarks[0].id,'TEDPIX')
  assert.equal(fmt(attr.benchmarks[0].returnPct),'5')
})

test('4) CSV import: column mapping, preview, duplicate skip, row-by-row errors, zero deletion', () => {
  const sampleCSV=[
    'شناسه,تاریخ,نوع,حساب,مقدار,قیمت,کارمزد,توضیح',
    'e-existing,2026-12-10,income,acc1,100,1,0,تکراری',
    'e-new,2026-12-15,expense,acc1,50,1,2,خرید آزمایشی',
    'e-bad1,2026-12-30,expense,acc1,50,1,0,تاریخ آینده',
    'e-bad2,2026-12-15,transfer,acc1,50,2,0,انتقال با قیمت اشتباه'
  ].join('\n')
  const parsed=parseRawCSV(sampleCSV)
  const map=guessCSVMapping(parsed.headers)
  assert.equal(map.date,'1')
  assert.equal(map.type,'2')
  const rep=inspectCSVImport(parsed,map,{
    existingIds:new Set(['e-existing']),
    accountIds:new Set(['acc1','acc2']),
    assetIds:new Set(),
    loanIds:new Set(),
    todayStr:'2026-12-20'
  })
  assert.equal(rep.total,4)
  assert.equal(rep.valid.length,1)
  assert.equal(rep.valid[0].entry.id,'e-new')
  assert.equal(rep.duplicates.length,1)
  assert.equal(rep.errors.length,2)
  assert.equal(rep.errors[0].line,4)
  assert.equal(rep.errors[1].line,5)
})

test('5) riskSummary: HHI concentration, realized volatility, max drawdown with honest ranges', () => {
  const ctx={
    f:{params:{stop:'25'}},
    v:{
      gross:dec('1000'),
      items:[
        {id:'BTC',label:'BTC',usd:dec('700')},
        {id:'CASH',label:'نقد',usd:dec('300')}
      ]
    },
    points:[
      {date:'2026-12-10',usd:dec('1000'),flow:dec('0'),twr:dec('1.00')},
      {date:'2026-12-11',usd:dec('1100'),flow:dec('0'),twr:dec('1.10')},
      {date:'2026-12-12',usd:dec('990'),flow:dec('0'),twr:dec('0.99')},
      {date:'2026-12-13',usd:dec('1040'),flow:dec('0'),twr:dec('1.04')},
      {date:'2026-12-14',usd:dec('1020'),flow:dec('0'),twr:dec('1.02')},
      {date:'2026-12-15',usd:dec('1080'),flow:dec('0'),twr:dec('1.08')}
    ]
  }
  const rs=riskSummary(ctx)
  assert.equal(rs.concentration.hhi,5800)
  assert.equal(rs.concentration.tier,'تمرکز بالا')
  assert.equal(rs.concentration.breaches,2)
  assert.equal(rs.volatility.observations,5)
  assert.ok(rs.volatility.annualizedPct>0)
  assert.equal(Math.round(rs.drawdown.worstPct),10)
  assert.equal(rs.drawdown.from,'2026-12-11')
  assert.equal(rs.drawdown.trough,'2026-12-12')
})

test('6) freshnessSummary & age(): readable labels everywhere, never "fresh · date · 0 hours"', () => {
  assert.equal(freshnessSummary({f:{demo:true}}).tone,'muted')
  assert.equal(freshnessSummary({f:{demo:false,manual:{}},oldQuotes:['BTC']}).tone,'warn')
  assert.equal(freshnessSummary({f:{demo:false,manual:{}},oldQuotes:[],v:{excluded:['X']}}).tone,'warn')
  assert.equal(freshnessSummary({f:{demo:false,manual:{fx:{value:'100000'}}},oldQuotes:[],v:{excluded:[]},stale:false}).tone,'accent')
  assert.equal(freshnessSummary({f:{demo:false,manual:{}},oldQuotes:[],v:{excluded:[]},stale:false}).tone,'gain')

  const nowTs=new Date().toISOString()
  const justNow=age(nowTs)
  assert.equal(justNow,'هم‌اکنون')
  assert.ok(!justNow.includes('۰ ساعت'))
  assert.ok(!justNow.includes('تازه ·'))

  const minsAgo=age(new Date(Date.now()-15*60000).toISOString())
  assert.ok(minsAgo.includes('دقیقه پیش'))

  const hrsAgo=age(new Date(Date.now()-3*3600000).toISOString())
  assert.ok(hrsAgo.includes('ساعت پیش'))

  const staleAgo=age(new Date(Date.now()-48*3600000).toISOString())
  assert.ok(staleAgo.startsWith('کهنه ·'))
  assert.ok(staleAgo.includes('ساعت'))
  assert.equal(age(null),'ناموجود')
})
