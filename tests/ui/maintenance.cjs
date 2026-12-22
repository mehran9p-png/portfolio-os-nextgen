// Run from the static root. The server synthesizes all market and wallet test inputs.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const http=require('node:http'),fs=require('node:fs'),path=require('node:path')
const {pathToFileURL}=require('node:url')
const root=process.cwd(),now=Date.now(),stamp=i=>new Date(now+i*86400000).toISOString(),date=i=>stamp(i).slice(0,10)
let rate='100000',upgrade=false
const server=http.createServer((req,res)=>{
 const relative=req.url.split('?')[0].slice(5)||'index.html'
 const file=path.resolve(root,relative)
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return}
 res.setHeader('Cache-Control','no-store')
 res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json','.woff2':'font/woff2','.webp':'image/webp'})[path.extname(file)]||'application/octet-stream')
 if(relative==='data/market.json')return res.end(JSON.stringify({quotes:rate?{fx:{value:rate,asOf:stamp(0),source:'test',stale:false}}:{},history:[],updated:stamp(0),sources:{}}))
 if(relative==='data/news.json')return res.end('[]')
 if(relative==='data/briefing.json')return res.end('{"bullets":[],"date":null}')
 if(relative==='sw.js'&&upgrade)return res.end(fs.readFileSync(file,'utf8').replace("const name=prefix+'","const name=prefix+'upgrade-"))
 if(relative.startsWith('data/'))return res.end('{}')
 fs.createReadStream(file).pipe(res)
})
const click=(p,name)=>p.getByRole('button',{name,exact:true}).first().click()
const visit=async(p,id)=>{await p.evaluate(id=>location.hash=id,id);await p.locator('main[data-view='+id+']').waitFor()}
async function store(p,action='get',value){
 return p.evaluate(async([action,value])=>{
   const db=await (await import('./js/services/db.js')).openDB()
   return new Promise((resolve,reject)=>{
     const tx=db.transaction('private','readwrite'),s=tx.objectStore('private')
     if(action==='put')s.put(value,'v3')
     const record=s.get('v3'),keys=s.getAllKeys(),all=s.getAll()
     tx.oncomplete=()=>{db.close();resolve({record:record.result,archive:all.result.filter((_,i)=>String(keys.result[i]).startsWith('v3-corrupt-'))})}
     tx.onabort=()=>reject(tx.error)
   })
 },[action,value])
}
async function edit(p,name){
 await click(p,'افزودن حساب')
 await p.locator('dialog input[name=name]').fill(name)
 await p.locator('dialog input[name=initial]').fill('100')
}
async function submit(p){
 await p.locator('dialog button[type=submit]').click()
 await p.locator('dialog').waitFor({state:'hidden'})
}
async function preview(p,backup,password){
 const form=p.locator('form').filter({has:p.getByRole('button',{name:'بازیابی و جایگزینی',exact:true})})
 await form.locator('input[type=file]').setInputFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))})
 await form.locator('input[name=password]').fill(password)
 await click(p,'بازیابی و جایگزینی')
 const dialog=p.getByRole('dialog',{name:'تأیید جایگزینی'})
 await dialog.waitFor()
 assert.match(await dialog.innerText(),/2 حساب · 2 رویداد/)
}
async function download(p,name){
 const done=p.waitForEvent('download')
 await click(p,name)
 return JSON.parse(fs.readFileSync(await (await done).path(),'utf8'))
}
async function run(){
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{}),args:['--disable-gpu']})
 const errors=[],url='http://127.0.0.1:'+server.address().port+'/app/'
 const ctx=await browser.newContext({reducedMotion:'reduce'})
 ctx.setDefaultTimeout(8000)
 ctx.on('page',p=>{p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})})
 await ctx.route('**/*',r=>r.request().url().startsWith(url)?r.continue():(errors.push('external'),r.abort()))
 const a=await ctx.newPage()
 try{
   await a.goto(url)
   await click(a,'شروع شخصی')
   await a.waitForFunction(()=>navigator.serviceWorker.controller!=null)
   const b=await ctx.newPage();await b.goto(url)
   await Promise.all([visit(a,'accounts'),visit(b,'accounts')])
   await Promise.all([edit(a,'Alpha'),edit(b,'Beta')])
   await submit(a);await submit(b)
   const saved=(await store(a)).record
   assert.deepEqual(saved.data.accounts.map(x=>x.name),['Alpha'])
   assert.equal(saved.history.length,1)
   await edit(b,'Beta');await submit(b)
   await a.locator('main').getByText('Beta',{exact:true}).waitFor()
   const two=(await store(a)).record
   assert.deepEqual(two.data.accounts.map(x=>x.name),['Alpha','Beta'])
   assert.deepEqual(two.history.map(x=>x.data.accounts.length),[1,0])
   await b.close()
   console.log('PASS 04 | shared IndexedDB, two tabs, stale dialog blocked, reload, retry, two intact restore points')
   const old=process.env.PORTFOLIO_PREVIOUS,base=path.resolve(old||root)
   const load=file=>import(pathToFileURL(path.join(base,'js',file+'.js')).href)
   const {fresh,check}=await load('core/finance'),{encrypt,decrypt}=await load('services/crypto')
   const f=fresh()
   f.since=date(-3);f.settings.unit='USD';f.settings.digits='latin'
   const acct={id:'a',name:'test',kind:'cash',ccy:'USD',initial:'100',start:date(-3)}
   f.accounts=[acct,{...acct,id:'future',name:'Later',initial:'90',start:date(2)}]
   const asset={id:'SOL',name:'manual',kind:'crypto',ccy:'USD',qty:'2',avg:'5',price:'5',yesterday:'0',expected:'0',fee:'0',start:date(-3),priceDate:date(-3),override:true}
   f.assets=[asset,{...asset,id:'LATER',name:'FutureAsset',start:date(3)}]
   const w={id:'w',chain:'1',address:'synthetic',name:'TestWallet',role:'mine',enabled:true}
   f.wallets=[w,{...w,id:'old',address:'synthetic2',name:'OldWallet'}]
   const snap={id:'s',walletId:'w',ts:stamp(0),tokens:[{id:'1:mock',symbol:'SOL',price:'7',qty:'3'},{id:'1:X',symbol:'X',qty:'7',price:null}],activity:[],missing:[]}
   f.snaps=[snap,{...snap,id:'s2',walletId:'old',ts:stamp(-3)}]
   f.entries=['income','expense'].map((type,i)=>({id:'e'+i,account:'a',type,qty:i?'111':'10',date:date(0),price:'1',fee:'0'}))
   const pass=old?'x':'Synthetic-test-42',box=await encrypt(check(f),pass)
   await visit(a,'settings')
   const password=a.locator('input[name=password]').first()
   await password.fill('x')
   assert.ok(!await password.evaluate(e=>e.checkValidity()))
   await a.getByText('قدرت رمز · ضعیف').waitFor()
   await password.fill('Synthetic-test-42')
   const exported=await download(a,'دریافت JSON')
   assert.deepEqual(await decrypt(exported,'Synthetic-test-42'),two.data)
   await click(a,'قفل کلید')
   await a.locator('#toast').getByText('کلید قفل شد.').waitFor()
   await preview(a,box,pass);await click(a,'انصراف')
   assert.deepEqual((await store(a)).record,two)
   await preview(a,box,pass);await click(a,'تأیید جایگزینی')
   await a.locator('dialog').waitFor({state:'hidden'})
   assert.deepEqual((await store(a)).record.data,f)
   console.log('PASS 20/21/23 | password strength, manual lock, preview, cancel, confirm, encrypted compatibility '+(old?'with supplied 3.2 in both directions':'within current build'))
   await visit(a,'home')
   const hero=a.locator('.hero')
   for(const text of ['ناقص','نرخ کهنه','بدون قیمت','7 واحد','OldWallet','ساعت','کهنه · خارج از جمع','حساب یا دارایی آینده'])assert.ok((await hero.innerText()).includes(text),text)
   assert.equal(await hero.locator('.big bdi').getAttribute('data-value'),'30')
   await a.locator('.priorities .attentionItem').filter({hasText:/ماندهٔ نقد منفی/}).waitFor()
   await visit(a,'ledger');await a.getByText(/ترتیب هم‌روز/).waitFor()
   await visit(a,'accounts')
   const future=a.locator('section').filter({hasText:'ثبت‌های آینده'})
   for(const n of ['90','10'])await future.locator('bdi[data-value="'+n+'"]').waitFor()
   await a.locator('tr').filter({hasText:'manual'}).getByText('ویرایش').click()
   const link=a.locator('dialog select[name=link]')
   assert.equal(await link.inputValue(),'')
   await link.selectOption(JSON.stringify(['w','1:mock']));await submit(a)
   await visit(a,'home')
   assert.equal(await hero.locator('.big bdi').getAttribute('data-value'),'20')
   await visit(a,'risk');await a.getByLabel('سناریو',{exact:true}).waitFor()
   await a.locator('input[name=a0]').fill('-101')
   await a.getByText('نرخ ارز و ورودی‌ها را بررسی کنید.').waitFor()
   await visit(a,'loans');await click(a,'افزودن وام')
   await a.getByText(/نرخ اسمی سالانه تقسیم بر ۱۲/).waitFor()
   await a.keyboard.press('Escape')
   console.log('PASS 01/02/06/07/11/27 | future 90 and 10, missing 7, stale wallet and quote, link 30 to 20, shock, loan, ledger warnings')
   await visit(a,'sources')
   await a.locator('main bdi[data-value="100000"]').first().waitFor()
   rate='200000';await click(a,'به‌روزرسانی')
   await a.locator('main bdi[data-value="200000"]').first().waitFor()
   upgrade=true
   await a.evaluate(async()=>{await (await navigator.serviceWorker.ready).update()})
   await a.locator('#release').waitFor()
   assert.match(await a.locator('#release').innerText(),/نسخهٔ جدید آماده است/)
   await Promise.all([a.waitForEvent('load'),a.locator('#release button').click()])
   await a.locator('main[data-view=sources]').waitFor()
   assert.ok(await a.evaluate(async()=>(await caches.keys()).some(n=>n.includes('upgrade-'))))
   console.log('PASS 22 | active service worker, first fetch 100000 to 200000 rendered, waiting banner, controller reload')
   const broken={data:{version:3,accounts:'broken'},history:two.history}
   await store(a,'put',broken);await a.reload()
   await click(a,'دانلود دادهٔ خام')
   await a.locator('dialog [name=secret]').fill('Synthetic-test-42')
   const rescue=await download(a,'ذخیرهٔ رمزدار')
   assert.deepEqual(await decrypt(rescue,'Synthetic-test-42'),broken)
   await preview(a,box,pass);await click(a,'انصراف')
   assert.deepEqual((await store(a)).record,broken)
   await preview(a,box,pass);await click(a,'تأیید جایگزینی')
   await a.locator('main').waitFor()
   const recovered=await store(a)
   assert.deepEqual(recovered.record,{data:f,history:two.history})
   assert.deepEqual(recovered.archive,[broken])
   await store(a,'put',broken);await a.reload()
   await click(a,'بازنشانی');await click(a,'انصراف')
   assert.deepEqual((await store(a)).record,broken)
   await click(a,'بازنشانی');await click(a,'تأیید بازنشانی')
   await a.locator('main').waitFor()
   const reset=await store(a)
   assert.deepEqual(reset.record.data,fresh());assert.deepEqual(reset.archive,[broken,broken])
   console.log('PASS 05 | real corrupt IndexedDB, raw download, cancel, restore, cancel reset, confirm reset, archived originals')
   const goals=fresh()
   Object.assign(goals.params,{annual:'0',vol:'0',monthly:'250',duration:'12'})
   Object.assign(goals.settings,{unit:'USD',digits:'latin'})
   goals.accounts=[acct]
   goals.goals=[{id:'target',name:'Target',amount:'220',date:date(360)}]
   await store(a,'put',{data:goals,history:[]});await a.reload();await visit(a,'goals')
   const cells=await a.locator('tbody tr').filter({hasText:'Target'}).locator('td').allInnerTexts()
   assert.match(cells[4],/^10 /);assert.match(cells[1],/12 ماه/)
   await a.getByText(/افق نمودار.*12 ماه/).waitFor()
   assert.equal(await a.locator('svg.chart').first().getAttribute('aria-valuemax'),'12')
   await visit(a,'budget')
   await click(a,'افزودن تکرار')
   await a.locator('dialog input[name=category]').fill('Test')
   await a.locator('dialog input[name=amount]').fill('300')
   await a.locator('dialog input[name=hasEnd]').check()
   await submit(a)
   assert.equal((await store(a)).record.data.recurring[0].end,date(0))
   await visit(a,'wallet')
   await click(a,'افزودن کیف')
   await a.locator('dialog input[name=name]').fill('Test')
   await a.locator('dialog input[name=address]').fill('0x'+'1'.repeat(40))
   for(const bad of ['https://test.invalid/?key=test','https://test.invalid/secret','https://user:test@test.invalid']){
     await a.locator('dialog input[name=rpc]').fill(bad)
     await a.locator('dialog button[type=submit]').click()
     await a.locator('dialog [role=alert]:not(:empty)').waitFor()
     assert.equal((await store(a)).record.data.wallets.length,0)
   }
   await a.keyboard.press('Escape')
   console.log('PASS 12/13/23 | optional end saved, 10 per month and 12-month deadline and projection, rejected RPC forms')
   const missing=bookWithMissingRate(fresh(),acct)
   rate=null;await store(a,'put',{data:missing,history:[]});await a.goto(url+'#home');await a.reload()
   await a.locator('.hero .big').getByText('ناموجود').waitFor()
   assert.deepEqual(errors,[])
   console.log('PASS 14 | missing FX unavailable, no page errors or external requests')
 }catch(e){console.error(e,errors, (await a.locator('body').innerText()).slice(-450));process.exitCode=1}
 finally{await browser.close()}
}
function bookWithMissingRate(f,acct){f.accounts=[{...acct,ccy:'IRT'}];return f}
server.listen(0,'127.0.0.1',()=>run().finally(()=>server.close()))
