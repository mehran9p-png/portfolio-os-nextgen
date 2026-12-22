import fa from '../i18n/fa.js'

import {h,panel,grid,between,table,num,pct,select,pills,row,when,empty,n,button} from '../ui/dom.js'
import {spark} from '../ui/chart.js'
import {peers} from '../core/returns.js'
import {matches} from '../core/user.js'
function link(url,title){
 if(!/^https?:/.test(url))return title
 const a=h('a','',title);a.href=url;a.rel='noreferrer';a.target='_blank';return a
}
function briefing(c){return panel(12,'خبرهای منتخب',c.market.briefing.bullets.map(r=>h('p','item',link(r.urls[0]??'',r.text))))}
export function markets(c) {
  const box=h('div'),controls=h('div')
  let period='7D',kind='',ccy=c.denom==='IRT'?'IRT':'USD'
  function render() {
    controls.replaceChildren(between(pills(['1D','7D','30D','90D','YTD','1Y'],period,async v=>{
      period=v;await c.extend(v==='1Y'?366:v==='YTD'?new Date().getUTCMonth()*31+31:parseInt(v));render()
    }),row(select([['',fa.t106],['crypto',fa.t107],['gold',fa.t108],['stable',fa.t109]],kind,
      v=>{kind=v;render()},fa.t110),pills(['USD','IRT'],ccy,v=>{ccy=v;render()}))))
    const rows=peers(c.market.history,c.points,period,ccy)
    for(const id of [...c.ids,'portfolio'])if(!rows.some(r=>r.id===id))rows.push({id,spark:[],change:null})
    const name=id=>id==='portfolio'?fa.t111:id
    const list=rows.filter(r=>!kind||r.id==='portfolio'||c.config.assets[r.id]?.class===kind)
    box.replaceChildren(h('div','actions',fa.t112,list.filter(r=>r.change!=null).slice(0,3).map(r=>
      row(name(r.id),pct(r.change*100n)))),table([fa.t113,fa.t30,fa.t114,fa.t33],list.map(r=>[
        r.rank?n(String(r.rank)):'—',name(r.id),pct(r.change==null?null:r.change*100n),spark(r.spark)])))
  }
  render()
  return grid(panel(12,fa.t115,controls,box))
}
export function news(c) {
  const items=c.market.news,out=h('div'),controls=h('div')
  let mine=false,asset='',source='',lang=''
  const opts=(k,name)=>[['',name],...new Set(items.map(i=>i[k]))]
  const mood={'auto:neutral':fa.t116,'auto:positive':fa.t117,'auto:negative':fa.t118}
  function render() {
    controls.replaceChildren(h('div','actions',
      button(fa.t119,()=>{mine=true;render()},mine?'active':'flat'),
      button(fa.t120,()=>{mine=false;render()},mine?'flat':'active'),
      select([['',fa.t121],...new Set(items.flatMap(i=>i.assets))],asset,v=>{asset=v;render()},fa.t30),
      select(opts('source',fa.t122),source,v=>{source=v;render()},fa.t123),
      select(opts('lang',fa.t124),lang,v=>{lang=v;render()},fa.t125)))
    const list=items.filter(i=>(!mine||matches(i,c.held))&&(!asset||i.assets.includes(asset))&&
      (!source||i.source===source)&&(!lang||i.lang===lang))
    out.replaceChildren(...(list.length?list.map(i=>{
      const title=h('h3','',link(i.url,i.title));title.dir='auto'
      const snippet=h('p','muted',i.snippet);snippet.dir='auto'
      return h('article','item',row(h('small','',i.source),when(i.ts),i.assets.join(' · ')),title,snippet,
        h('small','',fa.t126,mood[i.sentiment],' · ',fa.t127,n(String(i.score))))
    }):[empty(fa.t128)]))
  }
  render()
  const b=briefing(c);b.className='panel'
  return grid(b,panel(12,fa.t129,controls,out))
}
