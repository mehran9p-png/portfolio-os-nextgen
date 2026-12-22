import {encrypt,decrypt} from './crypto.js'
import {dec,fmt,div} from '../core/decimal.js'
import {dateAt,month} from '../core/books.js'
import {read,write} from './db.js'

// Separate IndexedDB key so core v3 / v3-revision and older backups stay 100% lossless and compatible.
export const WORKSPACE_KEY='nextgen-ext'

const isSafeKey=k=>typeof k==='string'&&k.trim().length>0&&!['__proto__','constructor','prototype'].includes(k.toLowerCase())
const isObj=v=>v&&typeof v==='object'&&!Array.isArray(v)
const isIsoStamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))
const isDateStr=v=>typeof v==='string'&&/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))
const safeDec=(v,fallback='0')=>{try{return fmt(dec(String(v??fallback)))}catch{return fallback}}

export function freshWorkspace(){
  return {
    version:1,
    scenarios:[],
    goalPlans:{},
    alerts:{dismissed:{},snoozed:{}},
    decisions:[],
    rebalanceAssumptions:{taxPct:'0',note:''}
  }
}

export function normalizeWorkspace(raw){
  const base=freshWorkspace()
  if(!isObj(raw))return base

  // Saved stress scenarios
  if(Array.isArray(raw.scenarios)){
    base.scenarios=raw.scenarios.filter(s=>isObj(s)&&isSafeKey(s.id)&&typeof s.name==='string'&&s.name.trim()).slice(0,50).map(s=>({
      id:s.id,
      name:s.name.trim().slice(0,80),
      createdAt:isIsoStamp(s.createdAt)?s.createdAt:new Date().toISOString(),
      shocks:{
        crypto:safeDec(s.shocks?.crypto,'0'),
        stock:safeDec(s.shocks?.stock,'0'),
        gold:safeDec(s.shocks?.gold,'0'),
        fx:safeDec(s.shocks?.fx,'0'),
        loanRate:safeDec(s.shocks?.loanRate,'0')
      },
      action:{
        assetId:isObj(s.action)&&typeof s.action.assetId==='string'?s.action.assetId:'',
        cutUsd:safeDec(s.action?.cutUsd,'0'),
        cashDeltaUsd:safeDec(s.action?.cashDeltaUsd,'0')
      },
      note:typeof s.note==='string'?s.note.slice(0,240):''
    }))
  }

  // Per-goal planning assumptions
  if(isObj(raw.goalPlans)){
    for(const [gid,plan] of Object.entries(raw.goalPlans)){
      if(!isSafeKey(gid)||!isObj(plan))continue
      base.goalPlans[gid]={
        annual:safeDec(plan.annual,'12'),
        vol:safeDec(plan.vol,'15'),
        monthly:safeDec(plan.monthly,'0'),
        inflation:safeDec(plan.inflation,'20')
      }
    }
  }

  // Alert suppression state (dedupeKey -> ISO timestamp)
  if(isObj(raw.alerts)){
    if(isObj(raw.alerts.dismissed)){
      for(const [k,ts] of Object.entries(raw.alerts.dismissed)){
        if(isSafeKey(k)&&isIsoStamp(ts))base.alerts.dismissed[k]=ts
      }
    }
    if(isObj(raw.alerts.snoozed)){
      for(const [k,ts] of Object.entries(raw.alerts.snoozed)){
        if(isSafeKey(k)&&isIsoStamp(ts))base.alerts.snoozed[k]=ts
      }
    }
  }

  // Decision journal entries
  if(Array.isArray(raw.decisions)){
    base.decisions=raw.decisions.filter(d=>isObj(d)&&isSafeKey(d.id)&&typeof d.title==='string'&&d.title.trim()).slice(0,200).map(d=>{
      const snap=isObj(d.snapshot)?{
        ts:isIsoStamp(d.snapshot.ts)?d.snapshot.ts:new Date().toISOString(),
        date:isDateStr(d.snapshot.date)?d.snapshot.date:(isIsoStamp(d.snapshot.ts)?d.snapshot.ts.slice(0,10):new Date().toISOString().slice(0,10)),
        netUsd:d.snapshot.netUsd!=null?safeDec(d.snapshot.netUsd,null):null,
        grossUsd:d.snapshot.grossUsd!=null?safeDec(d.snapshot.grossUsd,null):null,
        fxRate:d.snapshot.fxRate!=null?safeDec(d.snapshot.fxRate,null):null,
        topWeights:Array.isArray(d.snapshot.topWeights)?d.snapshot.topWeights.filter(w=>isObj(w)&&typeof w.label==='string').slice(0,5).map(w=>({
          id:typeof w.id==='string'?w.id:'',
          label:w.label,
          pct:safeDec(w.pct,'0')
        })):[]
      }:null
      const rev=isObj(d.review)&&isIsoStamp(d.review.reviewedAt)?{
        reviewedAt:d.review.reviewedAt,
        actualOutcome:typeof d.review.actualOutcome==='string'?d.review.actualOutcome.slice(0,400):'',
        deltaNetUsd:d.review.deltaNetUsd!=null?safeDec(d.review.deltaNetUsd,null):null,
        deltaNetPct:d.review.deltaNetPct!=null?safeDec(d.review.deltaNetPct,null):null,
        deltaFxPct:d.review.deltaFxPct!=null?safeDec(d.review.deltaFxPct,null):null,
        elapsedDays:Number.isFinite(Number(d.review.elapsedDays))?Math.max(0,Math.floor(Number(d.review.elapsedDays))):0,
        verdict:['aligned','mixed','diverged'].includes(d.review.verdict)?d.review.verdict:'mixed',
        lesson:typeof d.review.lesson==='string'?d.review.lesson.slice(0,400):''
      }:null
      return {
        id:d.id,
        createdAt:isIsoStamp(d.createdAt)?d.createdAt:new Date().toISOString(),
        title:d.title.trim().slice(0,120),
        category:['rebalance','risk','liquidity','goal','other'].includes(d.category)?d.category:'other',
        reason:typeof d.reason==='string'?d.reason.slice(0,400):'',
        expectedOutcome:typeof d.expectedOutcome==='string'?d.expectedOutcome.slice(0,400):'',
        reviewDate:isDateStr(d.reviewDate)?d.reviewDate:dateAt(new Date().toISOString().slice(0,10),30),
        assumptionsNote:typeof d.assumptionsNote==='string'?d.assumptionsNote.slice(0,300):'',
        snapshot:snap,
        status:rev?'reviewed':'open',
        review:rev
      }
    })
  }

  // Rebalance assumptions
  if(isObj(raw.rebalanceAssumptions)){
    let taxPct='0'
    try{
      const t=dec(String(raw.rebalanceAssumptions.taxPct??'0'))
      taxPct=t>=0n&&t<=dec('50')?fmt(t):'0'
    }catch{}
    base.rebalanceAssumptions={
      taxPct,
      note:typeof raw.rebalanceAssumptions.note==='string'?raw.rebalanceAssumptions.note.slice(0,240):''
    }
  }

  return base
}

// Purely in-memory synthetic workspace for demo mode (never persisted to IndexedDB)
export function demoWorkspace(todayStr){
  const ws=freshWorkspace()
  ws.scenarios=[
    {
      id:'demo-sc-1',
      name:'ریزش همزمان ارز و بورس',
      createdAt:dateAt(todayStr,-5)+'T10:00:00Z',
      shocks:{crypto:'-30',stock:'-20',gold:'15',fx:'40',loanRate:'4'},
      action:{assetId:'',cutUsd:'0',cashDeltaUsd:'0'},
      note:'سناریوی نمونه برای مقایسهٔ تورم ارزی همراه با افت بازارهای ریسکی'
    },
    {
      id:'demo-sc-2',
      name:'تثبیت ریسک و افزایش ذخیرهٔ نقد',
      createdAt:dateAt(todayStr,-2)+'T12:00:00Z',
      shocks:{crypto:'-20',stock:'-10',gold:'10',fx:'15',loanRate:'2'},
      action:{assetId:'BTC',cutUsd:'2000',cashDeltaUsd:'0'},
      note:'کاهش نسبی ریسک رمزارز پیش از شوک فرضی'
    }
  ]
  ws.decisions=[
    {
      id:'demo-dec-1',
      createdAt:dateAt(todayStr,-28)+'T09:30:00Z',
      title:'بازبینی وزن رمزارز و تقویت ذخیرهٔ نقدی',
      category:'rebalance',
      reason:'وزن بالای رمزارز نسبت به هدف و نیاز به حاشیهٔ امن اقساط',
      expectedOutcome:'کاهش نوسان سبد و نزدیک‌شدن ذخیرهٔ نقد به هدف',
      reviewDate:dateAt(todayStr,2),
      assumptionsNote:'مفروض کارمزد ۰٫۳٪ و بدون مالیات مضاعف؛ بدون اجرای خودکار',
      snapshot:{
        ts:dateAt(todayStr,-28)+'T09:30:00Z',
        date:dateAt(todayStr,-28),
        netUsd:'28500',
        grossUsd:'29800',
        fxRate:'92000',
        topWeights:[{id:'BTC',label:'بیت‌کوین',pct:'35'},{id:'SOL',label:'سولانا',pct:'12'}]
      },
      status:'open',
      review:null
    },
    {
      id:'demo-dec-2',
      createdAt:dateAt(todayStr,-60)+'T11:00:00Z',
      title:'حفظ پوشش طلا در برابر نوسان نرخ دلار',
      category:'risk',
      reason:'جبران ریسک کاهش ارزش دارایی‌های ریالی',
      expectedOutcome:'تثبیت ارزش دلاری پرتفوی در نوسان‌های ارزی',
      reviewDate:month(dateAt(todayStr,-60),1),
      assumptionsNote:'برآورد نگهداری بلندمدت بدون فروش فوری',
      snapshot:{
        ts:dateAt(todayStr,-60)+'T11:00:00Z',
        date:dateAt(todayStr,-60),
        netUsd:'26000',
        grossUsd:'27500',
        fxRate:'88000',
        topWeights:[{id:'GOLD18',label:'طلای ۱۸ عیار',pct:'18'}]
      },
      status:'reviewed',
      review:{
        reviewedAt:dateAt(todayStr,-25)+'T14:00:00Z',
        actualOutcome:'پوشش طلا بخش قابل توجهی از نوسان ریالی را خنثی کرد.',
        deltaNetUsd:'1200',
        deltaNetPct:'4.615384615384615385',
        deltaFxPct:'5.1',
        elapsedDays:35,
        verdict:'aligned',
        lesson:'ثبت دلیل و افق زمانی باعث پرهیز از تصمیم هیجانی شد.'
      }
    }
  ]
  ws.rebalanceAssumptions={
    taxPct:'0',
    note:'مفروضات نمونه: کارمزد کارگزاری/صرافی در فیلد کارمزد؛ مالیات بر عایدی سرمایه صفر فرض شده است.'
  }
  return ws
}

export async function loadWorkspace(db){
  if(!db)return freshWorkspace()
  try{
    const raw=await read(db,WORKSPACE_KEY)
    return normalizeWorkspace(raw)
  }catch{
    return freshWorkspace()
  }
}

export async function saveWorkspace(db,ws){
  const clean=normalizeWorkspace(ws)
  await write(db,WORKSPACE_KEY,clean)
  return clean
}

// Decision journal helpers
export function createDecision(c,input,nowIso=new Date().toISOString()){
  const title=String(input?.title??'').trim()
  if(!title)throw Error('title')
  const v=c?.v??{items:[],gross:0n,net:null}
  const gross=v.gross??0n
  const topWeights=(v.items??[])
    .filter(i=>i.usd>0n&&gross>0n)
    .sort((a,b)=>b.usd>a.usd?1:-1)
    .slice(0,5)
    .map(i=>({id:String(i.id),label:String(i.label),pct:fmt(div(i.usd,gross)*100n)}))
  const todayStr=nowIso.slice(0,10)
  return {
    id:input.id??crypto.randomUUID(),
    createdAt:nowIso,
    title:title.slice(0,120),
    category:['rebalance','risk','liquidity','goal','other'].includes(input.category)?input.category:'other',
    reason:String(input.reason??'').trim().slice(0,400),
    expectedOutcome:String(input.expectedOutcome??'').trim().slice(0,400),
    reviewDate:isDateStr(input.reviewDate)?input.reviewDate:dateAt(todayStr,30),
    assumptionsNote:String(input.assumptionsNote??'').trim().slice(0,300),
    snapshot:{
      ts:nowIso,
      date:todayStr,
      netUsd:v.net!=null?fmt(v.net):null,
      grossUsd:fmt(gross),
      fxRate:c?.p?.fx?fmt(dec(c.p.fx)):null,
      topWeights
    },
    status:'open',
    review:null
  }
}

export function computeDecisionComparison(c,decision,nowIso=new Date().toISOString()){
  const snap=decision?.snapshot
  const curNet=c?.v?.net??null
  const curFx=c?.p?.fx?dec(c.p.fx):null
  const startNet=snap?.netUsd!=null?dec(snap.netUsd):null
  const startFx=snap?.fxRate!=null?dec(snap.fxRate):null
  const deltaNetUsd=startNet!=null&&curNet!=null?curNet-startNet:null
  const deltaNetPct=deltaNetUsd!=null&&startNet!==0n?div(deltaNetUsd,startNet<0n?-startNet:startNet)*100n:null
  const deltaFxPct=startFx!=null&&curFx!=null&&startFx>0n?div(curFx-startFx,startFx)*100n:null
  const startMs=Date.parse(snap?.ts??decision?.createdAt??nowIso)
  const elapsedDays=Number.isFinite(startMs)?Math.max(0,Math.floor((Date.parse(nowIso)-startMs)/86400000)):0
  return {startNetUsd:startNet,currentNetUsd:curNet,deltaNetUsd,deltaNetPct,deltaFxPct,elapsedDays}
}

export function reviewDecision(c,decision,input,nowIso=new Date().toISOString()){
  const comp=computeDecisionComparison(c,decision,nowIso)
  const verdict=['aligned','mixed','diverged'].includes(input?.verdict)?input.verdict:'mixed'
  return {
    ...decision,
    status:'reviewed',
    review:{
      reviewedAt:nowIso,
      actualOutcome:String(input?.actualOutcome??'').trim().slice(0,400),
      deltaNetUsd:comp.deltaNetUsd!=null?fmt(comp.deltaNetUsd):null,
      deltaNetPct:comp.deltaNetPct!=null?fmt(comp.deltaNetPct):null,
      deltaFxPct:comp.deltaFxPct!=null?fmt(comp.deltaFxPct):null,
      elapsedDays:comp.elapsedDays,
      verdict,
      lesson:String(input?.lesson??'').trim().slice(0,400)
    }
  }
}

// Alert suppression helpers (dedupeKey -> ISO timestamp)
export function isAlertSuppressed(ext,dedupeKey,nowMs=Date.now()){
  if(!ext?.alerts||!dedupeKey)return false
  if(ext.alerts.dismissed?.[dedupeKey])return true
  const until=ext.alerts.snoozed?.[dedupeKey]
  if(until&&Date.parse(until)>nowMs)return true
  return false
}

export function dismissAlert(ext,dedupeKey,nowIso=new Date().toISOString()){
  if(!isSafeKey(dedupeKey))return ext
  ext.alerts=ext.alerts??{dismissed:{},snoozed:{}}
  ext.alerts.dismissed=ext.alerts.dismissed??{}
  ext.alerts.dismissed[dedupeKey]=nowIso
  if(ext.alerts.snoozed)delete ext.alerts.snoozed[dedupeKey]
  return ext
}

export function snoozeAlert(ext,dedupeKey,days=7,nowMs=Date.now()){
  if(!isSafeKey(dedupeKey))return ext
  ext.alerts=ext.alerts??{dismissed:{},snoozed:{}}
  ext.alerts.snoozed=ext.alerts.snoozed??{}
  ext.alerts.snoozed[dedupeKey]=new Date(nowMs+Math.max(1,days)*86400000).toISOString()
  return ext
}

export function restoreAllAlerts(ext){
  ext.alerts={dismissed:{},snoozed:{}}
  return ext
}

export async function serializeWorkspace(ext,password){
  const data={kind:'portfolio-os-nextgen-ext',...normalizeWorkspace(ext)}
  return JSON.stringify(await encrypt(data,password))
}

export async function parseWorkspace(text,password){
  const obj=await decrypt(JSON.parse(text),password)
  if(!isObj(obj)||obj.kind!=='portfolio-os-nextgen-ext'||obj.version!==1||
    !Array.isArray(obj.scenarios)||!Array.isArray(obj.decisions)||!isObj(obj.goalPlans)||
    !isObj(obj.alerts)||!isObj(obj.rebalanceAssumptions))throw Error('backup')
  const clean=normalizeWorkspace(obj)
  if(clean.scenarios.length!==obj.scenarios.length||clean.decisions.length!==obj.decisions.length||
    Object.keys(clean.goalPlans).length!==Object.keys(obj.goalPlans).length)throw Error('backup')
  return clean
}
