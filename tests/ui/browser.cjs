const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const http=require('node:http'), fs=require('node:fs'),path=require('node:path')
const root=path.resolve(process.argv[2]||'.')
const out=path.resolve(process.argv[3]||'ui-shots')
fs.mkdirSync(out,{recursive:true})
const server=http.createServer((req,res)=>{
 const file=path.resolve(root,req.url.slice(5)||'index.html')
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||fs.statSync(file).isDirectory()){res.writeHead(404);res.end();return}
 res.setHeader('content-type',({'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json','.woff2':'font/woff2','.webp':'image/webp'})[path.extname(file)]||'application/octet-stream')
 if(req.url==='/app/data/market.json'){
   const asOf=new Date().toISOString(),q=value=>({value,asOf,source:'synthetic',stale:false})
   return res.end(JSON.stringify({quotes:{fx:q('100000')},sources:{},history:[],updated:asOf,tehran:{'فولاد':{...q('525'),previous:'500'}}}))
 }
 if(req.url==='/app/data/news.json')return res.end('[]')
 if(req.url==='/app/data/briefing.json')return res.end('{"bullets":[]}')
 if(req.url.startsWith('/app/data/'))return res.end('{}')
 fs.createReadStream(file).pipe(res)
})
async function run(){
 const browser=await chromium.launch({...(process.env.CHROMIUM?{executablePath:process.env.CHROMIUM}:{channel:process.env.TEST_CHANNEL||'msedge'}),headless:true,args:['--disable-gpu','--disable-software-rasterizer']})
 const errors=[]
 let step='initial'
 try{
 const ctx=await browser.newContext({viewport:{width:1366,height:960},reducedMotion:'reduce'})
 const page=await ctx.newPage()
 page.setDefaultTimeout(14000)
 page.on('pageerror',e=>errors.push(e.stack))
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
 ctx.on('request',req=>{if(!req.url().startsWith('http://127.0.0.1:')&&!req.url().startsWith('edge://'))errors.push('external '+req.url().slice(0,75))})
 ctx.on('response',resp=>{if(resp.status()>=400)errors.push(resp.url())})
 const url='http://127.0.0.1:'+server.address().port+'/app/'
 await page.goto(url)
 await page.locator('.hero').waitFor()
 const click=async title=>page.getByRole('button',{name:title,exact:true}).first().click()
 const visit=async id=>{await page.evaluate(id=>location.hash=id,id);await page.locator('main[data-view="'+id+'"]').waitFor()}
 const shot=async label=>page.screenshot({path:path.join(out,label+'.png')})
 await page.waitForFunction(()=>navigator.serviceWorker.controller!=null)
 for(const width of [1366,320,340,390,768,1024]){
   await page.setViewportSize({width,height:960})
   for(const theme of ['dark','light']){
     if(await page.locator('html').getAttribute('data-theme')!==theme)await click('تغییر پوسته')
     await page.locator('html[data-theme='+theme+']').waitFor()
     for(const id of ['home','accounts','ledger','balance','wallet','activity','markets','news','settings','sources','risk','goals','report','bell','budget','loans','treasury','opportunities','stocks']){
       step=[id,width,theme].join('-')
       await visit(id)
       await page.locator('.skeleton').first().waitFor({state:'detached'})
       await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))})
       const checks=await page.evaluate(()=>{
         const issues=[]
         const fonts=[...document.fonts].filter(f=>f.family==='Vazirmatn')
         if(fonts.length!==1||fonts[0].status!=='loaded'||!document.fonts.check('700 18px Vazirmatn','پرتفوی'))issues.push('font')
         if(document.documentElement.scrollWidth>innerWidth)issues.push('page overflow')
         if(!document.querySelector('main .panel')&&!document.querySelector('main .empty'))issues.push('blank')
         for(const el of document.querySelectorAll('svg.chart')){
           if(!el.querySelector('text')||!el.getAttribute('aria-describedby'))issues.push('axes')
         }
         for(const el of document.querySelectorAll('bdi.amount')){
           if(el.clientWidth&&el.scrollWidth>el.clientWidth+2)issues.push('clipped amount')
         }
         return [...new Set(issues)]
       })
       if(checks.length)errors.push(step+' '+checks.join())
       if(id==='home'){
         await page.locator('.heroArt').evaluate(el=>el.decode())
         await shot(step)
         const chart=page.locator('.chart').first()
         await chart.focus()
         await page.keyboard.press('Home')
         assert.equal(await chart.getAttribute('aria-valuenow'),'0')
         await page.keyboard.press('ArrowRight')
         assert.equal(await chart.getAttribute('aria-valuenow'),'1')
         await page.locator('.key').first().click()
         assert.equal(await page.locator('.key').first().getAttribute('aria-pressed'),'false')
         await click('1Y')
         assert.ok(+await page.locator('.big bdi').getAttribute('data-value')>1000)
       }
       if(['wallet','stocks','settings','budget'].includes(id)&&[340,1366].includes(width))await shot(step)
       if(id==='balance')await page.locator('tbody').first().waitFor()
       if(id==='loans'&&width===1366){await click('بعدی');await click('قبلی')}
       if(id==='accounts'&&width===340){await page.locator('input[type=search]').first().fill('آزمایش فیلتر');await page.locator('.tablebox .empty:visible').first().waitFor()}
       if(id==='markets')await click('30D')
       if(id==='news')await click('برای سبد من')
     }
   }
 }
 step='preferences'
 await visit('home')
 await page.reload()
 await page.locator('html[data-theme=light] .hero').waitFor()
 await page.getByLabel('واحد',{exact:true}).first().selectOption('USDT')
 await page.locator('.big').getByText(/تتر/).waitFor()
 await visit('settings')
 await page.locator('select[name=digits]').selectOption('latin')
 await click('ذخیره')
 await visit('home')
 assert.ok(/[0-9]/.test(await page.locator('.big').innerText()))
 await click('شروع شخصی')
 await page.getByRole('button',{name:'نمایش نمونه',exact:true}).waitFor()
 step='personal profile'
 await visit('stocks')
 await click('افزودن نماد')
 await page.getByLabel('فهرست بورس',{exact:true}).selectOption('فولاد')
 assert.ok(Number(await page.locator('dialog input[name=price]').inputValue())>0)
 const fill=async(k,v)=>page.locator('dialog input[name='+k+']').fill(v)
 const submit=async()=>{await page.locator('dialog button[type=submit]').click();await page.locator('dialog').waitFor({state:'hidden'})}
 await fill('qty','۱۰۰');await fill('avg','۵۲۵');await submit()
 await visit('accounts');await click('افزودن حساب')
 await fill('name','آزمایش');await fill('initial','۱۲۳۴۵۶');await submit()
 await visit('ledger');await click('ثبت رویداد');await fill('qty','۱۲۳');await submit()
 await visit('loans');await click('افزودن وام')
 await fill('name','نمونه');await fill('amount','۱۲۰۰۰۰۰');await submit()
 await visit('settings')
 const secret='Synthetic-test-42'
 await page.locator('input[name=password]').first().fill(secret)
 const pending=page.waitForEvent('download')
 await click('دریافت JSON')
 const backup=await (await pending).path()
 const dryRun=page.getByLabel('فایل پشتیبان برای آزمون',{exact:true})
 await dryRun.setInputFiles(backup)
 await dryRun.locator('xpath=ancestor::form').locator('[name=password]').fill(secret)
 await click('آزمون فایل پشتیبان')
 await page.getByText(/آزمون موفق/).waitFor()
 assert.equal(await dryRun.inputValue(),'')
 await page.getByLabel('فایل JSON',{exact:true}).setInputFiles(backup)
 await page.getByLabel('رمز فایل',{exact:true}).fill(secret)
 await click('بازیابی و جایگزینی')
 await page.getByRole('dialog',{name:'تأیید جایگزینی'}).waitFor()
 await click('تأیید جایگزینی')
 await page.locator('dialog').waitFor({state:'hidden'})
 await page.getByLabel('فایل JSON',{exact:true}).evaluate(el=>new Promise(resolve=>{if(!el.files.length)return resolve();const o=new MutationObserver(()=>{if(!el.isConnected){o.disconnect();resolve()}});o.observe(document.body,{childList:true,subtree:true});setTimeout(resolve,3000)}))
 assert.equal(await page.getByLabel('فایل JSON',{exact:true}).inputValue(),'')
 await visit('ledger')
 await ctx.setOffline(true);await page.reload();await page.locator('tbody').first().waitFor()
 await click('واگرد')
 await click('نمایش نمونه')
 await page.locator('.hero').waitFor()
 if(errors.length)throw Error('browser issues')
 console.log('PASS 19 routes × 6 widths × 2 themes, local font, charts, layout, profile, account, stock, event, loan, backup, offline reload, undo')
 console.log('PASS no external requests or browser errors')
 }catch(e){console.error(step,errors.slice(0,12),String(e).slice(0,650));process.exitCode=1}finally{await browser.close()}
}
server.listen(0,'127.0.0.1',()=>run().finally(()=>server.close()))
