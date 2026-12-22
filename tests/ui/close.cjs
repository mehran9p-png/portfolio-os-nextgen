// Local-only integration test. All data endpoints below are synthetic.
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const http=require('node:http'),fs=require('node:fs'),path=require('node:path')
const {execFile}=require('node:child_process')
const root=process.cwd()
const server=http.createServer((req,res)=>{
 const relative=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html'
 const file=path.resolve(root,relative)
 if(!file.startsWith(root+path.sep)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile()){res.writeHead(404);res.end();return}
 res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json','.woff2':'font/woff2','.webp':'image/webp'})[path.extname(file)]||'application/octet-stream')
 if(relative==='data/market.json'){
   const updated=new Date().toISOString()
   return res.end(JSON.stringify({updated,quotes:{fx:{value:'100000',asOf:updated,source:'test',stale:false}},sources:{},history:[]}))
 }
 if(relative.startsWith('data/'))return res.end(relative==='data/news.json'?'[]':'{}')
 fs.createReadStream(file).pipe(res)
})
const click=(p,name)=>p.getByRole('button',{name,exact:true}).first().click()
const visit=async(p,id)=>{await p.evaluate(id=>location.hash=id,id);await p.locator('main[data-view='+id+']').waitFor()}
const pass='Synthetic-Only-842'
const extButton='پشتیبان‌گیری / بازیابی داده‌های تحلیلی (سناریوها و دفترچه)'
const download=async(p,name)=>{
 const event=p.waitForEvent('download')
 await click(p,name)
 const file=await (await event).path()
 const text=fs.readFileSync(file,'utf8')
 assert.doesNotMatch(text,/591732\.91|netUsd|Synthetic|accounts|scenarios|date,usd/)
 const env=JSON.parse(text)
 assert.equal(env.iter,600000)
 assert.equal(env.kdf,'PBKDF2-SHA256')
 return file
}
const state=p=>p.evaluate(async()=>{
 const {openDB,read}=await import('./js/services/db.js')
 const db=await openDB()
 try{return {core:(await read(db,'v3'))?.data,ext:await read(db,'nextgen-ext')}}
 finally{db.close()}
})
async function run(){
 const url='http://127.0.0.1:'+server.address().port+'/'
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM})
 const errors=[]
 async function installation(){
   const p=await browser.newPage({serviceWorkers:'block',reducedMotion:'reduce'})
   p.setDefaultTimeout(10000)
   p.on('pageerror',e=>errors.push(e.message))
   await p.route('**/*',r=>r.request().url().startsWith(url)?r.continue():(errors.push('external'),r.abort()))
   await p.goto(url)
   await p.locator('.hero').waitFor()
   return p
 }
 try{
   const p=await installation()
   await visit(p,'report')
   await p.locator('.screenfilter input').fill('absent-row')
   await p.evaluate(()=>window.dispatchEvent(new Event('beforeprint')))
   await p.emulateMedia({media:'print'})
   assert.equal(await p.locator('.printReport:visible').count(),1)
   assert.equal(await p.locator('.printSection:visible').count(),5)
   assert.equal(await p.locator('.printReport table:visible').count(),4)
   assert.ok(await p.locator('.printReport tbody tr:visible').count()>4)
   assert.deepEqual(await p.evaluate(()=>Array.from(document.querySelectorAll('body *'))
     .filter(e=>!e.closest('.printReport')&&e.getClientRects().length&&Array.from(e.childNodes)
       .some(n=>n.nodeType===3&&n.textContent.trim())).map(e=>e.tagName)),[])
   const pdf=await p.pdf({format:'A4'})
   assert.ok(pdf.length>5000)
   await p.emulateMedia({media:'screen'})
   await p.evaluate(()=>window.dispatchEvent(new Event('afterprint')))
   assert.equal(await p.locator('.printReport tbody tr:visible').count(),0)
   console.log('PASS only five report sections in print, restored filter after PDF')
   await visit(p,'home')
   await click(p,'شروع شخصی')
   await p.getByText('شروع ثبت دارایی‌ها').waitFor()
   assert.equal(await p.locator('.attentionItem.placeholder').count(),3)
   await p.evaluate(async()=>{
     const {openDB,writeState,readState}=await import('./js/services/db.js')
     const {fresh}=await import('./js/core/finance.js')
     const {saveWorkspace,normalizeWorkspace}=await import('./js/services/workspace.js')
     const db=await openDB(),f=fresh()
     f.accounts=[{id:'cash',ccy:'USD',kind:'cash',initial:'591732.91',name:'Synthetic',start:new Date().toISOString().slice(0,10)}]
     f.settings.unit='USD'
     Object.assign(f.params,{stop:'100',reserve:'0'})
     await writeState(db,await readState(db),{data:f,history:[]})
     await saveWorkspace(db,normalizeWorkspace({goalPlans:{g:{monthly:'75'}},decisions:[{id:'a',title:'Synthetic',snapshot:{netUsd:'591732.91'}}],
       scenarios:[{id:'x',name:'Synthetic'}],rebalanceAssumptions:{taxPct:'2.3'}}))
     db.close()
   })
   await p.reload()
   await p.locator('.hero').waitFor()
   assert.equal(await p.locator('.priorities').count(),1)
   assert.equal(await p.locator('.attentionItem').count(),3)
   assert.equal(await p.locator('.attentionItem:not(.placeholder)').count(),2)
   assert.equal(await p.locator('.placeholder').innerText(),'مورد دیگری نیست')
   assert.equal(await p.locator('.placeholder button,.strip,.breakdown .badge.warn').count(),0)
   assert.equal(await p.getByText('وضعیت سلامت سبد').count(),0)
   console.log('PASS empty and two-candidate home, three slots and no duplicate attention layer')
   const original=await state(p)
   await visit(p,'settings')
   const input=p.locator('input[name=password]').first()
   assert.equal(await input.evaluate(e=>e.checkValidity()),false)
   await input.fill(pass)
   const core=await download(p,'دریافت JSON')
   await click(p,extButton)
   await p.locator('dialog input[name=wsPassword]').fill(pass)
   const ext=await download(p,'دریافت تحلیل‌های رمزدار')
   const q=await installation()
   await click(q,'شروع شخصی')
   await q.getByText('شروع ثبت دارایی‌ها').waitFor()
   await visit(q,'settings')
   const restore=async file=>{
     await q.getByLabel('فایل JSON',{exact:true}).setInputFiles(file)
     await q.getByLabel('رمز فایل',{exact:true}).fill(pass)
     await click(q,'بازیابی و جایگزینی')
     await click(q,'تأیید جایگزینی')
     await q.locator('dialog').waitFor({state:'hidden'})
   }
   await restore(core)
   assert.deepEqual((await state(q)).core,original.core)
   await click(q,extButton)
   for(const secret of [pass+'x',pass]){
     await q.locator('[name=wsfile]').setInputFiles(ext)
     await q.locator('[name=wsSecret]').fill(secret)
     await click(q,'بازیابی داده‌های تحلیلی')
     if(secret!==pass){
       await q.locator('dialog [role=alert]:not(:empty)').waitFor()
       assert.equal((await state(q)).ext,undefined)
     }
   }
   await click(q,'تأیید جایگزینی تحلیل‌ها')
   await q.locator('dialog').waitFor({state:'hidden'})
   assert.deepEqual(await state(q),original)
   const legacyRoot=path.resolve(process.env.PORTFOLIO_330||root)
   const load=rel=>import(require('node:url').pathToFileURL(path.join(legacyRoot,rel)).href)
   const {fresh}=await load('js/core/finance.js')
   const {encrypt}=await load('js/services/crypto.js')
   const old=await encrypt(fresh(),pass)
   await restore({name:'3.3.0.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(old))})
   await q.reload()
   await q.locator('main').waitFor()
   assert.deepEqual((await state(q)).core.accounts,[])
   assert.deepEqual((await state(q)).ext,original.ext)
   console.log('PASS fresh IndexedDB restore of both encrypted files, wrong password rejected and legacy restore preserves analytics')
   await p.keyboard.press('Escape')
   for(const [route,name] of [['ledger','ledger.csv'],['report','report.csv']]){
     await visit(p,route)
     await click(p,'خروجی CSV رمزدار')
     await p.locator('dialog [name=secret]').fill(pass)
     const file=await download(p,'ذخیرهٔ رمزدار')
     const {decrypt}=await import('../../js/services/crypto.js')
     assert.equal((await decrypt(JSON.parse(fs.readFileSync(file,'utf8')),pass)).name,name)
     if(route==='ledger'){
       await p.locator('input[type=file]').setInputFiles(file)
       await p.locator('dialog [name=secret]').fill(pass)
       await click(p,'باز کردن دفتر')
       await p.getByText('نگاشت ستون‌ها',{exact:true}).waitFor()
     }
   }
   assert.deepEqual(errors,[])
   console.log('PASS encrypted ledger and report exports')
   // Mount the real source form with an unpriced row (an ordinary profile
   // always has a positive fallback quote, so inject just the missing feed).
   const fixed=await q.evaluate(async()=>{
     const {sources}=await import('./js/views/control.js')
     const {fresh}=await import('./js/core/finance.js')
     const {value}=await import('./js/core/books.js')
     const f=fresh(),p={fx:'100000'},day='2026-01-01'
     f.assets.push({id:'GOLD18',name:'طلای ۱۸',kind:'gold',ccy:'IRT',start:day,qty:'2',avg:'0',fee:'0'})
     const c={f,p,v:value(f,p,day),oldQuotes:[],market:{sources:{}},save:async fn=>fn(f),status:()=>''}
     const formRoot=sources(c)
     document.querySelector('main').replaceChildren(formRoot)
     Array.from(formRoot.querySelectorAll('button')).find(b=>b.textContent==='ثبت قیمت دستی').click()
     const id=formRoot.querySelector('[name=id]')
     id.form.elements.value.value='5000000'
     id.form.requestSubmit()
     return [id.value,f.manual[id.value].value]
   })
   assert.deepEqual(fixed,['GOLD18','5000000'])
   assert.deepEqual(errors,[])
   console.log('PASS Persian gold one-click form uses GOLD18')
 }finally{await browser.close()}
 const {stdout}=await require('node:util').promisify(execFile)(process.execPath,['tests/ui/dashboard.cjs',url])
 console.log(stdout.trim())
}
server.listen(0,'127.0.0.1',()=>run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.close()))
