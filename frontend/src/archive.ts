import * as T from 'three/webgpu'
import {nearby,revision,type Manifest,type Entry} from './chunkFormat'
import {Chunk} from './worldGeometry'
import type {Payload} from './decodeChunk'
import {gameURL} from './gameOrigin'
import {download,readMap} from './downloads'

// A clean checkout without a local bake uses the same geometry generators.
const indices=import.meta.glob('../baked/index.json',{query:'?url',import:'default'})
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
 private ready=new Map<string,Payload>()
 private reported=false
 async start(x:number,z:number,tiles:Map<string,T.Group>,chunks:Map<string,T.Group>){
  const warm=this.prepare(x,z,tiles,chunks,true)
  const epoch=this.epoch
  // Keep streaming while local generation fills any gaps. A slow mobile
  // network must not hold the loading screen for every sequential range.
  if(import.meta.env.VITE_GAME_ORIGIN){
   await Promise.race([warm,new Promise(resolve=>setTimeout(resolve,2400))])
  }else await warm
  void warm.then(()=>{
   if(epoch===this.epoch)void this.prepare(x,z,tiles,chunks)
  })
 }
 private request(id:string,key:string,entry:Entry){
  const [offset,length,bytes]=entry
  if(!entry.every(Number.isSafeInteger)||offset<0||length<=0||length>64*1024*1024||bytes<1||bytes>128*1024*1024)return
  if(!this.worker){
   const worker=this.worker=new Worker(new URL('./chunkWorker.ts',import.meta.url),{type:'module'})
   worker.onmessage=({data})=>{
    if(data.error&&!this.reported){console.warn('Using local map generator:',data.error);this.reported=true}
    this.waiting.get(data.token)?.(data.payload,data.loaded)
   }
   worker.onerror=()=>{
    this.reported=true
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
 async prepare(x:number,z:number,tiles:Map<string,T.Group>,chunks:Map<string,T.Group>,travel=false){
  const epoch=++this.epoch
  if(travel)this.ready.clear()
  const m=await this.index
  if(!m||epoch!==this.epoch)return
  const area=new Set(Array.from(nearby(x,z,travel?0:370),t=>t.key))
  for(const key of this.ready.keys())if(!area.has(key))this.ready.delete(key)
  const queue=area.values()
  const read=async()=>{
   for(const key of queue){
    if(epoch!==this.epoch||!this.worker&&this.reported)return
    const entry=m.entries[key]
    if(!entry||this.ready.has(key)||tiles.has(key)||chunks.has(key))continue
    const payload=await this.request(m.id,key,entry)
    if(payload&&epoch===this.epoch&&!tiles.has(key)&&!chunks.has(key))this.ready.set(key,payload)
    else if(!payload&&this.reported)return
   }
  }
  try{await Promise.all([read(),read(),read(),read()])}catch{this.index=Promise.resolve(undefined)}
 }
 discard(key:string){this.ready.delete(key)}
 take(key:string){
  const data=this.ready.get(key)
  if(!data)return
  this.ready.delete(key)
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
