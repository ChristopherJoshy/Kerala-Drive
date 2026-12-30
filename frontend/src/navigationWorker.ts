import {RoadGraph} from './roadGraph.ts'
import {readAsset} from './downloads.ts'
import type {Point} from './map.ts'

async function load(){
 const response=await readAsset('/navigation.gz',!!import.meta.env?.VITE_GAME_ORIGIN)
 const raw=response.body!.pipeThrough(new DecompressionStream('gzip'))
 return new RoadGraph(await new Response(raw).arrayBuffer())
}
let graph:Promise<RoadGraph>|undefined
self.onmessage=async({data}:MessageEvent<{id:number,from:Point,to:Point,deck?:boolean}>)=>{
 const {id,from,to,deck}=data
 try{
  // A reset can happen partway through the compressed stream, after HTTP 200.
  const network=await (graph??=load())
  self.postMessage({id,path:network.route(from,to,deck)})
 }catch{
  graph=undefined
  self.postMessage({id})
 }
}
