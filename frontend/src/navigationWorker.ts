import {RoadGraph} from './roadGraph.ts'
import {loadAsset,withIdleTimeout} from './downloads.ts'
import type {Point} from './map.ts'

async function load(){
 const buffer=await withIdleTimeout(45000,async(signal,progress)=>{
  const response=await fetch('/navigation.gz',{signal})
  if(!response.ok||!response.body)throw Error('Road graph unavailable')
  progress()
  const raw=response.body.pipeThrough(new TransformStream({
   transform(chunk,controller){progress();controller.enqueue(chunk)}
  })).pipeThrough(new DecompressionStream('gzip'))
  return new Response(raw).arrayBuffer()
 })
 return new RoadGraph(buffer)
}
let graph:Promise<RoadGraph>|undefined
self.onmessage=async({data}:MessageEvent<{id:number,from:Point,to:Point,deck?:boolean}>)=>{
 const {id,from,to,deck}=data
 try{
  // A reset can happen partway through the compressed stream, after HTTP 200.
  const network=await (graph??=loadAsset(load))
  self.postMessage({id,path:network.route(from,to,deck)})
 }catch{
  graph=undefined
  self.postMessage({id})
 }
}
