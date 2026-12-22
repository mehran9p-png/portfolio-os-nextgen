import {dec,fmt,div,mul} from '../core/decimal.js'
import {quantity} from '../core/wallet.js'

const platforms={1:'ethereum',10:'optimistic-ethereum',56:'binance-smart-chain',137:'polygon-pos',
  8453:'base',42161:'arbitrum-one',43114:'avalanche'}
const address=/^0x[0-9a-f]{40}$/i
const word=/^0x[0-9a-f]{64}$/i

// Resolve a collection floor, never a guaranteed sale price for an individual token.
export async function collectionFloor(chain,contract,get){
  const platform=platforms[chain]
  if(!platform||!address.test(contract))throw Error('unsupported')
  const data=await get('https://api.coingecko.com/api/v3/nfts/'+platform+'/contract/'+contract)
  if(data.asset_platform_id!==platform||data.contract_address?.toLowerCase()!==contract.toLowerCase())throw Error('collection')
  const value=String(data.floor_price?.usd)
  if(dec(value)<=0n)throw Error('unpriced')
  return fmt(value)
}

export async function priceCollections(chain,tokens,get){
  const groups=new Map()
  for(const t of tokens){
    if(t.kind!=='nft'||t.hidden||t.price)continue
    const contract=t.id.split(':')[1]
    if(!address.test(contract))continue
    if(!groups.has(contract))groups.set(contract,[])
    groups.get(contract).push(t)
  }
  for(const [contract,group] of [...groups].slice(0,4)){
    try{
      const price=await collectionFloor(chain,contract,get)
      for(const token of group)Object.assign(token,{price,source:'CoinGecko · کف مجموعه',floor:true})
    }catch{ /* Unsupported collections retain a null price. */ }
  }
}

// EIP-4626 is probed on request. Only view methods run, pinned to one block.
export async function vaultQuote(chain,token,urls,send=fetch){
  const vault=token.id.split(':')[1]
  if(!address.test(vault)||token.kind==='nft'||dec(token.qty)<=0n)throw Error('vault')
  for(const url of urls){
    if(!url||new URL(url).protocol!=='https:')continue
    async function rpc(method,params){
      const response=await send(url,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
        signal:AbortSignal.timeout(9000),referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})
      if(!response.ok)throw Error('rpc')
      const body=await response.json()
      if(body.error||body.id!==1||typeof body.result!=='string')throw Error('rpc')
      return body.result
    }
    try{
      if(BigInt(await rpc('eth_chainId',[]))!==BigInt(chain))continue
      const block=await rpc('eth_blockNumber',[])
      if(!/^0x[\da-f]+$/i.test(block))continue
      const read=async(to,data)=>{
        const answer=await rpc('eth_call',[{to,data},block])
        if(!word.test(answer))throw Error('abi')
        return answer
      }
      const raw=await read(vault,'0x38d52e0f')
      const underlying='0x'+raw.slice(-40).toLowerCase()
      if(!/^0x0{24}/.test(raw)||!BigInt(raw)||underlying===vault.toLowerCase())throw Error('asset')
      const decimals=async target=>{
        const count=BigInt(await read(target,'0x313ce567'))
        if(count>18n)throw Error('precision')
        return Number(count)
      }
      const shares=await decimals(vault),units=await decimals(underlying)
      const divisor=10n**BigInt(18-shares)
      const amount=dec(token.qty)/divisor
      if(amount*divisor!==dec(token.qty)||amount.toString(16).length>64)throw Error('precision')
      const value=await read(vault,'0x07a2d13a'+amount.toString(16).padStart(64,'0'))
      const qty=quantity(value,units)
      if(!dec(qty))throw Error('empty')
      return {underlying,qty,block,shares:token.qty}
    }catch{ /* Try the next RPC. An incompatible contract must never be assigned a value. */ }
  }
  throw Error('unverified')
}
export function sharePrice(vault,price){
 if(dec(price)<=0n)throw Error('price')
 const value=div(mul(vault.qty,price),vault.shares)
 if(value<=0n)throw Error('precision')
 return fmt(value)
}
