import {matrix,risk} from './core/returns.js'
self.onmessage=({data:{series,days}})=>self.postMessage({
  matrix:matrix(series,days),
  risk:Object.fromEntries(Object.entries(series).map(([k,v])=>[k,risk(v.slice(-days-1))]))
})
