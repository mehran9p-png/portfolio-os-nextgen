export function calculate(series,days) {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('../risk-worker.js',import.meta.url),{type:'module'})
    worker.onmessage=e=>{worker.terminate();resolve(e.data)}
    worker.onerror=e=>{worker.terminate();reject(e)}
    worker.postMessage({series,days})
  })
}
