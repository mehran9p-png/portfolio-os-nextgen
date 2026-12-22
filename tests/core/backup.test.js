import test from 'node:test'
import assert from 'node:assert/strict'
import {encrypt,decrypt,strength} from '../../js/services/crypto.js'
import {restore,read,write} from '../../js/services/db.js'
import {blank,migrate,validate,alerts,matches} from '../../js/core/user.js'

// A small transactional object store double. Writes complete on a subsequent task.
function memory() {
  const values=new Map()
  return {transaction(){
    const tx={objectStore:()=>({
      get(key) {
        const req={result:structuredClone(values.get(key))}
        queueMicrotask(()=>req.onsuccess())
        return req
      },
      put(value,key) {
        values.set(key,structuredClone(value))
        queueMicrotask(()=>tx.oncomplete())
      }
    })}
    return tx
  }}
}
const pass='Fake test passphrase 01'
const event={id:'11111111-2222-4333-8444-555555555555',ts:'2024-01-01T00:00:00Z',type:'buy',
  qty:'1.000000000000000001',unitPrice:'10',usdIrt:'10',priceCcy:'USD',assetId:'X'}
const user=migrate({version:1,events:[event],settings:{theme:'dark'}})

test('randomized encryption and authenticated failure semantics',async()=>{
  const db=memory()
  await write(db,'user',user)
  const a=await encrypt(user,pass), b=await encrypt(user,pass)
  assert.notEqual(a.salt,b.salt)
  assert.notEqual(a.iv,b.iv)
  assert.equal(a.iter,600000)
  assert.deepEqual(await decrypt(a,pass),user)
  assert.ok(strength(pass)>strength('xx'))
  for(const patch of [{v:2},{kdf:'bad'},{extra:true},{salt:b.salt},{iter:600001},
    {iv:b.iv},{ct:(a.ct[0]==='A'?'B':'A')+a.ct.slice(1)},{}]) {
    await assert.rejects(restore(db,{...a,...patch},Object.keys(patch).length?pass:'wrong','replace'),/backup/)
    assert.deepEqual(await read(db,'user'),user)
    assert.equal(await read(db,'preImport'),undefined)
  }
  await assert.rejects(restore(db,await encrypt({version:2},pass),pass,'merge'),/backup/)
  assert.deepEqual(await read(db,'user'),user)
})

test('replace, migrate, merge by ID and recover previous state',async()=>{
  const db=memory()
  await write(db,'user',blank())
  const v1=await encrypt({version:1,events:[event],settings:{theme:'dark'}},pass)
  assert.deepEqual(await restore(db,v1,pass,'replace'),user)
  assert.deepEqual(await decrypt(await read(db,'preImport'),pass),blank())
  assert.deepEqual(await restore(db,v1,pass,'merge'),user)
  assert.throws(()=>validate({...user,events:[...user.events,...user.events]}))
})

test('local filters, crosses and breach-only notifications',()=>{
  const rules=['price','drift','peg','wallet','news'].map(type=>({type,assetId:'X',limit:'5',walletId:'w'}))
  const item={id:'a',assets:['X'],score:10}
  assert.ok(matches(item,['X']))
  const current={prices:{X:'6'},pegs:{X:'-6'},drift:{X:'warn'},held:['X'],changed:['w'],news:[item]}
  assert.equal(alerts(rules,{prices:{X:'4'}},current).length,4)
  assert.equal(alerts(rules,current,{...current,changed:[],drift:{X:'breach'}}).length,1)
})
