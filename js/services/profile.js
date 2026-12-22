import {check,fresh} from '../core/finance.js'
import {readState,writeState} from './db.js'
import {decrypt} from './crypto.js'
import {lock} from './rpc.js'
import {h,button,field,form,stack,panel,modal,close,toast} from '../ui/dom.js'
import {download} from '../ui/financial.js'

function validState(raw){
 if(raw===undefined)return {data:fresh(),history:[]}
 if(!Array.isArray(raw?.history)||raw.data?.demo||Object.keys(raw).some(k=>!['data','history'].includes(k)))throw Error('state')
 check(raw.data)
 for(const point of raw.history){
   if(!Number.isFinite(Date.parse(point.ts))||point.data?.demo)throw Error('history')
   check(point.data)
 }
 return raw
}
function announce(c){
 if(c.channel)c.channel.postMessage(c.base.rev)
 else try{localStorage.setItem(c.db.name,String(c.base.rev))}catch{}
}
export async function commitProfile(c,next){
 const base=c.base
 const state={data:next,history:[{ts:new Date().toISOString(),data:c.state.data},...c.state.history].slice(0,8)}
 try{c.base=await writeState(c.db,base,state)}
 catch(e){
   if(e.message==='conflict'){
     await c.reloadProfile(true)
     toast('تب دیگر داده‌ها را تغییر داد. تغییر شما ثبت نشد. دوباره بررسی کنید.')
   }
   throw e
 }
 c.state=state;c.f=next;announce(c)
}
export function restoreForm(c,apply){
 return form([field('file','فایل JSON','','file',true),field('password','رمز فایل','','password')],async(v,el)=>{
   const base=c.base
   try{
     let obj=JSON.parse(await v.file.text())
     if(obj.ct)obj=await decrypt(obj,v.password)
     if(obj.demo||c.f?.demo)throw Error()
     check(obj)
     if(base!==c.base)throw Error()
     modal('تأیید جایگزینی',stack(h('p','',obj.accounts.length+' حساب · '+obj.entries.length+' رویداد · '+obj.assets.length+' دارایی'),
       h('p','warn','اطلاعات فعلی با محتوای این فایل جایگزین می‌شود.'),
       button('تأیید جایگزینی',async()=>{
         if(c.base!==base){close();toast('اطلاعات تغییر کرده است. فایل را دوباره بررسی کنید.');return}
         await apply(obj);lock(c);close()
       },'primary'),button('انصراف',close)))
   }catch{throw Error('backup')}
   finally{el.reset()}
 },'بازیابی و جایگزینی')
}
function recovery(c){
 lock(c)
 const base=c.base
 const recover=async data=>{
   const history=Array.isArray(base.raw?.history)?base.raw.history.filter(p=>{
     try{return Number.isFinite(Date.parse(p.ts))&&!p.data.demo&&!!check(p.data)}catch{return false}
   }).slice(0,8):[]
   try{c.base=await writeState(c.db,base,{data,history},true)}
   catch{close();toast('ذخیره نشد. فضای ذخیره یا تغییر تب دیگر را بررسی و صفحه را تازه کنید.');return}
   announce(c);location.reload()
 }
 const json=()=>{
   try{return JSON.stringify(base.raw)}catch{}
   const visited=new WeakSet()
   return JSON.stringify(base.raw,(_,v)=>{
     if(typeof v==='bigint')return String(v)
     if(v&&typeof v==='object'){if(visited.has(v))return '[تکرار]';visited.add(v)}
     return v
   })
 }
 document.querySelector('#app').replaceChildren(panel(12,'بازیابی اطلاعات محلی',stack(
   h('p','warn','دادهٔ ذخیره‌شده خوانده نشد. قبل از جایگزینی، نسخهٔ خام در همین مرورگر بایگانی می‌شود. دانلود خام رمزگذاری نشده است.'),
   button('دانلود دادهٔ خام',()=>download('portfolio-raw.json',json())),
   restoreForm(c,recover),
   button('بازنشانی',()=>modal('تأیید بازنشانی',h('p','','دفتر خالی جایگزین شود؟'),
     button('تأیید بازنشانی',()=>recover(fresh()),'loss'),button('انصراف',close))))))
}
export async function startProfile(c,render){
 c.base=await readState(c.db)
 try{c.state=validState(c.base.raw)}catch{recovery(c);return false}
 c.reloadProfile=async(force=false)=>{
   const ref=await readState(c.db)
   if(!force&&ref.rev<=c.base.rev)return
   if(!force&&c.f&&!c.f.demo&&document.querySelector('dialog').open){
     toast('تب دیگری تغییر کرد. ذخیرهٔ نسخهٔ قدیمی مجاز نیست.')
     document.querySelector('dialog').addEventListener('close',()=>c.reloadProfile(),{once:true})
     return
   }
   if(force)close()
   let state
   try{state=validState(ref.raw)}catch{location.reload();return}
   c.state=state;c.base=ref;lock(c)
   if(c.f&&!c.f.demo){c.f=state.data;if(c.live)render()}
 }
 if('BroadcastChannel' in window){
   c.channel=new BroadcastChannel(c.db.name)
   c.channel.onmessage=()=>c.reloadProfile()
 }else window.addEventListener('storage',e=>{if(e.key===c.db.name)c.reloadProfile()})
 window.addEventListener('pageshow',()=>c.reloadProfile())
 return true
}
