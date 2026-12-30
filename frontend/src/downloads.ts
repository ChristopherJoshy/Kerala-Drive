import {gameURL} from './gameOrigin.ts'

// File counts include cache hits. Body sizes are decoded bytes, which
// can differ from Content-Length when a server uses HTTP compression.
let batch=0,files=0,done=0,bytes=0,partial=0,scheduled=false,start=0,lastPaint=-Infinity
function paint(){
 if(scheduled)return
 scheduled=true
 const update=()=>{
  scheduled=false
  const loading=document.getElementById('loading')
  if(!loading)return
  lastPaint=performance.now()
  const meter=document.getElementById('meter') as HTMLProgressElement
  const info=document.getElementById('transfer')!
  const stream=document.getElementById('stream')!
  const progress=files?(done+partial)/files:0
  const size=bytes?(bytes<1e6?Math.round(bytes/1000)+' KB':(bytes/1e6).toFixed(1)+' MB'):''
  if(files)meter.value=Math.min(1,progress)
  else meter.removeAttribute('value')
  info.textContent=files?[done+' / '+files+' files',size].filter(Boolean).join('   ·   '):''
  stream.hidden=!loading.hidden||done===files||performance.now()-start<450
  if(!stream.hidden)stream.textContent='↓  '+info.textContent
 }
 const delay=80-(performance.now()-lastPaint)
 if(delay>0)setTimeout(()=>requestAnimationFrame(update),delay)
 else requestAnimationFrame(update)
}
export function stage(label:string){
 batch++
 files=done=bytes=partial=0
 start=performance.now()
 document.getElementById('progress')!.textContent=label
 paint()
}
export function download(){
 if(files===done&&document.getElementById('loading')?.hidden){
  files=done=bytes=partial=0
  start=performance.now()
 }
 files++
 const id=batch
 let last=0,fraction=0,finished=false
 paint()
 return {
  progress({loaded,total}:{loaded:number,total:number}){
   if(id!==batch||finished)return
   bytes+=loaded-last;last=loaded
   const next=total?Math.min(.99,loaded/total):0
   partial+=next-fraction;fraction=next
   paint()
  },
  finish(){
   if(id!==batch||finished)return
   finished=true;done++;partial-=fraction
   paint()
  }
 }
}
type Waiting={priority:number,resolve:()=>void}
let active=0,deferred=0
const waiting:Waiting[]=[]
function dispatch(){
 while(active<8&&waiting.length){
  const request=waiting[0]
  if(request.priority>=1000&&deferred>=5)return
  waiting.shift()
  active++
  if(request.priority>=1000)deferred++
  request.resolve()
 }
}
export async function loadAsset<T>(load:()=>Promise<T>,priority=0):Promise<T>{
 for(let attempt=0;;attempt++){
  await new Promise<void>(resolve=>{
   const position=waiting.findIndex(request=>request.priority>priority)
   waiting.splice(position<0?waiting.length:position,0,{priority,resolve})
   dispatch()
  })
  try{return await load()}
  catch(error){
   if(attempt>=2||!(error instanceof TypeError||error instanceof DOMException&&['NetworkError','TimeoutError'].includes(error.name)))throw error
  }finally{
   active--
   if(priority>=1000)deferred--
   dispatch()
  }
  await new Promise(resolve=>setTimeout(resolve,120*3**attempt+Math.random()*90))
 }
}
export async function readMap(path:string,priority=0){
 const job=download()
 return loadAsset(async()=>{
  const response=await fetch(gameURL(path),{signal:AbortSignal.timeout(12000),priority:priority>=1000?'low':'auto'})
  if(!response.ok||!response.body)return response
  const total=response.headers.get('Content-Encoding')?0:Number(response.headers.get('Content-Length'))
  let loaded=0
  const body=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
   transform(chunk,controller){
    loaded+=chunk.byteLength;job.progress({loaded,total})
    controller.enqueue(chunk)
   }
  }))
  const blob=await new Response(body).blob()
  return new Response(blob,{headers:response.headers,status:response.status})
 },priority).finally(job.finish)
}
