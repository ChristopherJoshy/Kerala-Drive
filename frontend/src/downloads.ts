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
// A temporary error from the local file server or map proxy can arrive
// as an HTTP response. Fetch only rejects network failures by itself.
class RetryableResponse extends Error{}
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
export async function loadAsset<T>(load:(attempt:number)=>Promise<T>,priority=0):Promise<T>{
 for(let attempt=0;;attempt++){
  await new Promise<void>(resolve=>{
   const position=waiting.findIndex(request=>request.priority>priority)
   waiting.splice(position<0?waiting.length:position,0,{priority,resolve})
   dispatch()
  })
  try{return await load(attempt)}
  catch(error){
   if(attempt>=2||!(error instanceof RetryableResponse||error instanceof TypeError||error instanceof DOMException&&['NetworkError','TimeoutError'].includes(error.name)))throw error
  }finally{
   active--
   if(priority>=1000)deferred--
   dispatch()
  }
  await new Promise(resolve=>setTimeout(resolve,120*3**attempt+Math.random()*90))
 }
}
// A large district dataset may take minutes on mobile. Time out silence,
// not bytes that are still arriving. Abort the request to release its slot.
export async function withIdleTimeout<T>(ms:number,read:(signal:AbortSignal,progress:()=>void)=>Promise<T>){
 const controller=new AbortController()
 let timer:ReturnType<typeof setTimeout>
 const progress=()=>{
  clearTimeout(timer)
  timer=setTimeout(()=>controller.abort(new DOMException('Download stalled','TimeoutError')),ms)
 }
 progress()
 try{return await read(controller.signal,progress)}
 catch(e){throw controller.signal.aborted?controller.signal.reason:e}
 finally{clearTimeout(timer!)}
}

const required=new Set(['/elevation/state.gz','/kerala.gz','/grades.gz','/horizon.gz','/hospitals.json'])
const largeMaps=new Set(['/elevation/state.gz','/kerala.gz','/grades.gz','/horizon.gz','/landmarks.gz','/vegetation.gz'])
const piece=512*1024
type Progress=(event:{loaded:number,total:number})=>void

// Range only static files on the frontend. Keep verified pieces across
// retries, validate the exact interval, and never splice two releases.
export async function readAsset(url:string,partial:boolean,report?:Progress,priority=0,mandatory=true){
 // Browsers may discard 206 responses between visits. Store only a
 // complete static file. Revalidate unversioned maps on every visit.
 let cache:Cache|undefined,cached:Response|undefined
 if(partial){
  try{
   cache=await globalThis.caches?.open('kerala-static-v1')
   cached=await cache?.match(url)
  }catch{/* Private browsing may disable persistent storage. */}
  if(cached&&/^\/assets\/[^/]+-[\w-]{8}\.ktx2$/.test(url))return cached
 }
 const validator=cached?.headers.get('ETag')
 const parts:Blob[]=[]
 let offset=0,size=0,etag:string|null=null
 do{
  const end=offset+piece-1
  const result=await loadAsset(attempt=>withIdleTimeout(partial?20000:mandatory?45000:12000,async(signal,progress)=>{
   const headers=new Headers()
   if(partial){
    headers.set('Range','bytes='+offset+'-'+end)
    if(etag)headers.set('If-Range',etag)
    else if(validator)headers.set('If-None-Match',validator)
   }
   const response=await fetch(url,{signal,headers,cache:attempt?'reload':'default',priority:priority>=1000?'low':'auto'})
   progress()
   if(response.status===304&&validator&&cached)return cached
   if(!response.ok||!response.body){
    if(!mandatory&&!offset&&response.status<500&&response.status!==408)return response
    void response.body?.cancel()
    throw new RetryableResponse('HTTP '+response.status)
   }
   const range=response.status===206,tag=response.headers.get('ETag')
   const length=response.headers.has('Content-Encoding')?0:Number(response.headers.get('Content-Length'))
   let total=length,expected=length
   if(range){
    const interval=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('Content-Range')??'')
    total=Number(interval?.[3])
    const last=Math.min(end,total-1)
    if(!partial||!interval||Number(interval[1])!==offset||Number(interval[2])!==last||
     !Number.isSafeInteger(total)||total<=offset||total>64*1024*1024||
     offset&&(total!==size||etag!==tag)||last<total-1&&(!tag||tag.startsWith('W/'))){
     void response.body.cancel()
     throw new RetryableResponse('Mismatched asset range')
    }
    expected=last-offset+1
   }
   let loaded=0
   const stream=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
    transform(chunk,controller){
     progress()
     loaded+=chunk.byteLength
     report?.({loaded:(range?offset:0)+loaded,total})
     controller.enqueue(chunk)
    }
   }))
   const blob=await new Response(stream).blob()
   if(!loaded||expected&&loaded!==expected)throw new RetryableResponse('Incomplete download')
   if((!range||!offset)&&url.endsWith('.gz')){
    const header=new Uint8Array(await blob.slice(0,2).arrayBuffer())
    if(header[0]!==31||header[1]!==139)throw new RetryableResponse('Invalid map file')
   }
   // A 200 is the complete representation, including on If-Range mismatch.
   if(!range)return new Response(blob,{headers:response.headers,status:response.status})
   return {blob,total,tag}
  }),priority)
  if(result instanceof Response)return result
  parts.push(result.blob)
  offset+=result.blob.size;size=result.total;etag=result.tag
 }while(offset<size)
 const blob=new Blob(parts)
 const headers=etag?{ETag:etag}:undefined
 if(cache&&etag)void cache.put(url,new Response(blob,{headers})).catch(()=>{})
 return new Response(blob,{headers})
}

export function readMap(path:string,priority=0){
 const job=download()
 const partial=!!import.meta.env?.VITE_GAME_ORIGIN&&largeMaps.has(path)
 return readAsset(gameURL(path),partial,job.progress,priority,required.has(path)).catch(error=>{
  throw new Error(path.slice(1)+' · '+(error instanceof Error?error.message:'Download failed'),{cause:error})
 }).finally(job.finish)
}

export async function loadTexture<T>(loader:{loadAsync:(url:string,progress?:Progress)=>Promise<T>},url:string,report:Progress){
 if(!import.meta.env?.VITE_GAME_ORIGIN)return loadAsset(()=>loader.loadAsync(url,report))
 const data=await readAsset(url,true,report)
 const local=URL.createObjectURL(await data.blob())
 try{return await loader.loadAsync(local)}
 finally{URL.revokeObjectURL(local)}
}
