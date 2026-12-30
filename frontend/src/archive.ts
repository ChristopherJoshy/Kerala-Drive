import * as T from 'three/webgpu'
import {nearby,revision,type Manifest,type Entry} from './chunkFormat'
import {Chunk} from './worldGeometry'
import type {Payload} from './decodeChunk'
import {gameURL} from './gameOrigin'
import {download,readMap} from './downloads'
import {streamRank,type StreamPoint} from './driveStreaming'
import {cell} from './map'

// A clean checkout without a local bake uses the same geometry generators.
const indices=import.meta.glob('../baked/index.json',{query:'?url',import:'default'})
const arrivalTimeout=1100
async function manifest():Promise<Manifest|undefined>{
 const get=Object.values(indices)[0]
 const url=import.meta.env.VITE_GAME_ORIGIN?gameURL('/baked/index.json'):await get?.()
 if(typeof url!=='string')return
 const r=await readMap(url)
 if(!r.ok)return
 const m:Manifest=await r.json()
 if(m.revision===revision&&/^[0-9a-f]{20}$/.test(m.id)&&m.entries)return m
}
export class Archive{
 private index=manifest().catch(()=>undefined)
 private worker?:Worker
 private serial=0
 private epoch=0
 private waiting=new Map<number,(data?:Payload,loaded?:number)=>void>()
 private ready=new Map<string,{payload:Payload,size:number}>()
 private readyBytes=0
 private needed=new Set<string>()
 private queue=new Map<string,Entry>()
 private active=new Map<string,{started:number,promise:Promise<void>}>()
 private retryAfter=new Map<string,number>()
 private unavailable=false
 private reported=false
 async start(x:number,z:number,tiles:Map<string,T.Group>,chunks:Map<string,T.Group>){
  const warm=this.prepare(x,z,tiles,chunks,undefined,true)
  // Wait briefly for the arrival road. A single dense city tile can
  // fill most of the ready queue, so consume it before its neighbours.
  await Promise.race([warm,new Promise(resolve=>setTimeout(resolve,arrivalTimeout))])
 }
 private request(id:string,key:string,entry:Entry){
  const [offset,length,bytes]=entry
  if(!entry.every(Number.isSafeInteger)||offset<0||length<=0||length>64*1024*1024||bytes<1||bytes>128*1024*1024)return
  if(!this.worker){
   const worker=this.worker=new Worker(new URL('./chunkWorker.ts',import.meta.url),{type:'module'})
   worker.onmessage=({data})=>{
    if(data.error&&!this.reported){console.warn('Using local map generator:',data.error);this.reported=true}
    if(data.error?.endsWith('Range unavailable'))this.unavailable=true
    this.waiting.get(data.token)?.(data.payload,data.loaded)
   }
   worker.onerror=()=>{
    this.reported=true
    this.unavailable=true
    this.index=Promise.resolve(undefined)
    worker.terminate()
    for(const done of this.waiting.values())done()
    this.worker=undefined
   }
  }
  const token=++this.serial
  const job=download()
  return new Promise<Payload|undefined>(resolve=>{
   const timeout=setTimeout(()=>this.waiting.get(token)?.(),8000)
   this.waiting.set(token,(payload,loaded)=>{
    if(loaded!==undefined){job.progress({loaded,total:length});return}
    clearTimeout(timeout);this.waiting.delete(token);job.finish();resolve(payload)
   })
   this.worker!.postMessage({id,key,entry,token})
  })
 }
 async prepare(x:number,z:number,tiles:Map<string,T.Group>,chunks:Map<string,T.Group>,lead:StreamPoint={x,z},travel=false){
  if(travel){
   this.epoch++
   this.needed.clear();this.queue.clear();this.ready.clear();this.retryAfter.clear()
   this.readyBytes=0
  }
  const epoch=this.epoch
  const m=await this.index
  if(!m||epoch!==this.epoch||this.unavailable)return
  const player={x,z},area=new Map<string,number>(),now=performance.now()
  for(const point of travel?[player]:[player,lead]){
   for(const {key,i,j,band} of nearby(point.x,point.z,travel?0:130)){
    const size=band?.size??1024
    const rank=streamRank(player,lead,i*size,j*size,size)+(band?band.step===4?125:band.step===16?440:1500:0)
    area.set(key,rank)
   }
  }
  this.needed=new Set(area.keys())
  for(const key of this.ready.keys())if(!area.has(key))this.discard(key)
  for(const [key,until] of this.retryAfter)if(until<=now&&!area.has(key))this.retryAfter.delete(key)
  this.queue.clear()
  for(const [key] of [...area].sort((a,b)=>a[1]-b[1])){
   const entry=m.entries[key]
   if(entry&&!this.active.has(key)&&!this.ready.has(key)&&!tiles.has(key)&&!chunks.has(key)&&(this.retryAfter.get(key)??0)<=now)this.queue.set(key,entry)
  }
  this.pump(m.id,tiles,chunks)
  if(travel)await this.active.get(cell(x)+'_'+cell(z))?.promise
 }
 private pump(id:string,tiles:Map<string,T.Group>,chunks:Map<string,T.Group>){
  if(this.unavailable)return
  while(this.active.size<4&&this.queue.size){
   const [key,entry]=this.queue.entries().next().value!
   this.queue.delete(key)
   if(tiles.has(key)||chunks.has(key))continue
   const request=this.request(id,key,entry)
   if(!request)continue
   const promise=request.then(payload=>{
    if(payload&&this.needed.has(key)&&!tiles.has(key)&&!chunks.has(key)){
     const size=entry[2]
     // Leave already ready, higher-priority tiles available for the next
     // frame instead of replacing them with a longer-range result.
     if(this.readyBytes+size<=72*1024*1024){
      this.ready.set(key,{payload,size});this.readyBytes+=size
     }
    }
    else if(!payload)this.retryAfter.set(key,performance.now()+18000)
   }).finally(()=>{
    this.active.delete(key)
    this.pump(id,tiles,chunks)
   })
   this.active.set(key,{promise,started:performance.now()})
  }
 }
 warming(key:string,arrival=false){
  const started=this.active.get(key)?.started
  return started!==undefined&&performance.now()-started<(arrival?arrivalTimeout:260)
 }
 discard(key:string){
  const ready=this.ready.get(key)
  if(!ready)return
  this.ready.delete(key);this.readyBytes-=ready.size
 }
 take(key:string){
  const ready=this.ready.get(key)
  if(!ready)return
  const data=ready.payload
  this.discard(key)
  const chunk=new Chunk()
  chunk.barriers=data.barriers
  for(const {kind,index,attributes,sphere,normals} of data.parts){
   const geo=new T.BufferGeometry()
   const count=attributes.position.length/3
   for(const [k,a] of Object.entries(attributes))geo.setAttribute(k,new T.BufferAttribute(a,a.length/count))
   if(normals)geo.setAttribute('normal',new T.InterleavedBufferAttribute(new T.InterleavedBuffer(normals,4),3,0,true))
   geo.setIndex(new T.BufferAttribute(index,1))
   geo.boundingSphere=new T.Sphere(new T.Vector3().fromArray(sphere),sphere[3])
   chunk.parts.set(kind,geo)
  }
  return chunk
 }
}
