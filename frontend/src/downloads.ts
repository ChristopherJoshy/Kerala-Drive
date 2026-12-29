import {gameURL} from './gameOrigin.ts'

// File counts include cache hits. Body sizes are decoded bytes, which
// can differ from Content-Length when a server uses HTTP compression.
let batch=0,files=0,done=0,bytes=0,partial=0,scheduled=false,start=0
function paint(){
 if(scheduled)return
 scheduled=true
 requestAnimationFrame(()=>{
  scheduled=false
  const loading=document.getElementById('loading')!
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
 })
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
export async function readMap(path:string){
 const job=download()
 try{
  const response=await fetch(gameURL(path))
  if(!response.ok||!response.body){job.finish();return response}
  const total=response.headers.get('Content-Encoding')?0:Number(response.headers.get('Content-Length'))
  let loaded=0
  const reader=response.body.getReader()
  const body=new ReadableStream<Uint8Array>({
   async pull(controller){
    try{
     const {value,done}=await reader.read()
     if(done){controller.close();job.finish();return}
     loaded+=value.byteLength;job.progress({loaded,total})
     controller.enqueue(value)
    }catch(e){job.finish();controller.error(e)}
   },
   cancel(){job.finish();return reader.cancel()}
  })
  return new Response(body,{headers:response.headers,status:response.status})
 }catch(e){job.finish();throw e}
}
