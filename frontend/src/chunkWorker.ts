import {decodeChunk,packNormals} from './decodeChunk.ts'
import type {Entry} from './chunkFormat.ts'
import {gameURL} from './gameOrigin.ts'
import {withIdleTimeout} from './downloads.ts'

type Access={read:(b:Uint8Array)=>number,write:(b:Uint8Array)=>number,getSize:()=>number,close:()=>void}
type SyncFile=FileSystemFileHandle&{createSyncAccessHandle:()=>Promise<Access>}
// Only compressed bytes are persisted. The cache is disposable and the
// game can run with storage denied, out of quota or already open in a tab.
const limit=96*1024*1024
const files=new Map<string,number>()
let used=0
let writes=Promise.resolve()
let queuedWrites=0
async function openStore(){
 const root=await navigator.storage.getDirectory()
 return root.getDirectoryHandle('kerala-meshes',{create:true})
}
const store=openStore().catch(()=>undefined)
const index=store.then(async dir=>{
 if(!dir)return
 for await(const [key,h] of dir.entries()){
  if(h.kind!=='file')continue
  const file=await h.getFile()
  files.set(key,file.size);used+=file.size
 }
}).catch(()=>{})
async function cache(name:string,bytes?:Uint8Array){
 const dir=await store
 if(!dir)return
 try{
  if(bytes){
   await index
   while(used+bytes.length>limit&&files.size){
    const [old,size]=files.entries().next().value!
    await dir.removeEntry(old)
    files.delete(old);used-=size
   }
  }
  const file=await dir.getFileHandle(name,{create:!!bytes}) as SyncFile
  if(!bytes){
   const data=await file.getFile()
   if(data.size>limit)return
   const size=files.get(name)
   if(size!==undefined){files.delete(name);files.set(name,size)}
   return new Uint8Array(await data.arrayBuffer())
  }
  const handle=await file.createSyncAccessHandle()
  try{
   if(handle.write(bytes)===bytes.length){
    used+=bytes.length-(files.get(name)??0)
    files.set(name,bytes.length)
   }
  }finally{handle.close()}
 }catch{/* A storage error must never prevent a network read. */}
}
async function load(id:string,key:string,[offset,length,bytes]:Entry,token:number){
 const name=id+'_'+key
 async function decode(data:Uint8Array<ArrayBuffer>){
  if(data.byteLength!==length)throw Error('Truncated map range')
  const body=new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))
  return decodeChunk(key,await new Response(body).arrayBuffer(),bytes)
 }
 const hit=await cache(name)
 if(hit)try{return await decode(hit)}catch{/* Retry corrupted local entries once. */}
 const end=offset+length-1
 const path='/kerala-'+id+'.pak'
 const url=import.meta.env.VITE_GAME_ORIGIN?gameURL('/baked'+path):path
 const data=await withIdleTimeout(6000,async(signal,progress)=>{
  const r=await fetch(url,{headers:{Range:'bytes='+offset+'-'+end},signal})
  if(r.status!==206||!r.headers.get('Content-Range')?.startsWith('bytes '+offset+'-'+end+'/')){
   await r.body?.cancel()
   throw Error('Range unavailable')
  }
  progress()
  const data=new Uint8Array(length),reader=r.body!.getReader()
  let loaded=0,reported=0
  for(;;){
   const {value,done}=await reader.read()
   if(done)break
   progress()
   data.set(value,loaded);loaded+=value.length
   if(loaded-reported>131072||loaded===length){
    self.postMessage({token,loaded})
    reported=loaded
   }
  }
  if(loaded!==length)throw Error('Truncated map range')
  return data
 })
 const result=await decode(data)
 // Disk writes can stall while other tabs open the browser cache. Deliver
 // decoded geometry first and serialize these background writes.
 if(queuedWrites<4){
  queuedWrites++
  writes=writes.then(async()=>{await cache(name,data)}).catch(()=>{}).finally(()=>{queuedWrites--})
 }
 return result
}
self.onmessage=async ({data:{id,key,entry,token}}:MessageEvent<{id:string,key:string,entry:Entry,token:number}>)=>{
 try{
  const payload=await load(id,key,entry,token)
  const transfer=new Set<ArrayBuffer>()
  for(const part of payload.parts){
   part.normals=packNormals(part.attributes.normal)
   delete part.attributes.normal
   for(const a of [part.index,part.normals,...Object.values(part.attributes)])transfer.add(a.buffer as ArrayBuffer)
  }
  self.postMessage({token,payload},{transfer:[...transfer]})
 }catch(e){self.postMessage({token,error:String(e)})}
}
