import {dec,fmt,mul} from './decimal.js'

// Keccak-f[1600]. EIP-55 hashes exactly 40 lowercase ASCII bytes, one rate block.
const rot=[0,1,62,28,27,36,44,6,55,20,3,10,43,25,39,41,45,15,21,8,18,2,61,56,14]
const rc=('1 8082 800000000000808a 8000000080008000 808b 80000001 8000000080008081 '+
  '8000000000008009 8a 88 80008009 8000000a 8000808b 800000000000008b '+
  '8000000000008089 8000000000008003 8000000000008002 8000000000000080 '+
  '800a 800000008000000a 8000000080008081 8000000000008080 80000001 8000000080008008')
  .split(' ').map(x=>BigInt('0x'+x))
const rotate=(x,n)=>BigInt.asUintN(64,(x<<BigInt(n))|(x>>BigInt(64-n)))

export function checksum(address) {
  if(!/^0x[0-9a-fA-F]{40}$/.test(address)) throw Error('address')
  const s=address.slice(2).toLowerCase(), a=Array(25).fill(0n)
  for(let i=0;i<40;i++) a[i>>3]|=BigInt(s.charCodeAt(i))<<BigInt(i%8*8)
  a[5]=1n
  a[16]=1n<<63n
  for(const round of rc) {
    const c=a.slice(0,5).map((_,x)=>a[x]^a[x+5]^a[x+10]^a[x+15]^a[x+20])
    const b=[]
    for(let i=0;i<25;i++) {
      const x=i%5,y=Math.floor(i/5)
      b[y+5*((2*x+3*y)%5)]=rotate(a[i]^c[(x+4)%5]^rotate(c[(x+1)%5],1),rot[i])
    }
    for(let i=0;i<25;i++) {
      const x=i%5
      a[i]=b[i]^((~b[i-x+(x+1)%5])&b[i-x+(x+2)%5])
    }
    a[0]^=round
  }
  return '0x'+[...s].map((ch,i)=>{
    const bit=BigInt(Math.floor(i%16/2)*8+(i%2?3:7))
    return (a[i>>4]>>bit)&1n ? ch.toUpperCase():ch
  }).join('')
}

export function valid(address) {
  try { return checksum(address)===address } catch { return false }
}

export function quantity(hex,decimals) {
  if(!/^0x[0-9a-fA-F]{1,64}$/.test(hex) || !Number.isInteger(decimals) || decimals<0 || decimals>255)
    throw Error('quantity')
  const n=BigInt(hex), scale=10n**BigInt(decimals)
  if(n*dec('1')%scale) throw Error('precision')
  return fmt(n*dec('1')/scale)
}

export function visible(token,deny=[]) {
  return !deny.some(k=>k.toLowerCase()===token.id.toLowerCase()) && !token.spam &&
    !/https?:|www\.|claim|airdrop|\.com\b|\.xyz\b/i.test(token.symbol) &&
    (token.price==null || mul(token.qty,token.price)>=dec('0.01'))
}

export function changes(previous,current) {
  const index=s=>new Map((s?.tokens??[]).map(t=>[t.id,t]))
  const a=index(previous), b=index(current)
  return [...new Set([...a.keys(),...b.keys()])].map(id=>{
    const x=a.get(id), y=b.get(id)
    const old=dec(x?.qty??'0'), qty=dec(y?.qty??'0')-old
    const px=x?x.price:y.price, py=y?y.price:x.price
    return {id,qty,priceEffect:px==null||py==null?null:mul(old,dec(py)-dec(px)),
      quantityEffect:py==null?null:mul(qty,py)}
  })
}

export function classify(item,owner) {
  const addr=owner.toLowerCase()
  let incoming=false,outgoing=false
  for(const leg of item.legs??[item]) {
    const to=leg.to?.toLowerCase()===addr, from=leg.from?.toLowerCase()===addr
    if(to&&!from) incoming=true
    if(from&&!to) outgoing=true
  }
  return incoming && outgoing?'swap':incoming?'in':outgoing?'out':'unknown'
}

export function proposals(events,items) {
  const key=e=>e.txHash?.toLowerCase()+':'+e.logIndex
  const seen=new Set(events.filter(e=>e.txHash).map(key))
  return items.filter(e=>e.txHash && e.logIndex!=null && !seen.has(key(e)) && seen.add(key(e)))
}

export function combined(wallets,snapshots) {
  const mine=Object.create(null), watch=Object.create(null), seen=new Set()
  for(const w of wallets.filter(w=>w.enabled).sort((a,b)=>a.role.localeCompare(b.role))) {
    const latest=snapshots.filter(s=>s.walletId===w.id).sort((a,b)=>b.ts.localeCompare(a.ts))[0]
    for(const t of latest?.tokens??[]) {
      const k=w.address.toLowerCase()+':'+t.id
      if(seen.has(k)||t.price==null||t.hidden) continue
      seen.add(k)
      const group=w.role==='mine'?mine:watch
      const id=t.assetId??t.id
      group[id]=(group[id]??0n)+mul(t.qty,t.price)
    }
  }
  return {mine,watch}
}
