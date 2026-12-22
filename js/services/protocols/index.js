const registered=new Map()
export function register(adapter) {
  if(!adapter.id||typeof adapter.positions!=='function')throw Error('adapter')
  registered.set(adapter.id,adapter)
  return ()=>registered.delete(adapter.id)
}
export async function inspect(context) {
  return (await Promise.all([...registered.values()].map(adapter=>adapter.positions(context)))).flat()
}
