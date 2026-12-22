import {quantity} from './wallet.js'
import {canonicalAddress} from './custody.js'

function raw(value){
  if(typeof value==='number'&&!Number.isSafeInteger(value))throw Error('precision')
  if(!/^\d+$/.test(String(value)))throw Error('units')
  return BigInt(value)
}
const units=(value,scale)=>quantity('0x'+(value<0n?-value:value).toString(16),scale)
export function solanaLegs(result,owner,signature){
  const meta=result?.meta
  const keys=result?.transaction?.message?.accountKeys
  if(!meta||!keys||!result.blockTime)return []
  const index=keys.findIndex(k=>(k.pubkey??k)===owner)
  const fee=index===0?raw(meta.fee):0n
  const ts=new Date(result.blockTime*1000).toISOString()
  const legs=[]
  function add(id,delta,scale,logIndex){
    if(!delta)return
    const direction=delta>0n?'in':'out'
    legs.push({assetId:id,direction,type:direction,txHash:signature,logIndex,qty:units(delta,scale),ts,fee:'0'})
  }
  if(!meta.err){
    if(index>=0)add('SOL',raw(meta.postBalances[index])-raw(meta.preBalances[index])+fee,9,'native')
    const amounts=new Map()
    for(const [balances,sign] of [[meta.preTokenBalances,-1n],[meta.postTokenBalances,1n]]){
      for(const row of balances??[]){
        if(row.owner!==owner)continue
        const {amount,decimals}=row.uiTokenAmount
        const item=amounts.get(row.mint)??{value:0n,decimals}
        if(decimals!==item.decimals)throw Error('precision')
        item.value+=sign*raw(amount)
        amounts.set(row.mint,item)
      }
    }
    for(const [mint,item] of amounts)add(mint,item.value,item.decimals,'mint:'+mint)
  }
  if(legs.some(l=>l.type==='in')&&legs.some(l=>l.type==='out'))
    for(const l of legs)l.type='swap'
  if(!legs.length)legs.push({txHash:signature,logIndex:'native',ts,type:'contract',assetId:'SOL',qty:null})
  legs[0].fee=units(fee,9);legs[0].feeAsset='SOL'
  return legs
}
export function tonLegs(t){
  const fee=units(raw(t.total_fees??0),9)
  const ts=new Date(t.now*1000).toISOString(),legs=[]
  const msgs=[t.in_msg,...(t.out_msgs??[])]
  if(!t.description?.aborted)msgs.forEach((m,i)=>{
    if(!m?.value||!raw(m.value)||m.bounced||!(i?m.destination:m.source))return
    const type=i?'out':'in'
    legs.push({txHash:t.hash,ts,assetId:'TON',logIndex:'ton:'+i,qty:units(raw(m.value),9),type,fee:'0'})
  })
  if(!legs.length)legs.push({txHash:t.hash,ts,assetId:'TON',logIndex:'0',qty:null,type:'contract'})
  legs[0].fee=fee;legs[0].feeAsset='TON'
  return legs
}
export function jettonLeg(t,owner,places){
  if(t.transaction_aborted||!t.transaction_hash||!t.transaction_now||places==null)return null
  const address=canonicalAddress('TON',owner)
  const type=t.destination&&canonicalAddress('TON',t.destination)===address?'in':
    t.source&&canonicalAddress('TON',t.source)===address?'out':'unknown'
  if(type==='unknown')return null
  return {txHash:t.transaction_hash,logIndex:'jetton:'+t.transaction_lt,ts:new Date(t.transaction_now*1000).toISOString(),
    assetId:t.jetton_master,qty:units(raw(t.amount),places),type,fee:'0'}
}
