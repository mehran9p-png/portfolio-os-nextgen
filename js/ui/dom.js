import fa from '../i18n/fa.js'

import {dec,fmt,digits} from '../core/decimal.js'
let locale='fa-IR',calendar='persian',privateMode=false
export const isPrivate=()=>privateMode
export function preferences(settings) {
  locale=settings.digits==='latin'?'en-US':'fa-IR'
  calendar=settings.calendar??'persian'
  privateMode=!!settings.private
  document.documentElement.dataset.theme=settings.theme
  document.body.classList.toggle('private',privateMode)
}
export function h(tag,cls='',...kids) {
  const e=document.createElement(tag)
  if(cls)e.className=cls
  for(const kid of kids.flat(Infinity)) {
    if(kid==null||kid===false) continue
    if(kid instanceof Node)e.append(kid)
    else {const span=document.createElement('span');span.textContent=String(kid);e.append(span)}
  }
  return e
}
export const row=(...kids)=>h('div','row',...kids)
export const stack=(...kids)=>h('div','stack',...kids)
export const between=(...kids)=>h('div','between',...kids)
export const panel=(size,title,...kids)=>h('section','panel s'+size,title?h('h2','',title):null,...kids)
export const grid=(...kids)=>h('div','grid',...kids)
export function empty(text=fa.t0,name='empty'){
 const img=h('img');img.width=88;img.height=88;img.loading='lazy';img.alt=name==='search'?'ذره‌بین':'سینی خالی';img.src='./assets/art/'+name+'.webp'
 return h('div','empty',img,h('p','',text))
}
export const tone=v=>v==null||v===0n?'muted':v>0n?'gain':'loss'
export function n(value,precision=2) {
  if(value==null)return '—'
  const v=dec(value),magnitude=v<0n?-v:v
  if(magnitude&&magnitude<dec('1')){
    const leading=18-String(magnitude).length
    precision=Math.min(18,Math.max(precision,leading+3))
  }
  const scale=10n**BigInt(18-precision)
  const rounded=(v+(v<0n?-1n:1n)*scale/2n)/scale*scale
  const [whole,fraction]=fmt(rounded<0n?-rounded:rounded).split('.')
  const digits=new Intl.NumberFormat(locale,{useGrouping:false})
  return (rounded<0n?'−':'')+new Intl.NumberFormat(locale).format(BigInt(whole))+
    (fraction?(locale==='fa-IR'?fa.t1:'.')+[...fraction].map(d=>digits.format(+d)).join(''):'')
}
export const num=(v,suffix='',precision=2,cls='')=>{
  if(privateMode&&v!=null){
    return h('bdi','amount '+cls,'••••')
  }
  const e=h('bdi','amount '+cls,v==null?'ناموجود':n(v,precision))
  if(v!=null&&suffix)e.append(' ',h('span','unit',suffix))
  if(e.textContent.length>=18)e.classList.add('long')
  if(v!=null){e.dataset.value=fmt(v);e.title=fmt(v)}
  return e
}
export const pct=(v,cls=tone(v))=>num(v,'% ',2,cls)
export const when=ts=>ts?new Intl.DateTimeFormat(locale,{calendar,year:'numeric',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(ts)):'—'
export const today=()=>new Date().toISOString().slice(0,10)
export function svg(tag,attrs={}) {
  const e=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v)
  return e
}
export function icon(name) {
  const e=svg('svg',{class:'icon','aria-hidden':'true'})
  e.append(svg('use',{href:'./assets/icons/sprite.svg#'+name}))
  return e
}
let timer
export function toast(...content) {
  const box=document.querySelector('#toast')
  box.replaceChildren(row(...content))
  clearTimeout(timer)
  timer=setTimeout(()=>box.replaceChildren(),6500)
}
export const invalid=fa.t2
export function button(label,fn,cls='',symbol) {
  const b=h('button',cls,symbol?icon(symbol):null,label)
  b.type='button'
  b.onclick=async()=>{
    if(b.getAttribute('aria-busy')==='true')return
    try{
      const result=fn(b)
      if(result?.then){b.setAttribute('aria-busy','true');await result}
    }catch{toast(invalid)}
    finally{b.removeAttribute('aria-busy')}
  }
  return b
}
export function tool(text,symbol,fn,cls='flat') {
  const el=button(null,fn,cls,symbol)
  el.title=text; el.setAttribute('aria-label',text)
  return el
}
export function select(options,value,change,label) {
  const el=h('select')
  for(const entry of options) {
    const [key,title]=Array.isArray(entry)?entry:[entry,entry]
    const opt=h('option');opt.value=key;opt.textContent=title;el.append(opt)
  }
  if(value!=null)el.value=value
  if(change)el.onchange=()=>Promise.resolve(change(el.value)).catch(()=>toast(invalid))
  if(label)el.setAttribute('aria-label',label)
  return el
}
export function field(name,label,value='',kind='text',required=false) {
  const el=Array.isArray(kind)?select(kind,value):h('input')
  if(!Array.isArray(kind)){
    el.type=kind==='decimal'?(privateMode?'hidden':'text'):kind
    if(kind==='decimal'){el.inputMode='decimal';el.dir='ltr'}
    if(kind==='checkbox')el.checked=!!value
    else el.value=value??''
  }
  el.name=name;el.required=required
  return h('label','',label,el,privateMode&&kind==='decimal'?h('bdi','amount','••••'):null)
}
export function form(fields,action,submit=fa.t3) {
  const error=h('div','loss wide')
  error.role='alert'
  const send=button(submit,()=>{},'primary')
  send.type='submit'
  const f=h('form','',fields,send,error)
  f.onsubmit=async ev=>{
    ev.preventDefault();send.disabled=true;error.textContent=''
    try{
      await action(Object.fromEntries(new FormData(f)),f)
      if(ev.submitter&&ev.isTrusted&&!document.querySelector('dialog').open)toast('عملیات با موفقیت انجام شد.')
    }
    catch(e){error.textContent=e.message==='backup'?fa.t4:invalid}
    finally{send.disabled=false}
  }
  f.addEventListener('invalid',e=>{error.textContent='مقدار '+(e.target.parentElement.firstChild?.textContent??'این بخش')+' را بررسی کنید.';e.target.setAttribute('aria-invalid','true')},true)
  f.addEventListener('input',e=>{e.target.removeAttribute('aria-invalid');error.textContent=''})
  return f
}
export const close=()=>{const d=document.querySelector('dialog');if(d){d.close();d.replaceChildren()}}
export function modal(title,...body) {
  const d=document.querySelector('dialog')
  d.replaceChildren(between(h('h2','',title),tool(fa.t5,'close',close)),...body)
  d.setAttribute('aria-label',title)
  d.onclose=()=>{if(!d.open)d.replaceChildren()}
  if(!d.open)d.showModal()
}
export function confirmAction(fn) {
  modal(fa.t6,h('div','actions',button(fa.t7,async()=>{await fn();close()},'loss'),button(fa.t8,close)))
}
export function pills(options,value,change) {
  return h('div','pills',options.map(x=>{
    const b=button(x,()=>{
      for(const el of b.parentElement.children){
        el.className=el===b?'active':'flat'
        el.setAttribute('aria-pressed',String(el===b))
      }
      return change(x)
    },x===value?'active':'flat')
    b.setAttribute('aria-pressed',String(x===value))
    return b
  }))
}
export const searchKey=value=>digits(value??'').toLowerCase().replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\s\u200c\u064b-\u065f]/g,'')
export function table(heads,rows,message) {
 if(!rows.length)return empty(message)
 let current=0,col=-1,direction=1,filterKey=''
 const perPage=12
 const data=rows.map(r=>h('tr','',r.map((v,i)=>{
    const cell=h('td','',v)
    if(['منبع','وضعیت'].includes(heads[i])&&typeof v==='string'){
      const badge=h('span','badge',v)
      if(/دستی|قدیمی|کهنه|خطا|ناقص|ناموجود/.test(v))badge.classList.add('warn')
      cell.replaceChildren(badge)
    }
   cell.dataset.label=heads[i]||'عملیات'
   return cell
 })))
 const body=h('tbody'),wrap=h('div','wrap'),page=h('div','pager'),header=h('tr')
 const count=h('small','')
 const meta=h('div','tablemeta',count)
 const filterBox=h('div','tablebox',meta,wrap,page)
 const blank=empty('عبارت جست‌وجو را تغییر دهید.','search')
 filterBox.append(blank)
 const el=h('table','',h('thead','',header),body)
 wrap.append(el)
 const read=(tr,i)=>tr.cells[i]?.querySelector('bdi[data-value]')?.dataset.value??tr.cells[i]?.textContent??''
 function render(){
   const options=data.filter(r=>!filterKey||searchKey(r.textContent).includes(filterKey))
   const total=options.length
   count.textContent=n(String(total))+' مورد'
   blank.hidden=total>0;wrap.hidden=!total
   body.replaceChildren(...options.slice(current*perPage,(current+1)*perPage))
   el._print=()=>{
     wrap.hidden=false;blank.hidden=true
     body.replaceChildren(...data)
   }
   el._restore=render
   page.replaceChildren()
   if(total>perPage){
     const prev=button('قبلی',()=>{current--;render()}),next=button('بعدی',()=>{current++;render()})
     prev.disabled=current===0;next.disabled=(current+1)*perPage>=total
     page.append(prev,h('span','',n(String(current+1))+' از '+n(String(Math.ceil(total/perPage)))),next)
   }
 }
 function reset(){current=0;render()}
 filterBox._setFilter=q=>{
   const next=searchKey(q)
   if(next===filterKey)return
   filterKey=next;current=0;render()
 }
 heads.forEach((head,i)=>{
   const th=h('th')
   const sort=button(head||'عملیات',()=>{
     direction=col===i?-direction:1;col=i
     data.sort((a,b)=>{
       const x=read(a,i),y=read(b,i)
       try{return dec(x)===dec(y)?0:dec(x)>dec(y)?direction:-direction}
       catch{return direction*x.localeCompare(y,'fa',{numeric:true})}
     })
     for(const c of header.children)c.removeAttribute('aria-sort')
     th.setAttribute('aria-sort',direction===1?'ascending':'descending')
     reset()
   },'flat')
   th.append(sort);header.append(th)
 })
 render()
 return filterBox
}
export function bar(value,max=100) {
  const p=h('progress','amount');p.max=max;p.value=privateMode?0:Number(fmt(value));p.setAttribute('aria-label',privateMode?'مخفی':n(value));return p
}
