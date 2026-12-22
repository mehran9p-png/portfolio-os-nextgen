import {dec,fmt,mul} from '../core/decimal.js'
import {valid,checksum,quantity,visible} from '../core/wallet.js'
import {rpcURL} from './rpc.js'
import {discover} from './wallet.js'

import {solanaLegs,tonLegs,jettonLeg} from '../core/legs.js'
import {priceCollections} from './valuation.js'
import {extendEvm} from './routescan.js'
const publicNode=s=>'https://'+s+'-rpc.publicnode.com'
export const chains={
 '1':['Ethereum','ETH',[publicNode('ethereum'),'https://mainnet.gateway.tenderly.co'],'eth'],
 '10':['Optimism','ETH',['https://mainnet.optimism.io',publicNode('optimism')],'optimism'],
 '42161':['Arbitrum','ETH',['https://arb1.arbitrum.io/rpc',publicNode('arbitrum-one')],'arbitrum'],
 '8453':['Base','ETH',['https://mainnet.base.org',publicNode('base')],'base'],
 '137':['Polygon','POL',[publicNode('polygon-bor'),'https://polygon.drpc.org'],'polygon'],
 '56':['BNB Chain','BNB',['https://bsc-dataseed1.bnbchain.org','https://bsc-dataseed2.bnbchain.org']],
 '43114':['Avalanche','AVAX',['https://api.avax.network/ext/bc/C/rpc',publicNode('avalanche-c-chain')]],
 BTC:['Bitcoin','BTC'],SOL:['Solana','SOL'],TRX:['Tron','TRX'],TON:['TON','TON']
}
export function normalize(chain,address){
 if(/^\d+$/.test(chain)){
   if(/^0x[a-f0-9]{40}$/.test(address))address=checksum(address)
   if(!valid(address))throw Error('checksum')
 }else{
   const rule={BTC:/^(bc1[a-z0-9]{20,88}|[13][a-zA-Z0-9]{25,34})$/,SOL:/^[1-9A-HJ-NP-Za-km-z]{32,44}$/,
    TRX:/^T[1-9A-HJ-NP-Za-km-z]{33}$/,TON:/^(?:[EU]Q[\w-]{46}|0:[a-f0-9]{64})$/i}
   if(!rule[chain]?.test(address))throw Error('address')
 }
 return address
}
const units=(n,d)=>{
 if(typeof n==='number'&&!Number.isSafeInteger(n))throw Error('precision')
 return quantity('0x'+BigInt(n).toString(16),d)
}
async function priceTokens(chain,tokens,get){
 const network={'1':'ethereum','42161':'arbitrum','8453':'base','10':'optimism','56':'bsc','137':'polygon',
    '43114':'avalanche',SOL:'solana',TRX:'tron',TON:'ton'}[chain]
 if(!network)return
 const byId=new Map()
 for(const t of tokens){
   if(t.price||t.native||t.hidden||t.kind==='nft'||t.symbol.endsWith('(raw)'))continue
   const id=chain==='SOL'?t.symbol:t.id.slice(chain.length+1)
   if(/^(0x[a-f0-9]{40}|[A-Za-z0-9_-]{30,64})$/i.test(id))byId.set(id,t)
 }
 const ids=[...byId.keys()]
 for(let i=0;i<ids.length;i+=30){
   const rows=await get('https://api.dexscreener.com/tokens/v1/'+network+'/'+ids.slice(i,i+30).join(','))
   for(const pair of rows){
     const key=pair.baseToken?.address
     const t=byId.get(key)??(key?.startsWith('0x')?byId.get(key.toLowerCase()):null)
     if(!t||pair.chainId!==network||!pair.priceUsd)continue
     const liquidity=dec(String(pair.liquidity?.usd??0))
     if(liquidity<dec('50000')||liquidity<=dec(t.liquidity??'0')||dec(pair.priceUsd)<=0n)continue
     t.price=fmt(pair.priceUsd);t.liquidity=fmt(liquidity);t.source='DEX Screener'
     t.hidden=!visible(t)
   }
 }
}
export async function scan(w,prices,send=fetch){
 const chain=w.chain,a=normalize(chain,w.address),name=chains[chain]?.[1]??w.symbol
 const ts=new Date().toISOString(),id=crypto.randomUUID(),tokens=[],activity=[],missing=[]
 const get=async(url,params)=>{
   const response=await send(url,{signal:AbortSignal.timeout(12000),cache:'no-store',credentials:'omit',
     referrerPolicy:'no-referrer',redirect:'error',...(params?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(params)}:{})})
   if(!response.ok)throw Error('network')
   return response.json()
 }
 const native=qty=>tokens.push({id:chain+':'+name,symbol:name,qty,price:prices[name]??null,native:true})
 const token=(k,symbol,qty,kind='crypto')=>{
   const t={id:chain+':'+k,symbol,qty,kind,price:null}
   tokens.push({...t,hidden:!visible(t)})
 }
 const push=(hash,time,assetId,qty,type,index='0',fee='0')=>{
   activity.push({txHash:hash,ts:new Date(time).toISOString(),assetId,qty,type,logIndex:index,fee})
 }
 if(/^\d+$/.test(chain)){
   const cfg=chains[chain],indexer=cfg?.[3]
   if(w.rpc)rpcURL(w.rpc)
   const rpc=[...new Set([w.rpc,...(cfg?.[2]??[])].filter(Boolean))]
   const out=await discover({...w,chains:[chain]},{prices,chains:{[chain]:{native:name}},
     rpc:{chains:{[chain]:rpc}},indexer:{chains:indexer?{[chain]:{origin:'https://'+indexer+'.blockscout.com',trustExchangeRates:true}}:{}},
     overrides:{allow:[],deny:[]}},null,send)
   await extendEvm(out,w,get)
   await priceCollections(chain,out.tokens,get)
   if(!out.tokens.length&&out.missing.length)throw Error('unavailable')
   try{await priceTokens(chain,out.tokens,get)}catch{out.missing.push('prices')}
   return out
 }
 if(chain==='BTC'){
   let host,stats
   for(const base of ['https://blockstream.info/api','https://mempool.space/api'])try{
     stats=(await get(base+'/address/'+a)).chain_stats;host=base;break
   }catch{}
   if(!stats)throw Error()
   native(units(BigInt(stats.funded_txo_sum)-BigInt(stats.spent_txo_sum),8))
   try{
     let cursor=''
     for(let i=0;i<100;i++){
       const page=await get(host+'/address/'+a+'/txs/chain'+cursor)
       for(const t of page){
         const amount=xs=>xs.reduce((s,o)=>s+(o?.scriptpubkey_address===a?BigInt(o.value):0n),0n)
         const delta=amount(t.vout)-amount(t.vin.map(v=>v.prevout))
         push(t.txid,t.status.block_time*1000,'BTC',units(delta<0n?-delta:delta,8),delta<0n?'out':'in','0',delta<0n?units(t.fee,8):'0')
       }
       if(page.length<25)break
       cursor='/'+page.at(-1).txid
       if(i===99)missing.push('limit')
     }
   }catch{missing.push('activity')}
 }
 if(chain==='SOL'){
   const call=async(method,params)=>{
     for(const url of ['https://api.mainnet-beta.solana.com',publicNode('solana')])try{
       const r=await get(url,{jsonrpc:'2.0',id:1,method,params})
       if(r.result!=null)return r.result
     }catch{}
     throw Error()
   }
   native(units((await call('getBalance',[a])).value,9))
   try{
     for(const programId of ['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA','TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb']){
       const r=await call('getTokenAccountsByOwner',[a,{programId},{encoding:'jsonParsed'}])
       for(const row of r.value){
         const info=row.account.data.parsed.info,amt=info.tokenAmount
         token(row.pubkey,info.mint,units(amt.amount,amt.decimals),amt.decimals===0&&amt.amount==='1'?'nft':'crypto')
       }
     }
   }catch{missing.push('tokens')}
   try{
     let before
     for(let i=0;i<10;i++){
       const rows=await call('getSignaturesForAddress',[a,{limit:1000,before}])
       for(const r of rows)if(r.blockTime){
         let details=[]
         if(i===0&&rows.indexOf(r)<8)try{
           const tx=await call('getTransaction',[r.signature,{encoding:'jsonParsed',maxSupportedTransactionVersion:0}])
           details=solanaLegs(tx,a,r.signature)
         }catch{missing.push('details')}
         if(details.length)activity.push(...details)
         else push(r.signature,r.blockTime*1000,'SOL',null,'contract')
       }
       if(rows.length<1000)break
       before=rows.at(-1).signature
       if(i===9)missing.push('limit')
     }
   }catch{missing.push('activity')}
 }
 if(chain==='TRX'){
   const root='https://api.trongrid.io/v1/accounts/'+a
   const info=(await get(root)).data[0]
   native(units(info.balance??0,6))
   const meta=new Map()
   try{
     for(const resource of ['transactions/trc20','transactions']){
       let fingerprint=''
       for(let i=0;i<50;i++){
         const page=await get(root+'/'+resource+'?limit=200&only_confirmed=true'+(fingerprint?'&fingerprint='+encodeURIComponent(fingerprint):''))
         for(const t of page.data){
           if(t.token_info){
             const z=t.token_info
             meta.set(z.address,z)
             push(t.transaction_id,t.block_timestamp,z.symbol,units(t.value,z.decimals),t.to===a?'in':'out',z.address)
           }else{
             const leg=t.raw_data.contract[0]
             push(t.txID,t.block_timestamp,'TRX',leg.type==='TransferContract'?units(leg.parameter.value.amount,6):null,
              leg.type==='TransferContract'?'transfer':'contract','0',units((t.net_fee??0)+(t.energy_fee??0),6))
           }
         }
         fingerprint=page.meta?.fingerprint
         if(!fingerprint||!page.data.length)break
         if(i===49)missing.push('limit')
       }
     }
   }catch{missing.push('activity')}
   for(const item of info.trc20??[])for(const [k,v] of Object.entries(item)){
     const z=meta.get(k)
     if(z)token(k,z.symbol,units(v,z.decimals))
     else {token(k,k+' (raw)',String(v));missing.push('decimals')}
   }
 }
 if(chain==='TON'){
   const root='https://toncenter.com/api/',addr=encodeURIComponent(a)
   const result=await get(root+'v2/getAddressBalance?address='+addr)
   if(!result.ok)throw Error()
   native(units(result.result,9))
   const metadata=new Map()
   for(const [path,key] of [['jetton/wallets?owner_address=','jetton_wallets'],['transactions?account=','transactions'],['jetton/transfers?owner_address=','jetton_transfers'],['nft/items?owner_address=','nft_items']])try{
     for(let n=0;n<5000;n+=100){
       const page=await get(root+'v3/'+path+addr+'&limit=100&offset='+n)
       const rows=page[key]
       for(const [master,info] of Object.entries(page.metadata??{})){
         const item=info.token_info?.find(t=>t.valid&&t.type==='jetton_masters')
         if(item&&/^\d+$/.test(String(item.extra?.decimals)))metadata.set(master.toLowerCase(),item)
       }
       for(const t of rows){
         if(key==='transactions')activity.push(...tonLegs(t))
         else if(key==='jetton_transfers'){
           const m=metadata.get(t.jetton_master.toLowerCase())
           const leg=jettonLeg(t,a,m?Number(m.extra.decimals):null)
           if(leg)activity.push({...leg,assetId:m.symbol||leg.assetId})
           else if(!m)missing.push('decimals')
         }
         else if(key==='nft_items')token(t.address,t.content?.name??t.address,'1','nft')
         else {
           const m=metadata.get(t.jetton.toLowerCase())
           if(!m){token(t.jetton,t.jetton+' (raw)',String(t.balance));missing.push('decimals')}
           else {
             token(t.jetton,m.symbol||t.jetton,units(t.balance,m.extra.decimals))
             if(m.is_scam||m.is_nsfw)tokens.at(-1).hidden=true
           }
         }
       }
       if(rows.length<100)break
       if(n===4900)missing.push('limit')
     }
   }catch{missing.push(key)}
 }
 if(!tokens.length)throw Error('empty')
 try{await priceTokens(chain,tokens,get)}catch{missing.push('prices')}
 return {walletId:w.id,id,ts,tokens,activity,missing:[...new Set(missing)]}
}

export async function solanaDetails(w,signature,send=fetch){
 const owner=normalize('SOL',w.address)
 if(w.chain!=='SOL'||!w.enabled||!signature)throw Error('disabled')
 for(const url of ['https://api.mainnet-beta.solana.com',publicNode('solana')])try{
   const r=await send(url,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
     signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json'},
     body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getTransaction',params:[signature,{encoding:'jsonParsed',maxSupportedTransactionVersion:0}]})})
   if(!r.ok)continue
   const rows=solanaLegs((await r.json()).result,owner,signature)
   if(rows.length)return rows
 }catch{ /* Try the second RPC without exposing URL or payload in logs. */ }
 throw Error('unavailable')
}
