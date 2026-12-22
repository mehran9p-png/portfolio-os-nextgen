const prefix='portfolio-'+self.registration.scope+'-'
const name=prefix+'33d424f98a2922f6'
const shell=["./index.html","./manifest.webmanifest","./demo.json","./assets/art/books.webp","./assets/art/empty.webp","./assets/art/hero.webp","./assets/art/markets.webp","./assets/art/planning.webp","./assets/art/search.webp","./assets/art/texture.webp","./assets/art/wallets.webp","./assets/art/wealth.webp","./assets/fonts/.gitkeep","./assets/fonts/OFL.txt","./assets/fonts/Vazirmatn.woff2","./assets/icons/app.svg","./assets/icons/sprite.svg","./config/asset_keywords.json","./config/assets.json","./config/chains.json","./config/indexer.json","./config/news_sources.json","./config/rpc.json","./config/token_overrides.json","./config/years.json","./css/app.css","./css/fonts.css","./css/tokens.css","./css/wealth.css","./js/app.js","./js/core/books.js","./js/core/custody.js","./js/core/decimal.js","./js/core/finance.js","./js/core/ledger.js","./js/core/legs.js","./js/core/plan.js","./js/core/returns.js","./js/core/shape.js","./js/core/user.js","./js/core/wallet.js","./js/i18n/fa.js","./js/risk-worker.js","./js/services/analytics.js","./js/services/crypto.js","./js/services/db.js","./js/services/goals.js","./js/services/intelligence.js","./js/services/market.js","./js/services/networks.js","./js/services/notifications.js","./js/services/profile.js","./js/services/protocols/index.js","./js/services/quality.js","./js/services/risk.js","./js/services/routescan.js","./js/services/rpc.js","./js/services/sample.js","./js/services/scenarios.js","./js/services/update.js","./js/services/valuation.js","./js/services/wallet.js","./js/services/workspace.js","./js/ui/chart.js","./js/ui/dom.js","./js/ui/financial.js","./js/ui/studio.js","./js/views/books.js","./js/views/control.js","./js/views/markets.js","./js/views/planning.js","./js/views/wealth.js"]
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(name)
  await cache.addAll(['./',...shell].map(path=>new Request(path,{cache:'reload'})))
  const years=await (await cache.match('./config/years.json')).json()
  await Promise.allSettled(['market','prices','meta','signals','news','briefing',...years.slice(-1).map(y=>'history/'+y)]
    .map(key=>cache.add('./data/'+key+'.json')))
})()))
self.addEventListener('message',e=>{if(e.data==='update')self.skipWaiting()})
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys()) if(key.startsWith(prefix)&&key!==name) await caches.delete(key)
  await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
  const request=event.request
  if(request.method!=='GET'||!request.url.startsWith(self.registration.scope))return
  const path=request.url.slice(self.registration.scope.length).split('?')[0]
  if(path==='watch.enc')return
  const data=path.startsWith('data/')&&path.endsWith('.json')
  const update=async cache=>{
    const response=await fetch(request,{cache:'no-cache'})
    if(response.ok) await cache.put(request,response.clone())
    return response
  }
  const cache=caches.open(name)
  const fresh=data?cache.then(update):null
  if(data) event.waitUntil(fresh.catch(()=>{}))
  // Network first for public JSON. A page refresh receives the refreshed response itself.
  event.respondWith(cache.then(async c=>{
    if(!data)return (await c.match(request))??update(c)
    try{
      const r=await fresh
      if(r.ok)return r
      return (await c.match(request))??r
    }catch{
      return (await c.match(request))??Response.error()
    }
  }))
})
