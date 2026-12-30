import test from 'node:test'
import assert from 'node:assert/strict'
import {Atlas} from '../src/map.ts'
import {driveLead,streamCells,streamRank} from '../src/driveStreaming.ts'
import {loadAsset,withIdleTimeout} from '../src/downloads.ts'

test('the streaming region covers the player, retains nearby side streets and extends along travel',()=>{
 const player={x:847,z:-2775},lead=driveLead(player,Math.PI/2,110,0)
 assert.equal(lead.x,1375)
 assert.equal(lead.z,player.z)
 assert.deepEqual(driveLead(player,Math.PI/2,-110,0),{x:319,z:-2775})
 const current=streamCells(player,740)
 const forecast=streamCells(player,740,lead)
 assert.ok(current.every(({i,j})=>forecast.some(t=>t.i===i&&t.j===j)))
 assert.ok(forecast.some(({i})=>i===2))
 assert.equal(forecast[0].priority,-1)
 assert.ok(streamRank(player,lead,2048,-3072,1024)<streamRank(player,lead,-2048,-3072,1024))
})

test('slow downloads keep their slot while advancing but a stalled transfer aborts',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let complete,signal
 const slow=withIdleTimeout(12000,async(s,progress)=>{
  signal=s
  for(let n=0;n<10;n++){
   t.mock.timers.tick(11000)
   assert.equal(s.aborted,false)
   progress()
  }
  return 'intact'
 })
 assert.equal(await slow,'intact')
 t.mock.timers.tick(50000)
 assert.equal(signal.aborted,false)
 const stalled=withIdleTimeout(12000,(s,progress)=>new Promise((resolve,reject)=>{
  complete=progress
  s.onabort=()=>reject(new TypeError('Failed to fetch'))
 }))
 t.mock.timers.tick(8000)
 complete()
 t.mock.timers.tick(12001)
 await assert.rejects(stalled,{name:'TimeoutError'})
})

test('background downloads preserve reserved capacity for a road request',async()=>{
 const started=[]
 const release=[]
 const jobs=Array.from({length:8},(_,i)=>loadAsset(()=>new Promise(resolve=>{
  started.push(i)
  release.push(resolve)
 }),1500))
 await Promise.resolve()
 assert.equal(started.length,5)
 const road=loadAsset(async()=>{started.push('road');return 'loaded'},-1)
 assert.equal(await road,'loaded')
 assert.equal(started.at(-1),'road')
 while(started.length<9){
  for(const done of release.splice(0))done()
  await new Promise(setImmediate)
 }
 for(const done of release.splice(0))done()
 await Promise.all(jobs)
})

test('driving road data publishes while nonessential cover is still loading',async()=>{
 const pending=[]
 const priorities=[]
 const atlas=new Atlas((path,priority)=>{
  if(path.startsWith('/cover/'))return new Promise(resolve=>pending.push(resolve))
  if(path==='/tiles/0_0'){
   priorities.push(priority)
   return Promise.resolve(Response.json([['r',7,1,'Main road',1,[10,60,90,60]]]))
  }
  return Promise.resolve(new Response(null,{status:404}))
 })
 const oldFrame=globalThis.requestAnimationFrame
 globalThis.requestAnimationFrame=callback=>setTimeout(callback,0)
 try{
  await atlas.around(50,60,10,true,{x:65,z:60})
  assert.equal(priorities[0],-1)
  assert.ok(pending.length)
  assert.equal(atlas.road(52,60).s?.road[3],'Main road')
  assert.ok(atlas.drawableTile('0_0'))
 }finally{
  for(const resolve of pending)resolve(new Response(null,{status:404}))
  if(oldFrame)globalThis.requestAnimationFrame=oldFrame
  else delete globalThis.requestAnimationFrame
 }
})

test('departed tiles release their collision references while the latest road stays indexed',async()=>{
 const atlas=new Atlas(async(path)=>{
  const found=/^\/tiles\/(-?\d+)_(-?\d+)$/.exec(path)
  if(found){
   const x=Number(found[1])*1024,z=Number(found[2])*1024
   return Response.json([['r',7,1,'Mapped',1,[x+80,z+80,x+180,z+80]]])
  }
  return new Response(null,{status:404})
 })
 for(let i=0;i<9;i++)await atlas.around(i*4096+100,80)
 assert.equal(atlas.road(110,80).s,undefined)
 assert.ok(atlas.road(8*4096+110,80).s)
 assert.ok(atlas.cells.size<=28)
})
