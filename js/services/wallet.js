import {valid,quantity,visible,classify,proposals} from '../core/wallet.js'
import {fmt,dec} from '../core/decimal.js'
import {read,write} from './db.js'
import {inspect} from './protocols/index.js'

const options=()=>({signal:AbortSignal.timeout(15000),credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store'})
const check=address=>{if(!valid(address))throw Error('checksum')}
async function json(url,init,send) {
  if(new URL(url).protocol!=='https:')throw Error('provider')
  const response=await send(url,{...options(),...init})
  if(response.status===429)throw Error('limited')
  if(!response.ok)throw Error('provider')
  return response.json()
}
export async function rpc(urls,chain,address,send=fetch) {
  check(address)
  for(const url of urls) {
    const call=async(method,params)=>{
      const obj=await json(url,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})},send)
      if(obj.error||obj.id!==1||!/^0x(0|[1-9a-fA-F][0-9a-fA-F]{0,63})$/.test(obj.result))throw Error('rpc')
      return obj.result
    }
    try {
      if(BigInt(await call('eth_chainId',[]))!==BigInt(chain))continue
      return quantity(await call('eth_getBalance',[address,'latest']),18)
    } catch { /* Skip throttled or malformed endpoints. */ }
  }
  throw Error('unavailable')
}

function units(raw,places) {
  if(!/^\d+$/.test(String(raw))||!/^\d+$/.test(String(places)))throw Error('units')
  return quantity('0x'+BigInt(raw).toString(16),Number(places))
}
async function pages(config,address,resource,key,send) {
  const base=config.origin+'/api/v2/addresses/'+address+'/'+resource
  let next={},rows=[]
  const seen=new Set()
  while(next) {
    const url=new URL(base)
    url.search=new URLSearchParams(next)
    if(seen.has(url.href)||seen.size>=100)throw Error('pagination')
    seen.add(url.href)
    const headers={}
    if(key && config.keyHeader) headers[config.keyHeader]=key
    const page=await json(url.href,{headers},send)
    if(!Array.isArray(page.items))throw Error('page')
    rows.push(...page.items)
    next=page.next_page_params
  }
  return rows
}
export async function discover(wallet,config,key,send=fetch) {
  check(wallet.address)
  if(!wallet.enabled)throw Error('disabled')
  const tokens=[],activity=[],missing=[]
  for(const chain of wallet.chains) {
    const native=config.chains[chain]?.native,provider=config.indexer.chains[chain]
    if(!native)throw Error('chain')
    try {
      const qty=await rpc(config.rpc.chains[chain]??[],chain,wallet.address,send)
      tokens.push({id:chain+':'+native,assetId:native,symbol:native,qty,price:config.prices[native]??null})
    }catch{missing.push(chain+':rpc')}
    if(!provider){missing.push(chain+':indexer');continue}
    const fetchPages=r=>pages(provider,wallet.address,r,key,send)
    try{
      for(const item of await fetchPages('tokens')) {
        const t=item.token
        if(!['ERC-20','ERC-721','ERC-1155'].includes(t?.type))continue
        const contract=t.address_hash??t.address
        if(!/^0x[0-9a-fA-F]{40}$/.test(contract))throw Error('token')
        const nft=t.type!=='ERC-20',id=chain+':'+contract.toLowerCase()+(nft?':'+(item.token_id??'collection'):'')
        let price=null
        try{
          if(!nft&&provider.trustExchangeRates&&typeof t.exchange_rate==='string'&&dec(t.exchange_rate)>0n)
            price=fmt(t.exchange_rate)
        }catch{ /* Unparseable exchange rates stay unpriced. */ }
        const token={id,symbol:t.symbol||id,qty:units(item.value,nft?0:t.decimals),kind:nft?'nft':'crypto',price,spam:t.is_verified_via_admin_panel===false&&!!t.is_scam}
        token.hidden=!config.overrides.allow.includes(id)&&!visible(token,config.overrides.deny)
        tokens.push(token)
      }
    }catch{missing.push(chain+':tokens')}
    for(const kind of ['transactions','token-transfers'])try{
      for(const item of await fetchPages(kind)) {
        const external=kind==='transactions'
        if(!external&&item.token?.type!=='ERC-20')continue
        const txHash=external?item.hash:item.transaction_hash
        if(!txHash||(!external&&item.log_index==null))continue
        const qty=external?units(item.value,18):units(item.total.value,item.total.decimals)
        if(!dec(qty)&&!external)continue
        const leg={from:item.from?.hash,to:item.to?.hash}
        if(!item.timestamp||!Number.isFinite(Date.parse(item.timestamp))||(!external&&!item.token.symbol))continue
        activity.push({txHash,logIndex:external?'native':String(item.log_index),ts:new Date(item.timestamp).toISOString(),qty,
          assetId:external?native:item.token.symbol,type:external&&item.method==='approve'?'approval':external&&item.method?'contract':classify(leg,wallet.address),fee:external&&item.fee?.value?units(item.fee.value,18):null})
      }
    }catch{missing.push(chain+':'+kind)}
    try{tokens.push(...await inspect({chain,wallet,send}))}catch{missing.push(chain+':protocol')}
  }
  for(const item of activity)if(activity.some(a=>a.txHash===item.txHash&&a.type==='out')&&
    activity.some(a=>a.txHash===item.txHash&&a.type==='in'))item.type='swap'
  return {id:crypto.randomUUID(),walletId:wallet.id,ts:new Date().toISOString(),tokens,
    activity:proposals([],activity),missing}
}
export async function sync(wallet,config,db,key) {
  const item=await discover(wallet,config,key)
  const user=await read(db,'user')
  if(!user?.wallets.some(w=>w.id===wallet.id&&w.enabled))throw Error('disabled')
  user.snapshots.push(item)
  await write(db,'user',user)
  return item
}
