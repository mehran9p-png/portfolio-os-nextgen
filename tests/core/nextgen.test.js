import test from 'node:test'
import assert from 'node:assert/strict'
import {dec,fmt,mul,div,sum} from '../../js/core/decimal.js'
import {dateAt,value,schedule} from '../../js/core/books.js'
import {fresh,check,timeseries} from '../../js/core/finance.js'
import {encrypt,decrypt} from '../../js/services/crypto.js'
import {read,write,readState,writeState} from '../../js/services/db.js'
import {monthlyBreakdown,periodFeesUsd} from '../../js/services/analytics.js'
import {explainWealth,allocationDrift,decisionQueue,evaluateSmartAlerts,topAttentionItems,simulateDecision} from '../../js/services/intelligence.js'
import {recalcLoanFutureOnly,runScenarioStress,compareScenarios} from '../../js/services/scenarios.js'
import {monthsToDeadline,contributionHistory,evaluateGoal,evaluateAllGoals} from '../../js/services/goals.js'
import {dataQualityAudit} from '../../js/services/quality.js'
import {
  WORKSPACE_KEY,freshWorkspace,normalizeWorkspace,loadWorkspace,saveWorkspace,
  createDecision,computeDecisionComparison,reviewDecision,
  dismissAlert,snoozeAlert,isAlertSuppressed,restoreAllAlerts,
  serializeWorkspace,parseWorkspace
} from '../../js/services/workspace.js'

// Small IndexedDB double for separate-key compatibility proof
function memoryDB(){
  const map=new Map()
  return {
    _map:map,
    transaction(){
      let pending=0,scheduled=false
      const tx={
        oncomplete:null,onabort:null,
        objectStore:()=>({
          get(key){
            pending++
            const req={result:structuredClone(map.get(key)),onsuccess:null}
            queueMicrotask(()=>{
              req.onsuccess?.()
              pending--
              if(pending===0&&!scheduled){scheduled=true;queueMicrotask(()=>tx.oncomplete?.())}
            })
            return req
          },
          put(val,key){
            pending++
            map.set(key,structuredClone(val))
            queueMicrotask(()=>{pending--;if(pending===0&&!scheduled){scheduled=true;queueMicrotask(()=>tx.oncomplete?.())}})
          },
          add(val,key){
            pending++
            map.set(key,structuredClone(val))
            queueMicrotask(()=>{pending--;if(pending===0&&!scheduled){scheduled=true;queueMicrotask(()=>tx.oncomplete?.())}})
          }
        })
      }
      return tx
    }
  }
}

test('C1) Mandatory counterexample: fresh-deposit decision math is 600 (not 510) and 1,133 (not 850)',()=>{
  // Case A: Gross 3400, Cash 0, Reserve target 15% -> internal gap = 510, fresh deposit = 510 / 0.85 = 600
  const ctxA={
    f:{demo:false,params:{stop:'100',tolerance:'5',reserve:'15'},targets:{},accounts:[],assets:[],entries:[],wallets:[],loans:[],goals:[],recurring:[]},
    p:{fx:'100000'},
    history:[],points:[{date:'2026-12-20',usd:dec('3400'),flow:0n,twr:dec('1')}],
    v:{gross:dec('3400'),net:dec('3400'),excluded:[],accounts:[],assets:[],loans:[],items:[
      {id:'BTC',label:'BTC',kind:'crypto',ccy:'USD',usd:dec('3400')}
    ]}
  }
  const expA=explainWealth(ctxA)
  assert.equal(fmt(expA.liquidity.reserveGapUsd),'510')
  assert.equal(fmt(expA.liquidity.reserveFreshDepositUsd),'600')
  // Mathematical proof: (0 + 600) / (3400 + 600) === 15%
  assert.equal(fmt(div(dec('600'),dec('3400')+dec('600'))*100n),'15')
  const dA=decisionQueue(ctxA).find(d=>d.id==='topup-reserve')
  assert.ok(dA)
  assert.equal(fmt(dA.amountUsd),'600')
  assert.equal(fmt(dA.internalShiftUsd),'510')

  // Case B: Gross 3400, underweight asset 0, target 25% -> internal gap = 850, fresh deposit = 850 / 0.75 = 1,133.33...
  const ctxB={
    f:{demo:false,params:{stop:'100',tolerance:'5',reserve:'0'},targets:{BTC:'75',GOLD18:'25'},accounts:[],assets:[],entries:[],wallets:[],loans:[],goals:[],recurring:[]},
    p:{fx:'100000'},
    history:[],points:[{date:'2026-12-20',usd:dec('3400'),flow:0n,twr:dec('1')}],
    v:{gross:dec('3400'),net:dec('3400'),excluded:[],accounts:[],assets:[],loans:[],items:[
      {id:'BTC',label:'BTC',kind:'crypto',ccy:'USD',usd:dec('3400')},
      {id:'GOLD18',label:'GOLD18',kind:'gold',ccy:'IRT',usd:0n}
    ]}
  }
  const dB=decisionQueue(ctxB).find(d=>d.id==='deploy-underweight')
  assert.ok(dB)
  assert.equal(fmt(dB.internalShiftUsd),'850')
  assert.equal(Math.round(Number(fmt(dB.amountUsd))),1133)
  // Mathematical proof: D / (3400 + D) === 25%
  const D=dB.amountUsd
  const achievedPct=Number(fmt(div(D,dec('3400')+D)*100n))
  assert.ok(Math.abs(achievedPct-25)<0.0001)
})

test('C2) Mandatory counterexample: missing dollar rate NEVER silently drops Rial installments',()=>{
  const ctx={
    f:{demo:false,params:{stop:'25',tolerance:'5',reserve:'15'},targets:{},accounts:[{id:'c1',name:'Cash',kind:'cash',ccy:'USD'}],assets:[],entries:[],wallets:[],loans:[],goals:[],recurring:[]},
    p:{}, // FX is MISSING!
    history:[],points:[{date:'2026-12-20',usd:dec('1000'),flow:0n,twr:dec('1')}],
    v:{
      gross:dec('1000'),net:null,excluded:['وام ریالی'],
      accounts:[{id:'c1',name:'Cash',ccy:'USD',cash:dec('1000')}],
      assets:[],
      items:[{id:'c1',label:'Cash',kind:'cash',ccy:'USD',usd:dec('1000')}],
      loans:[{id:'l1',name:'وام ریالی',ccy:'IRT',usd:null,remaining:[{date:'2026-12-25',payment:dec('50000000')}]}]
    }
  }
  const exp=explainWealth(ctx)
  assert.equal(exp.liquidity.loans30dMissingFx,true)
  assert.equal(exp.liquidity.loans30dUsd,null)
  assert.equal(exp.liquidity.freeLiquidityUsd,null)
  assert.equal(fmt(exp.liquidity.loans30dIrt),'50000000')
  assert.equal(exp.debt.missingFx,true)
  assert.equal(exp.debt.totalDebtUsd,null)
  assert.equal(exp.runway.status,'missing_fx')
  assert.equal(exp.runway.runwayMonths,null)
  assert.ok(exp.caveats.some(t=>t.includes('نرخ دلار')))
  // Decision queue & alert must surface the missing FX blocker
  assert.ok(decisionQueue(ctx).some(d=>d.id==='fix-fx-for-loans'))
  assert.ok(evaluateSmartAlerts(ctx).active.some(a=>a.dedupeKey==='missing-fx-loans'))
})

test('C3) Mandatory counterexample: negative cash reconciles home value() and simulator identically',()=>{
  const f=fresh()
  f.since='2026-12-19'
  f.accounts=[{id:'a1',name:'نقد منفی',kind:'cash',ccy:'USD',initial:'-200',start:'2026-12-19'}]
  f.assets=[{id:'BTC',name:'BTC',kind:'crypto',ccy:'USD',qty:'1',avg:'1000',price:'1000',yesterday:'1000',fee:'0',expected:'0',sector:'',start:'2026-12-19',priceDate:'2026-12-19',override:true}]
  f.loans=[{id:'l1',name:'Loan',amount:'100',ccy:'USD',rate:'0',count:10,paid:0,asset:'',units:'0',first:'2027-01-19',start:'2026-12-19'}]
  const v=value(f,{BTC:'1000',fx:'100000'},'2026-12-20')
  assert.equal(fmt(v.gross),'800')
  assert.equal(fmt(v.net),'700')
  const ctx={f,v,p:{BTC:'1000',fx:'100000'},history:[],points:[]}

  const sc=runScenarioStress(ctx,{shocks:{crypto:'0',stock:'0',gold:'0',fx:'0',loanRate:'0'},action:{cashDeltaUsd:'-100'}})
  // Before matches home EXACTLY
  assert.equal(fmt(sc.before.gross),'800')
  assert.equal(fmt(sc.before.net),'700')
  assert.equal(fmt(sc.before.cash),'-200')
  // Negative cash is NOT silently clamped to 0
  assert.equal(fmt(sc.after.cash),'-300')
  assert.equal(fmt(sc.after.gross),'700')
  assert.equal(fmt(sc.after.net),'600')
  assert.ok(sc.warnings.some(w=>w.code==='NEGATIVE_CASH'))
  assert.ok(sc.warnings.some(w=>w.code==='WITHDRAW_EXCEEDS_CASH'))

  // simulateDecision delegates to the exact same engine
  const sd=simulateDecision(ctx,{cashDeltaUsd:'0',tradeDeltaUsd:'0',priceShockPct:'0',fxShockPct:'0'})
  assert.equal(fmt(sd.before.gross),'800')
  assert.equal(fmt(sd.before.net),'700')
  assert.equal(fmt(sd.before.cash),'-200')
})

test('C4) Mandatory counterexample: cut larger than holdings emits explicit warning',()=>{
  const ctx={
    f:{params:{stop:'20',annual:'12',vol:'15',monthly:'0',inflation:'20'},goals:[]},
    p:{fx:'100000'},
    points:[],
    v:{
      gross:dec('400'),net:dec('400'),loans:[],
      items:[
        {id:'BTC',label:'بیت‌کوین',kind:'crypto',ccy:'USD',usd:dec('300')},
        {id:'CASH',label:'نقد',kind:'cash',ccy:'USD',usd:dec('100')}
      ]
    }
  }
  const sc=runScenarioStress(ctx,{shocks:{},action:{assetId:'BTC',cutUsd:'500'}})
  const warn=sc.warnings.find(w=>w.code==='CUT_EXCEEDS_HOLDINGS')
  assert.ok(warn,'must warn when cut > holding')
  assert.equal(fmt(warn.requestedUsd),'500')
  assert.equal(fmt(warn.holdingUsd),'300')
  assert.equal(fmt(warn.excessUsd),'200')
  assert.equal(fmt(warn.appliedUsd),'300')
  // Only $300 actually sold to cash
  assert.equal(fmt(sc.after.cash),'400')
  assert.equal(fmt(sc.after.gross),'400')
})

test('C5) Mandatory counterexample: combined shocks state currency basis and order and NEVER double-hit dollar assets',()=>{
  const ctx={
    f:{params:{stop:'40',annual:'12',vol:'15',monthly:'0',inflation:'20'},goals:[]},
    p:{fx:'100000'},
    points:[],
    v:{
      gross:dec('3000'),net:dec('3000'),loans:[],
      items:[
        {id:'BTC',label:'BTC',kind:'crypto',ccy:'USD',usd:dec('1000')},
        {id:'USD_CASH',label:'USD Cash',kind:'cash',ccy:'USD',usd:dec('500')},
        {id:'FOOLAD',label:'فولاد',kind:'stock',ccy:'IRT',usd:dec('1000')},   // 100M IRT
        {id:'GOLD18',label:'طلا',kind:'gold',ccy:'IRT',usd:dec('500')}        // 50M IRT
      ]
    }
  }
  const sc=runScenarioStress(ctx,{shocks:{crypto:'-20',stock:'-10',gold:'15',fx:'40',loanRate:'0'}})
  const find=id=>sc.itemImpacts.find(x=>x.id===id)
  // Dollar assets are NEVER divided by 1.40!
  assert.equal(fmt(find('BTC').afterUsd),'800')
  assert.equal(fmt(find('USD_CASH').afterUsd),'500')
  // IRT assets multiply by native shock then divide by 1.40
  assert.ok(Math.abs(Number(fmt(find('FOOLAD').afterUsd))-900/1.4)<1e-9)
  assert.ok(Math.abs(Number(fmt(find('GOLD18').afterUsd))-575/1.4)<1e-9)
  // In new Toman at FX=140,000: BTC = 112M, Cash = 70M, Foolad = 90M, Gold = 57.5M
  assert.equal(fmt(sc.fx.after),'140000')
  assert.ok(Math.abs(Number(fmt(sc.afterNetIrt))-329500000)<1)
  // Methodology explicitly states currency basis and multiplication order
  assert.ok(sc.methodology.currencyBasis.crypto.includes('USD'))
  assert.ok(sc.methodology.currencyBasis.fx.includes('FX_new'))
  assert.equal(sc.methodology.multiplicationOrder.length,4)
  // Reject invalid shock < -100%
  assert.throws(()=>runScenarioStress(ctx,{shocks:{crypto:'-101'}}),/shock/)
})

test('C6) Mandatory counterexample: loan-rate shock affects ONLY future installments (past untouched)',()=>{
  const loanDef={id:'l1',name:'وام آزمایشی',amount:'120000000',ccy:'IRT',rate:'18',count:24,paid:6,first:'2026-06-01',start:'2026-05-01'}
  const all=schedule(loanDef)
  const loan={...loanDef,done:6,balance:all[5].balance,remaining:all.slice(6)}

  const res=recalcLoanFutureOnly(loan,'6') // 18% -> 24%
  assert.equal(res.pastUnchanged,true)
  assert.equal(res.doneCount,6)
  assert.equal(res.remainingCount,18)
  assert.equal(res.remainingPrincipal,all[5].balance)
  assert.equal(fmt(res.oldRate),'18')
  assert.equal(fmt(res.newRate),'24')
  assert.ok(res.newMonthlyPayment>res.oldMonthlyPayment)
  assert.ok(res.deltaFutureInterest>0n)
  // Final installment zeroes out remaining balance exactly
  assert.equal(res.newSchedule.at(-1).balance,0n)
  assert.equal(res.newSchedule.length,18)

  // Fully paid loan: 0 change
  const paidLoan={...loanDef,done:24,balance:0n,remaining:[]}
  const resPaid=recalcLoanFutureOnly(paidLoan,'10')
  assert.equal(resPaid.deltaMonthlyPayment,0n)
  assert.equal(resPaid.deltaFutureInterest,0n)
  assert.equal(resPaid.pastUnchanged,true)
})

test('M1) Monthly decomposition reconciles price, flows, and fees strictly',()=>{
  const f=fresh()
  f.since='2026-11-18'
  f.accounts=[{id:'a1',name:'USD',kind:'cash',ccy:'USD',initial:'1000',start:'2026-11-18'}]
  f.assets=[{id:'BTC',name:'BTC',kind:'crypto',ccy:'USD',qty:'1',avg:'500',price:'500',yesterday:'500',fee:'0',expected:'0',sector:'',start:'2026-11-18',priceDate:'2026-11-18',override:false}]
  f.entries=[
    {id:'e1',date:'2026-12-01',type:'deposit',account:'a1',qty:'200',price:'1',fee:'0',category:'واریز',note:''},
    {id:'e2',date:'2026-12-10',type:'fee',account:'a1',qty:'15',price:'1',fee:'0',category:'کارمزد',note:''}
  ]
  const history=[]
  for(let d=0;d<=32;d++){
    const dt=dateAt('2026-11-18',d)
    history.push({date:dt,usdIrt:'100000',prices:{BTC:d<20?'500':'600',fx:'100000'}})
  }
  const live={BTC:'600',fx:'100000'}
  const pts=timeseries(f,history,live,'2026-12-20',Date.parse('2026-12-20'),live)
  const v=value(f,live,'2026-12-20',undefined,Date.parse('2026-12-20'),live)
  const mb=monthlyBreakdown({f,v,p:live,history,points:pts,oldQuotes:[]})
  assert.equal(mb.reconciled,true)
  assert.equal(fmt(mb.netFlow),'200')
  assert.equal(fmt(mb.feesUsd),'15')
  assert.equal(fmt(mb.grossPriceEffectUsd),'100')
  assert.equal(fmt(mb.totalChange),'285')
  assert.equal(mb.netFlow+mb.grossPriceEffectUsd-mb.feesUsd,mb.totalChange)
  const fees=periodFeesUsd({f,v,p:live},'2026-11-20','2026-12-20')
  assert.equal(fmt(fees.feesUsd),'15')
})

test('G1) Goals engine: exact deadline horizon, honest insufficient data (<3m), empirical band (>=3m) and sliders',()=>{
  const goal={id:'g1',name:'خانه',amount:'10000',date:'2027-12-20'}
  assert.equal(monthsToDeadline('2026-12-20','2027-12-20'),12)

  // Only 1 month of history -> HONEST "دادهٔ کافی نیست"
  const shortPts=[
    {date:'2026-12-01',usd:dec('4000'),flow:0n,twr:dec('1')},
    {date:'2026-12-20',usd:dec('4100'),flow:dec('100'),twr:dec('1')}
  ]
  const baseCtx={
    f:{params:{annual:'12',vol:'15',monthly:'200',inflation:'20',duration:'120'},goals:[goal],entries:[],accounts:[]},
    v:{net:dec('4000'),loans:[]},
    p:{fx:'100000'},
    points:shortPts
  }
  const evShort=evaluateGoal(baseCtx,goal)
  assert.equal(evShort.horizonMonths,12) // NOT params.duration (120)!
  assert.equal(evShort.probability.status,'insufficient_data')
  assert.equal(evShort.probability.label,'دادهٔ کافی نیست')
  assert.equal(evShort.probability.lowPct,null)

  // 4 complete months of contributions -> valid monotonic probability band [low <= mid <= high]
  const longPts=[{date:'2026-08-31',usd:dec('3000'),flow:0n,twr:dec('1')}]
  const monthFlows={9:300,10:400,11:500,12:600}
  for(const [m,val] of Object.entries(monthFlows)){
    const mm=String(m).padStart(2,'0')
    longPts.push({date:`2026-${mm}-20`,usd:dec('4000'),flow:dec(String(val)),twr:dec('1')})
  }
  const hist=contributionHistory({points:longPts})
  assert.equal(hist.hasEnoughData,true)
  assert.equal(hist.observedMonths,4)

  const longCtx={...baseCtx,points:longPts}
  const evLong=evaluateGoal(longCtx,goal)
  assert.equal(evLong.probability.status,'ok')
  assert.ok(evLong.probability.lowPct<=evLong.probability.midPct)
  assert.ok(evLong.probability.midPct<=evLong.probability.highPct)

  // What-if sliders: extra monthly saving lowers gap, extending deadline lowers required monthly saving
  const evBoost=evaluateGoal(longCtx,goal,null,{extraMonthlyUsd:'500',extraMonths:12})
  assert.equal(evBoost.horizonMonths,24)
  assert.ok(evBoost.requiredMonthlyUsd<evLong.requiredMonthlyUsd)
  assert.ok(evBoost.probability.midPct>=evLong.probability.midPct)
})

test('A1) Smart alerts (all 5 rules incl. goal slippage), deduplication, calm suppression & zero amounts in text',()=>{
  const ctx={
    f:{
      demo:false,
      params:{stop:'25',tolerance:'5',reserve:'20',annual:'0',vol:'10',monthly:'10',inflation:'0'},
      targets:{BTC:'30',CASH:'70'},
      accounts:[{id:'CASH',name:'نقد',kind:'cash',ccy:'USD'}],
      assets:[{id:'BTC',name:'BTC'}],
      entries:[],wallets:[],loans:[],recurring:[],
      rules:[{id:'r1',asset:'BTC',side:'up',amount:'100'}],
      goals:[{id:'g1',name:'بازنشستگی',amount:'50000',date:'2027-06-01'}]
    },
    backupMeta:null,
    p:{BTC:'120',fx:'100000'},
    oldQuotes:['fx'],
    history:[{date:'2026-12-19',usdIrt:'100000',prices:{BTC:'110',fx:'100000'}},{date:'2026-12-20',usdIrt:'100000',prices:{BTC:'120',fx:'100000'}}],
    points:[{date:'2026-12-19',usd:dec('1000'),flow:0n,twr:dec('1')},{date:'2026-12-20',usd:dec('1000'),flow:0n,twr:dec('1')}],
    v:{
      gross:dec('1000'),net:dec('1000'),excluded:[],
      accounts:[{id:'CASH',name:'نقد',ccy:'USD',cash:dec('100')}],
      assets:[{id:'BTC',linked:false,yesterday:'110'}],
      items:[{id:'BTC',label:'بیت‌کوین',kind:'crypto',ccy:'USD',usd:dec('900')},{id:'CASH',label:'نقد',kind:'cash',ccy:'USD',usd:dec('100')}],
      loans:[]
    }
  }
  const smart=evaluateSmartAlerts(ctx)
  const rulesSeen=new Set(smart.active.flatMap(a=>a.rules))
  assert.ok(rulesSeen.has('price'),'rule 1 price')
  assert.ok(rulesSeen.has('allocation_risk'),'rule 2 allocation/risk')
  assert.ok(rulesSeen.has('liquidity_debt'),'rule 3 liquidity/debt')
  assert.ok(rulesSeen.has('goal_slippage'),'rule 4 goal slippage')
  assert.ok(rulesSeen.has('data_backup'),'rule 5 data/backup')

  const btc=smart.active.filter(a=>a.dedupeKey==='asset:BTC')
  assert.equal(btc.length,1)
  assert.deepEqual(btc[0].signals.map(s=>s.id).sort(),['drift:BTC','hhi','price:BTC:up','stop:BTC'])
  assert.equal(smart.alerts.flatMap(a=>a.signals).filter(s=>s.id.includes('BTC')||s.id==='hhi').length,4)
  // No duplicate dedupeKeys
  const keys=smart.alerts.map(a=>a.dedupeKey)
  assert.equal(keys.length,new Set(keys).size)

  // ZERO monetary amounts in notification text (no dollar amounts or currency names with digits)
  for(const a of smart.active){
    const text=a.title+' '+a.detail
    assert.ok(!/\$|دلار|تومان|تتر|900|1000|50000/.test(text),'amount leaked in alert text: '+text)
  }

  // Top attention items strictly <= 3
  const top3=topAttentionItems(ctx,null,3)
  assert.equal(top3.length,3)
  assert.equal(new Set(top3.map(x=>x.id)).size,3)

  // Calm dismiss / snooze / restore
  const ws=freshWorkspace()
  dismissAlert(ws,'price:BTC:up','2026-12-20T00:00:00Z')
  assert.equal(isAlertSuppressed(ws,'price:BTC:up'),true)
  snoozeAlert(ws,'data-stale',7,Date.parse('2026-12-20T00:00:00Z'))
  assert.equal(isAlertSuppressed(ws,'data-stale',Date.parse('2026-12-21T00:00:00Z')),true)
  assert.equal(isAlertSuppressed(ws,'data-stale',Date.parse('2026-12-30T00:00:00Z')),false)
  restoreAllAlerts(ws)
  assert.equal(isAlertSuppressed(ws,'price:BTC:up'),false)
})

test('D1) Decision journal & Quality center: snapshot/review delta math and all 5 audit dimensions',()=>{
  const baseCtx={
    f:{
      demo:false,
      accounts:[{id:'a1',name:'بانک',kind:'bank',ccy:'IRT',initial:'100000000',start:'2026-12-01'}],
      assets:[{id:'BTC',name:'BTC',kind:'crypto',ccy:'USD',qty:'1',avg:'100',price:'100',start:'2026-12-01',priceDate:'2026-12-01'}],
      entries:[
        {id:'e1',date:'2026-12-10',type:'expense',account:'a1',qty:'1000',price:'1',fee:'0',category:'',note:'بی‌دسته'},
        {id:'e2',date:'2026-12-10',type:'expense',account:'a1',qty:'1000',price:'1',fee:'0',category:'',note:'تکراری'}
      ],
      wallets:[],loans:[]
    },
    backupMeta:null,
    overlap:[{id:'BTC'}],
    oldQuotes:['fx'],
    p:{fx:'100000',BTC:'100'},
    v:{gross:dec('1000'),net:dec('1000'),excluded:['XYZ'],missing:[{label:'XYZ',qty:dec('1'),ccy:'USD'}],items:[{id:'BTC',label:'BTC',kind:'crypto',ccy:'USD',usd:dec('1000')}]}
  }
  const d=createDecision(baseCtx,{title:'خرید پله‌ای',category:'rebalance',reason:'وزن کم',expectedOutcome:'کاهش ریسک'},'2026-12-01T00:00:00Z')
  const laterCtx={...baseCtx,p:{fx:'110000',BTC:'120'},v:{...baseCtx.v,net:dec('1200')}}
  const comp=computeDecisionComparison(laterCtx,d,'2026-12-21T00:00:00Z')
  assert.equal(fmt(comp.deltaNetUsd),'200')
  assert.equal(fmt(comp.deltaNetPct),'20')
  assert.equal(fmt(comp.deltaFxPct),'10')
  assert.equal(comp.elapsedDays,20)
  const reviewed=reviewDecision(laterCtx,d,{verdict:'aligned',actualOutcome:'مطابق انتظار',lesson:'صبر'},'2026-12-21T00:00:00Z')
  assert.equal(reviewed.status,'reviewed')
  assert.equal(reviewed.review.deltaNetUsd,'200')

  const dq=dataQualityAudit(baseCtx)
  assert.equal(dq.status,'critical')
  assert.ok(dq.counts.stalePrices>=1)
  assert.ok(dq.counts.missingRates>=1)
  assert.ok(dq.counts.duplicates>=2) // overlap + duplicate ledger pair
  assert.equal(dq.counts.uncategorizedFlows,2)
  assert.equal(dq.counts.backup,1)
  assert.ok(dq.issues.every(i=>i.fix&&i.fix.label))

  // Scenario comparison side-by-side
  const scList=[
    {id:'s1',name:'ملایم',shocks:{crypto:'-10',stock:'0',gold:'0',fx:'0',loanRate:'0'},action:{}},
    {id:'s2',name:'شدید',shocks:{crypto:'-50',stock:'0',gold:'0',fx:'0',loanRate:'0'},action:{}}
  ]
  const compared=compareScenarios(baseCtx,scList)
  assert.equal(compared.length,2)
  assert.ok(compared[1].result.after.net<compared[0].result.after.net)
})

test('B1) Old 3.3.0 encrypted backup compatibility and isolated nextgen-ext IndexedDB storage',async()=>{
  const db=memoryDB()
  const pass='Synthetic-audit-pass-99'
  const oldProfile=fresh()
  oldProfile.since='2026-12-01'
  oldProfile.accounts=[{id:'a1',name:'بانک',kind:'bank',ccy:'USD',initial:'1000',start:'2026-12-01'}]
  check(oldProfile)
  const oldEnvelope=await encrypt(oldProfile,pass)

  // Save core v3 state via db.js writeState
  const base=await readState(db)
  await writeState(db,base,{data:oldProfile,history:[]})
  const revBefore=await read(db,'v3-revision')

  // Save nextgen workspace under separate key — must NEVER touch v3 or v3-revision!
  const ws=freshWorkspace()
  ws.scenarios.push({id:'s1',name:'تست',createdAt:'2026-12-20T00:00:00Z',shocks:{crypto:'-20',stock:'0',gold:'0',fx:'10',loanRate:'2'},action:{assetId:'',cutUsd:'0',cashDeltaUsd:'0'},note:''})
  await saveWorkspace(db,ws)
  assert.equal(await read(db,'v3-revision'),revBefore)
  assert.deepEqual((await readState(db)).raw.data,oldProfile)
  assert.equal((await loadWorkspace(db)).scenarios.length,1)

  // Restore old encrypted 3.3.0 backup (zero workspace fields) and verify all new services run cleanly
  const restored=await decrypt(oldEnvelope,pass)
  check(restored)
  assert.deepEqual(restored,oldProfile)
  const serialized=await serializeWorkspace(ws,pass)
  assert.equal((await parseWorkspace(serialized,pass)).scenarios.length,1)
  assert.equal(normalizeWorkspace(undefined).version,1)
  assert.equal(WORKSPACE_KEY,'nextgen-ext')
  assert.ok(!WORKSPACE_KEY.startsWith('v3'))
})

test('G2) Full payment at 31 days, 360 monthly deposits and projections past 600 and 1200 months',()=>{
  const c={f:fresh(),v:{net:0n},points:['2025-10-01','2025-11-01','2025-12-01','2026-01-01'].map(date=>({date,flow:dec('100')}))}
  Object.assign(c.f.params,{annual:'0',vol:'0',monthly:'100',inflation:'0'})
  const short=evaluateGoal(c,{id:'g',date:'2026-02-01',amount:'200'})
  assert.equal(short.horizonMonths,1)
  assert.equal(short.requiredMonthlyUsd,dec('200'))
  assert.equal(short.probability.midPct,0)
  assert.equal(monthsToDeadline('2024-01-31','2024-03-02'),1)
  assert.equal(monthsToDeadline('2026-01-01','2026-02-02'),2)
  assert.equal(monthsToDeadline('2026-01-01','2026-01-01'),0)
  for(const years of [30,51,101]){
    const months=12*years,amount=String(100*months)
    const goal={id:'g',date:(2026+years)+'-01-01',amount}
    const ev=evaluateGoal(c,goal)
    assert.equal(ev.horizonMonths,months)
    assert.equal(ev.requiredMonthlyUsd,dec('100'))
    assert.equal(ev.projection.rows.length,months+1)
    assert.equal(ev.projection.mid,dec(amount))
    assert.equal(ev.projection.capped,false)
    assert.equal(ev.probability.midPct,100)
    assert.equal(ev.slippage,'on_track')
  }
})

test('R1) Sell tax reduces actual buying power and reconciles all rounded costs, no mutation',async()=>{
  const {rebalancePlan}=await import('../../js/services/intelligence.js')
  const items=[{id:'A',usd:dec('900')},{id:'B',usd:dec('100')},{id:'C',usd:0n}]
  const targets={A:'20',B:'30',C:'50'}
  const original=structuredClone(items)
  const without=rebalancePlan(items,targets,'1','0','137.45')
  const plan=rebalancePlan(items,targets,'1','7.5','137.45')
  assert.ok(plan.net<without.net&&plan.taxes>0n&&plan.fees>0n)
  assert.ok(plan.rows.find(r=>r.id==='C').trade<without.rows.find(r=>r.id==='C').trade)
  let cash=dec('137.45')
  for(const r of plan.rows){
    assert.equal(r.after,r.usd+r.trade)
    assert.equal(r.tax,r.trade<0n?mul(-r.trade,'0.075'):0n)
    assert.equal(r.charge,mul(r.trade<0n?-r.trade:r.trade,'0.01'))
    cash-=r.trade+r.charge+r.tax
    assert.equal(cash,r.free)
    assert.ok(cash>=0n)
  }
  assert.equal(cash,plan.free)
  assert.equal(sum(plan.rows.map(r=>r.after))+cash+plan.fees+plan.taxes,dec('1137.45'))
  const freshPlan=rebalancePlan(items,targets,'1','7.5','137.45',true)
  assert.ok(freshPlan.rows.every(r=>r.trade>=0n))
  assert.equal(freshPlan.taxes,0n)
  assert.equal(freshPlan.net+freshPlan.fees,dec('1137.45'))
  assert.deepEqual(items,original)
})

test('Q1) Resolve an unpriced Persian gold label to GOLD18 and use its manual quote',()=>{
  const f=fresh(),date='2026-02-22'
  f.assets=[{id:'GOLD18',name:'طلای ۱۸',ccy:'IRT',kind:'gold',qty:'2',start:date,avg:'0',fee:'0'}]
  const p={fx:'100000'},v=value(f,p,date)
  const issue=dataQualityAudit({f,p,v}).issues.find(i=>i.dimension==='missingRates')
  assert.equal(issue.fix.type,'manual_quote')
  assert.equal(issue.fix.target,'GOLD18')
  f.manual[issue.fix.target]={value:'5000000',ts:date}
  const fixed=value(f,{...p,GOLD18:f.manual.GOLD18.value},date)
  assert.equal(fixed.items[0].usd,dec('100'))
  assert.equal(fixed.missing.length,0)
  f.assets.push({...f.assets[0],id:'other'})
  assert.equal(dataQualityAudit({f,p,v}).issues[0].fix.type,'route')
})

test('B2) Two authenticated exports restore a clean installation and legacy core keeps analytics',async()=>{
  const pass='Example-Synthetic-859',f=fresh(),ws=freshWorkspace()
  f.accounts.push({id:'c',kind:'cash',ccy:'USD',name:'Synthetic',initial:'591732.91',start:'2026-01-01'})
  ws.decisions.push({id:'a',title:'Synthetic choice',createdAt:'2026-01-01T00:00:00Z',snapshot:{netUsd:'591732.91',ts:'2026-01-01T00:00:00Z'}})
  ws.scenarios.push({id:'b',name:'Synthetic scenario',createdAt:'2026-01-01T00:00:00Z'})
  ws.goalPlans.g={monthly:'1234.56'}
  ws.rebalanceAssumptions.taxPct='7.5'
  const legacy=await encrypt(fresh(),pass)
  const core=await encrypt(check(f),pass),analytics=await serializeWorkspace(ws,pass)
  for(const payload of [core,JSON.parse(analytics)]){
    assert.equal(payload.iter,600000)
    assert.equal(payload.kdf,'PBKDF2-SHA256')
    assert.doesNotMatch(JSON.stringify(payload),/591732\.91|Synthetic|1234\.56/)
    await assert.rejects(decrypt(payload,pass+'x'))
    await assert.rejects(decrypt({...payload,ct:(payload.ct[0]==='A'?'B':'A')+payload.ct.slice(1)},pass))
  }
  await assert.rejects(serializeWorkspace(ws,''))
  await assert.rejects(parseWorkspace('{"kind":"portfolio-os-nextgen-ext"}',pass))
  await assert.rejects(parseWorkspace(analytics.slice(1),pass))
  await assert.rejects(parseWorkspace(analytics,pass+'x'))
  const db=memoryDB()
  const loadCore=async box=>writeState(db,await readState(db),{data:check(await decrypt(box,pass)),history:[]})
  await loadCore(core)
  await saveWorkspace(db,await parseWorkspace(analytics,pass))
  assert.deepEqual((await readState(db)).raw.data,f)
  assert.deepEqual(await loadWorkspace(db),normalizeWorkspace(ws))
  await loadCore(legacy)
  assert.deepEqual((await readState(db)).raw.data,fresh())
  assert.deepEqual(await loadWorkspace(db),normalizeWorkspace(ws))
})

test('G3) Crossing a Persian month boundary cannot reduce the number of deposits',()=>{
  const count=end=>monthsToDeadline('2026-04-01',end)
  assert.deepEqual(['2026-07-01','2026-07-02','2026-07-03','2026-07-04'].map(count),[3,3,3,4])
  let previous=0
  for(let day=0;day<=730;day++){
    const current=count(dateAt('2026-04-01',day))
    assert.ok(current>=previous&&current<=previous+1)
    previous=current
  }
})
