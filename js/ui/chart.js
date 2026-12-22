import {h,svg,n,empty,button,when,isPrivate} from './dom.js'
import {dec,ratio,sum} from '../core/decimal.js'

let instance=0
const titles={usd:'دلار',irt:'تومان',net:'خالص واریز',delta:'جریان خالص',low:'محافظه‌کار',mid:'میانه',high:'خوش‌بینانه',idle:'پول راکد',real:'هدف تورمی',value:'ارزش',base:'پایه',p10:'صدک ده',p50:'میانه',p90:'صدک نود'}
const colors=['var(--accent)','var(--s1)','var(--s2)','var(--s3)','var(--s5)']
function text(x,y,value,anchor='middle'){
 const el=svg('text',{x,y,'text-anchor':anchor,fill:'var(--muted)','font-size':11.5})
 el.textContent=value
 return el
}
function axis(v){
 if(isPrivate())return '••••'
 const a=v<0n?-v:v
 for(const [k,s] of [[1000000000000n,'T'],[1000000000n,'B'],[1000000n,'M'],[1000n,'K']])
   if(a>=dec('1')*k)return n(v/k,2)+s
 return n(v,a<dec('1')?5:2)
}
function date(d){
 if(/^\d{4}-\d\d-\d\d/.test(d))return when(d)
 return String(d).replace(/\d+/g,x=>[...x].map(c=>n(c,0)).join(''))
}
// Each cubic stays in the vertical interval of its endpoints. No interpolation over missing data.
export function pathFor(coords){
 let previous=null,path=''
 for(const p of coords){
   if(!p){previous=null;continue}
   if(!previous)path+='M'+p.join(',')
   else{
     const [a,b]=previous,[x,y]=p,mid=(x+a)/2
     path+='C'+[mid,b,mid,y,x,y].join(',')
   }
   previous=p
 }
 return path
}
export function spark(rows){
 const vals=rows.filter(r=>r.value!=null).map(r=>dec(r.value))
 if(vals.length<2)return '—'
 const low=vals.reduce((a,b)=>a<b?a:b),high=vals.reduce((a,b)=>a>b?a:b)
 const g=svg('svg',{class:'spark amount',viewBox:'0 0 96 32',role:'img','aria-label':isPrivate()?'روند مخفی':'روند از '+n(vals[0])+' تا '+n(vals.at(-1))})
 const points=rows.map((r,i)=>r.value==null?null:[2+92*i/(rows.length-1),high===low?16:29-ratio(dec(r.value)-low,high-low)*26])
 g.append(svg('path',{d:pathFor(points),fill:'none',stroke:vals.at(-1)>=vals[0]?'var(--gain)':'var(--loss)','stroke-width':1.9,'stroke-linecap':'round'}))
 return g
}
export function chart(series,keys=['value'],mini=false,mode='line'){
 if(mini)return spark(series)
 if(series.filter(r=>keys.some(k=>r[k]!=null)).length<2)return empty('برای رسم نمودار، دست‌کم دو نقطهٔ دارای قیمت در این بازه لازم است.')
 const id='plot'+(++instance),visible=new Set(keys)
 const box=h('div','graph amount'),legend=h('div','keylist'),info=h('output','readout'),frame=h('div','plotbox')
 const g=svg('svg',{class:'chart',role:'slider',tabindex:'0','aria-label':'نمودار تعاملی؛ با کلیدهای چپ و راست حرکت کنید.',
   'aria-valuemin':0,'aria-valuemax':series.length-1,'aria-describedby':id+'info'})
 info.id=id+'info';frame.append(g);box.append(legend,frame,info)
 let focus=series.length-1,move=()=>{},pointer=()=>{}
 keys.forEach((key,i)=>{
   const dot=svg('svg',{width:9,height:9,'aria-hidden':true})
   dot.append(svg('rect',{x:1,y:1,width:7,height:7,rx:4,fill:colors[i]}))
   const control=button([dot,titles[key]??key],()=>{
     if(visible.has(key)&&visible.size===1)return
     if(visible.has(key))visible.delete(key);else visible.add(key)
     control.setAttribute('aria-pressed',String(visible.has(key)))
     draw()
   },'key')
   control.setAttribute('aria-pressed','true');legend.append(control)
 })
 function draw(){
  const W=Math.max(240,Math.floor(frame.clientWidth||480)),H=W<420?228:252
  const values=series.flatMap(r=>[...visible].filter(k=>r[k]!=null).map(k=>dec(r[k])))
  if(!values.length){g.replaceChildren(text(W/2,H/2,'دادهٔ کافی نیست'));return}
  const bars=mode==='bars'||keys[0]==='delta'
  if(bars)values.push(0n)
  let lo=values.reduce((a,b)=>a<b?a:b),hi=values.reduce((a,b)=>a>b?a:b)
  if(lo===hi){const pad=(hi<0n?-hi:hi)/10n||1n;lo-=pad;hi+=pad}
  const L=54,R=W-12,T=16,B=H-32,step=(R-L)/(series.length-(bars?0:1))
  const x=i=>L+(i+(bars?.5:0))*step,y=v=>B-ratio(dec(v)-lo,hi-lo)*(B-T)
  g.setAttribute('viewBox','0 0 '+W+' '+H);g.replaceChildren()
  const defs=svg('defs');g.append(defs)
  for(let i=0;i<5;i++){
    const v=lo+(hi-lo)*BigInt(i)/4n,py=B-(B-T)*i/4
    g.append(svg('line',{x1:L,x2:R,y1:py,y2:py,stroke:'var(--line)','stroke-dasharray':i===0?'none':'2 4'}),text(L-8,py+4,axis(v),'end'))
  }
  const ticks=Math.min(series.length,W<410?2:W<580?3:5)
  for(let j=0;j<ticks;j++){
    const i=Math.round((series.length-1)*j/(ticks-1))
    g.append(text(j===0?L:j===ticks-1?R:x(i),H-8,date(series[i].date),!j?'start':j===ticks-1?'end':'middle'))
  }
  for(const [k,key] of keys.entries()){
   if(!visible.has(key))continue
   const color=colors[k],coords=series.map((r,i)=>r[key]==null?null:[x(i),y(r[key])])
   if(bars){
     coords.forEach((p,i)=>{
       if(p)g.append(svg('rect',{x:p[0]-step*.3,y:Math.min(y(0n),p[1]),width:step*.6,height:Math.abs(p[1]-y(0n)),rx:Math.min(4,step*.16),fill:dec(series[i][key])<0n?'var(--loss)':'var(--gain)'}))
     })
     continue
   }
   const gradient=svg('linearGradient',{id:id+k,x1:0,x2:0,y1:0,y2:1})
   gradient.append(svg('stop',{offset:'0%','stop-color':color,'stop-opacity':.18}),svg('stop',{offset:'100%','stop-color':color,'stop-opacity':.0}))
   defs.append(gradient)
   let seg=[]
   for(const p of [...coords,null]){
     if(p)seg.push(p)
     else if(seg.length){
       if(seg.length===1)g.append(svg('circle',{cx:seg[0][0],cy:seg[0][1],r:3,fill:color}))
       else g.append(svg('path',{d:pathFor(seg)+'L'+seg.at(-1)[0]+','+B+'L'+seg[0][0]+','+B+'Z',fill:'url(#'+id+k+')'}))
       seg=[]
     }
   }
   g.append(svg('path',{d:pathFor(coords),fill:'none',stroke:color,'stroke-width':2.1,'stroke-linecap':'round'}))
   const valid=coords.filter(Boolean).sort((a,b)=>a[1]-b[1])
   if(valid.length)for(const [p,label] of [[valid[0],'بیشینه'],[valid.at(-1),'کمینه']]){
     const dot=svg('circle',{cx:p[0],cy:p[1],r:3.6,fill:'var(--surface)',stroke:color,'stroke-width':1.8})
     const title=svg('title');title.textContent=label+' '+titles[key];dot.append(title);g.append(dot)
   }
  }
  const cross=svg('g');g.append(cross)
  move=index=>{
    focus=Math.min(series.length-1,Math.max(0,index))
    const row=series[focus],label=date(row.date)
    cross.replaceChildren(svg('line',{x1:x(focus),x2:x(focus),y1:T,y2:B,stroke:'var(--muted)','stroke-dasharray':'2 3'}))
    info.replaceChildren(h('strong','',label))
    const tip=[label]
    keys.forEach((key,i)=>{
     if(!visible.has(key))return
     const value=row[key],str=(titles[key]??key)+' '+(isPrivate()?'••••':n(value,3))
     tip.push(str);info.append(h('span','series'+i,str))
     if(value!=null)cross.append(svg('circle',{cx:x(focus),cy:y(value),r:4,stroke:'var(--surface)','stroke-width':2,fill:colors[i]}))
    })
    g.setAttribute('aria-valuenow',focus);g.setAttribute('aria-valuetext',tip.join('، '))
    if(box.classList.contains('tracking')){
      const w=Math.min(W-8,Math.max(148,Math.max(...tip.map(s=>s.length))*8+28)),height=tip.length*21+14
      const left=x(focus)>W/2?Math.max(3,x(focus)-w-12):Math.min(W-w-3,x(focus)+12)
      cross.append(svg('rect',{x:left,y:T,width:w,height,rx:8,fill:'var(--surface)',stroke:'var(--line-strong)'}))
      tip.forEach((s,j)=>{const a=text(left+w/2,T+20+j*21,s);a.setAttribute('fill','var(--text)');cross.append(a)})
    }
  }
  pointer=e=>{
   const rect=g.getBoundingClientRect()
   box.classList.add('tracking');move(Math.round(((e.clientX-rect.left)*W/rect.width-L)/step-(bars?.5:0)))
  }
  move(focus)
 }
 g.onpointerdown=e=>pointer(e)
 g.onpointermove=e=>pointer(e)
 g.onpointerleave=()=>{box.classList.remove('tracking');move(focus)}
 g.onkeydown=e=>{
  const index={ArrowLeft:focus-1,ArrowRight:focus+1,Home:0,End:series.length-1}[e.key]
  if(index!=null){e.preventDefault();move(index)}
 }
 const obs=new ResizeObserver(()=>{if(!box.isConnected){obs.disconnect();return}draw()})
 obs.observe(frame)
 return box
}
export function ring(parts,center,caption){
 const shown=isPrivate()?'••••':center
 const g=svg('svg',{viewBox:'0 0 180 180',class:'ring amount',role:'img','aria-label':isPrivate()?caption:caption+' '+center})
 const arc=(r,attrs)=>svg('circle',{cx:90,cy:90,r,fill:'none','stroke-width':20,transform:'rotate(-90 90 90)',...attrs})
 g.append(arc(74,{stroke:'var(--line)'}))
 let offset=0
 for(const [i,p] of parts.entries()){
   const length=Math.max(0,Math.min(100-offset,p.percent))
   if(length>0)g.append(arc(74,{pathLength:100,stroke:p.color,'stroke-dasharray':Math.max(0,length-(parts.length>1?.75:0))+' 100','stroke-dashoffset':-offset,class:'arc'}))
   offset+=length
 }
 const a=text(90,91,shown);a.setAttribute('class','ringvalue')
 g.append(a,text(90,114,caption));return g
}
