export const pwaState={
 online:typeof navigator==='undefined'?true:navigator.onLine!==false,
 swReady:false,
 installed:typeof matchMedia==='function'&&matchMedia('(display-mode: standalone)').matches,
 promptEvent:null
}
export function updates(onChange){
 const notify=()=>onChange?.()
 window.addEventListener('online',()=>{pwaState.online=true;notify()})
 window.addEventListener('offline',()=>{pwaState.online=false;notify()})
 window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();pwaState.promptEvent=e;notify()})
 window.addEventListener('appinstalled',()=>{pwaState.installed=true;pwaState.promptEvent=null;notify()})
 const sw=navigator.serviceWorker
 if(!sw)return
 let requested=false
 if(sw.controller){pwaState.swReady=true;notify()}
 sw.addEventListener('controllerchange',()=>{
   pwaState.swReady=true
   if(requested)location.reload()
   else notify()
 })
 sw.register('./sw.js',{updateViaCache:'none'}).then(reg=>{
   if(reg.active||sw.controller){pwaState.swReady=true;notify()}
   const notice=()=>{
     if(!reg.waiting||!sw.controller||document.getElementById('release'))return
     const box=document.createElement('aside'),button=document.createElement('button')
     box.id='release';box.className='strip';box.textContent='نسخهٔ جدید آماده است '
     button.type='button';button.textContent='به‌روزرسانی'
     button.onclick=()=>{if(reg.waiting){requested=true;reg.waiting.postMessage('update')}}
     box.append(button);document.body.prepend(box)
   }
   const observe=()=>reg.installing?.addEventListener('statechange',()=>{
     if(reg.active)pwaState.swReady=true
     notice();notify()
   })
   reg.addEventListener('updatefound',observe);observe();notice()
 }).catch(()=>{document.querySelector('#toast').textContent='کش آفلاین در دسترس نیست.'})
}
export async function triggerInstall(onChange){
 if(!pwaState.promptEvent)return false
 const ev=pwaState.promptEvent
 pwaState.promptEvent=null
 ev.prompt()
 try{await ev.userChoice}catch{}
 onChange?.()
 return true
}
