import {quantity,visible,proposals} from '../core/wallet.js'
import {dec,fmt} from '../core/decimal.js'

function amount(x,places){
 if(!/^\d+$/.test(x)||places==null)throw Error('invalid quantity')
 return quantity('0x'+BigInt(x).toString(16),Number(places))
}
export async function extendEvm(snap,w,get){
 const chain=w.chain
 if(!['1','43114'].includes(chain))return
 const base='https://api.routescan.io/v2/network/mainnet/evm/'+chain+'/address/'+w.address+'/'
 const failed=key=>snap.missing.includes(chain+':'+key)
 const needed=failed('indexer')
 const tokens=new Map(snap.tokens.map(t=>[t.id,t]))
 const activity=[]
 for(const key of ['tokens','token-transfers']){
   if(!needed&&!failed(key))continue
   const resource=key==='tokens'?'erc20-holdings':'erc20-transfers'
   let next=''
   try{
     for(let i=0;i<50;i++){
       const page=await get(base+resource+'?limit=100'+(next?'&next='+encodeURIComponent(next):''))
       for(const t of page.items){
         if(String(t.chainId)!==chain||!/^0x[0-9a-f]{40}$/i.test(t.tokenAddress))continue
         const id=chain+':'+t.tokenAddress.toLowerCase(),symbol=t.tokenSymbol||id
         if(key==='tokens'){
           let price=null
           try{if(t.tokenPrice&&dec(t.tokenPrice)>0n)price=fmt(t.tokenPrice)}catch{}
           const item={id,symbol,qty:amount(t.tokenQuantity,t.tokenDecimals),price,source:'Routescan'}
           if(!tokens.has(id))tokens.set(id,{...item,hidden:!visible(item)})
         }else if(t.txHash&&t.logIndex!=null){
           const type=t.to.toLowerCase()===w.address.toLowerCase()?'in':'out'
           activity.push({type,txHash:t.txHash,logIndex:String(t.logIndex),ts:new Date(t.timestamp).toISOString(),
             qty:amount(t.amount,t.tokenDecimals),assetId:symbol})
         }
       }
       next=page.link?.nextToken
       if(!next)break
       if(i===49)throw Error('limit')
     }
     snap.missing=snap.missing.filter(issue=>issue!==chain+':'+key)
   }catch{snap.missing.push(chain+':'+key)}
 }
 snap.tokens=[...tokens.values()]
 snap.activity.push(...proposals(snap.activity,activity))
 if(needed)snap.missing=snap.missing.filter(issue=>issue!==chain+':indexer').concat(chain+':native-history')
}
