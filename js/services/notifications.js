export async function enable() {
  return 'Notification' in globalThis&&await Notification.requestPermission()==='granted'
}
export async function notify(messages) {
  if(!('Notification' in globalThis)||Notification.permission!=='granted')return
  const reg=await navigator.serviceWorker?.getRegistration()
  for(const message of messages) {
    if(reg?.active)await reg.showNotification(message)
    else new Notification(message)
  }
}
