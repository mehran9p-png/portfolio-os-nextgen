import {encrypt,validateEnvelope} from '../services/crypto.js'
import {h,field,form,modal,close,button,confirmAction,num,when,today,toast,select,row} from './dom.js'
import {gregorian,jalali,exchange} from '../core/books.js'
import {dec,fmt,digits} from '../core/decimal.js'
export const units=[['IRT','تومان'],['USD','دلار'],['USDT','تتر']]
export const classes={cash:'نقد',bank:'بانک',broker:'کارگزاری',stock:'سهام',crypto:'رمزارز',gold:'طلای ۱۸',coin:'سکه',melt:'طلای آب‌شده',fund:'صندوق طلا',nft:'توکن غیرمثلی',defi:'دیفای',other:'سایر'}
export const names={deposit:'واریز',withdraw:'برداشت',income:'درآمد',expense:'هزینه',buy:'خرید',sell:'فروش',transfer:'انتقال داخلی',
 dps:'سود سهام',interest:'بهره',fee:'کارمزد',gas:'گس',payment:'قسط',borrow:'دریافت وام',opening:'موجودی اولیه',in:'ورودی',out:'خروجی',contract:'قرارداد',swap:'تبدیل',approval:'مجوز',unknown:'نامشخص'}
export const now=()=>new Date().toISOString()
export const opts=rows=>rows.map(r=>[r.id,r.name])
export function money(c,amount,ccy='USD',cls=''){
 const u=c.f.settings.unit
 return num(exchange(amount,ccy,u,c.p),units.find(x=>x[0]===u)[1],u==='IRT'?0:2,cls)
}
export function dateField(key,title,date=today()){
 const outer=h('label','wide',title),raw=h('input')
 raw.type='hidden';raw.name=key;raw.value=date
 const [y,m,d]=jalali(date).split('/').map(Number)
 const loc=v=>new Intl.NumberFormat(document.documentElement.dataset.digits==='latin'?'en':'fa',{useGrouping:false}).format(v)
 const boxes=[y,m,d].map((x,i)=>select(Array.from({length:[151,12,31][i]},(_,j)=>{
   const a=j+(i?1:1350);return [String(a),loc(a)]
 }),String(x),null,['سال','ماه','روز'][i]))
 for(const b of boxes)b.onchange=()=>{
   try{raw.value=gregorian(boxes.map(s=>s.value).join('/'));boxes[2].setCustomValidity('')}
   catch{boxes[2].setCustomValidity('تاریخ نامعتبر است.')}
 }
 outer.append(row(...boxes),raw)
 return outer
}
export function editor(c,key,title,spec,r={},prepare=x=>x){
 const fields=spec.map(([id,label,kind='text',init='',optional=false])=>{
   const val=r[id]??(Array.isArray(kind)&&init===''?(Array.isArray(kind[0])?kind[0][0]:kind[0]):init)
   if(kind==='optionalDate'){
     const box=dateField(id,label,val||today()),raw=box.querySelector('input')
     const use=field('hasEnd','تاریخ پایان دارد',!!val,'checkbox'),tick=use.querySelector('input')
     const update=()=>{box.hidden=!tick.checked;raw.disabled=!tick.checked}
     tick.onchange=update;update()
     return [use,box]
   }
   return kind==='date'?dateField(id,label,val||today()):field(id,label,val,kind,!optional&&kind!=='checkbox')
 })
 const f=form(fields,async v=>{
   for(const [id,,type] of spec){
     if(type==='optionalDate'){delete v.hasEnd;if(!v[id])v[id]=''}
     if(type==='decimal')v[id]=fmt(v[id]||'0')
     if(type==='checkbox')v[id]=!!v[id]
     if(type==='number')v[id]=+digits(v[id])
   }
   const next=prepare({...r,...v,id:r.id??crypto.randomUUID()})
   await c.save(d=>{
     const list=d[key],i=list.findIndex(a=>a.id===next.id)
     if(i<0)list.push(next);else list[i]=next
   })
   close()
 })
 modal(title,f)
 return f
}
export const remove=(c,key,id)=>button('حذف',()=>confirmAction(()=>c.save(d=>{d[key]=d[key].filter(x=>x.id!==id)})),'flat loss')
export function download(name,content){
 if(name==='portfolio-raw.json'||name.endsWith('.csv')||name.endsWith('.txt')){
   const value=name==='portfolio-raw.json'?JSON.parse(content):{name,content}
   const prompt=form([field('secret','رمز فایل (حداقل ۱۲ نویسه و ۵ نویسهٔ متفاوت)','','password',true)],async(v,el)=>{
     const encrypted=await encrypt(value,v.secret)
     download(name+'.enc.json',JSON.stringify(encrypted))
     el.reset();close()
   },'ذخیرهٔ رمزدار')
   modal('رمزگذاری فایل',prompt)
   return
 }
 validateEnvelope(JSON.parse(content))
 const blob=new Blob([content],{type:'application/json'})
 const a=h('a');a.href=URL.createObjectURL(blob);a.download=name;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
export function age(ts){
 if(!ts)return 'ناموجود'
 const ms=Date.parse(ts)
 if(!Number.isFinite(ms))return 'ناموجود'
 const mins=Math.max(0,Math.floor((Date.now()-ms)/60000))
 const faNum=x=>new Intl.NumberFormat('fa').format(x)
 if(mins<5)return 'هم‌اکنون'
 if(mins<60)return faNum(mins)+' دقیقه پیش'
 const h=Math.floor(mins/60)
 if(h<36)return faNum(h)+' ساعت پیش'
 const d=Math.floor(h/24)
 return d>=2?'کهنه · '+faNum(d)+' روز ('+faNum(h)+' ساعت پیش)':'کهنه · '+faNum(h)+' ساعت پیش'
}
