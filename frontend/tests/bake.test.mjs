import test from 'node:test'
import assert from 'node:assert/strict'
import {gunzipSync} from 'node:zlib'
import {encodeChunk,finish} from '../encode.mjs'
import {buildTerrain,buildTile} from '../src/worldGeometry.ts'
import {decodeChunk} from '../src/decodeChunk.ts'
import {Atlas,roadWidth,roadOutline} from '../src/map.ts'
import {lane} from '../src/traffic.ts'
import {Barriers,contact} from '../src/contact.ts'
import {nearby} from '../src/chunkFormat.ts'

test('time-sliced normals match Three on a dense, sloping street mesh',()=>{
 const map=new Atlas()
 map.height=(x,z)=>3+x*.01-z*.02
 map.coastDistance=()=>100
 const streets=Array.from({length:3},(_,i)=>['r',14,1,'Main',103+i,[0,20+i*70,970,83+i*70]])
 for(const road of streets)map.index(road)
 const gravel=finish(buildTile(map,0,0,streets)).parts.get('gravel')
 const normals=gravel.attributes.normal.array.slice()
 assert.ok(gravel.attributes.position.count>8192)
 gravel.computeVertexNormals()
 assert.deepEqual(gravel.attributes.normal.array,normals)
})

test('2× streets share one taper between remote preview, paving, markings, physics and traffic',()=>{
 const map=new Atlas()
 map.height=()=>3
 map.coastDistance=()=>100
 const raw=[['r',7,1,'Main',11,[0,32,50,32,55,32,60,32]],['r',7,5,'Bridge',12,[60,32,160,32]],
   ['r',1.8,8,'Path',13,[0,60,30,60]]]
 map.carriageways.set(11,[8,2,1])
 map.carriageways.set(12,[6,2,1])
 const preview=map.tileFeatures('0_0',raw)
 const streets=map.tileFeatures('0_0',raw,false)
 assert.equal(raw[0][1],7)
 assert.deepEqual(streets.map(r=>r[1]),[16,6,1.8])
 for(const road of streets)map.index(road)
 const [road,bridge]=streets
 assert.deepEqual(road[5],raw[0][5])
 assert.deepEqual(roadOutline(road),roadOutline(preview[0]))
 assert.deepEqual(roadOutline(road).slice(0,8),[0,40,50,37,55,36,60,35])
 assert.equal(map.road(25,32).edge,-6.5)
 assert.equal(map.road(55,32).edge,-4)
 assert.deepEqual(lane(road,4,1,5),lane(bridge,0,1,0))
 const {position,uv,roadProfile}=finish(buildTile(map,0,0,[road])).parts.get('asphalt').attributes
 for(let i=0;i<position.count;i++){
  const x=position.getX(i),z=position.getZ(i)
  const half=x<50?8-.06*x:5-.2*(x-50)
  assert.ok(Math.abs(Math.abs(z-32)-half)<.00001)
  assert.ok(Math.abs(roadProfile.getX(i)-half)<.00001)
  assert.ok(Math.abs(uv.getX(i)*5-half-(z-32))<.00001)
 }
})

test('a doubled street clips a usable unnamed home even when its original centre is at the edge',()=>{
 const map=new Atlas()
 map.height=()=>3
 const [road]=map.tileFeatures('0_0',[['r',7,1,'Highway',19,[0,0,80,0]]])
 const home=['b',4,[24,4,34,4,34,15,24,15],'house']
 map.index(road);map.index(home)
 assert.equal(map.clearOfRoad(home),false)
 map.fitFrontage(home)
 assert.ok(map.clearOfRoad(home))
 assert.equal(map.blocked(29,8),false)
 assert.equal(map.blocked(29,13),true)
 assert.equal(Math.max(...home[2].filter((_,i)=>i%2)),15)
})

test('shallow bridge approaches stay drivable above solid piers in the baked map',async()=>{
 const map=new Atlas()
 map.height=()=>3
 map.coastDistance=()=>100
 const road=['r',9.4,5,'Bridge',12,[0,32,460,32]]
 const crossing=['r',7,1,'Underpass',13,[230,0,230,64]]
 map.index(road);map.index(crossing)
 const chunk=finish(buildTile(map,0,0,[road,crossing]))
 const {body,bytes}=await encodeChunk('0_0',chunk)
 const data=await decodeChunk('0_0',Uint8Array.from(gunzipSync(body)).buffer,bytes)
 const barriers=new Barriers(data.barriers)
 const blocked=barriers.hits.bind(barriers)
 let shallow=0
 for(let i=0;i<data.barriers.length;i+=Barriers.stride){
  const [x,z,,,radius,base,,ceiling]=data.barriers.slice(i,i+Barriers.stride)
  if(radius!==.65)continue
  assert.ok(ceiling>base)
  assert.ok(blocked(x,z,.4,base))
  if(map.surface(x,z)-base<2.5)shallow++
 }
 assert.ok(shallow>0)
 for(const dir of [-1,1]){
  let y=3
  for(let n=0;n<=460;n+=.25){
   const x=dir>0?n:460-n,z=32-dir*2.2
   y=map.surface(x,z,y)
   assert.equal(contact({x,z,y,a:dir*Math.PI/2},false,blocked,[]),false,'deck '+x)
   if(n===230)assert.ok(y>9)
  }
 }
 assert.equal(blocked(230,36.7,.45,map.surface(230,32)),false)
 assert.ok(blocked(230,36.7+map.footway(road),.45,map.surface(230,32)))
 for(let z=0;z<=64;z+=.25){
  assert.equal(map.surface(230,z,3),3)
  assert.equal(contact({x:230,z,y:3,a:0},false,blocked,[]),false)
 }
})

test('Nedumudy approach narrows to the deck in either load order without narrowing side roads',()=>{
 for(const deckFirst of [true,false]){
  const map=new Atlas()
  map.height=()=>2
  map.coastDistance=()=>100
  const approach=['r',14,1,'AC Road',1354211860,[80,32,0,32]]
  const deck=['r',6.5,5,'Nedumudy Bridge',288437993,[260,32,80,32]]
  const side=['r',9,1,'',3,[80,32,80,64]]
  const streets=deckFirst?[deck,approach,side]:[side,approach,deck]
  for(const road of streets)map.index(road)
  assert.equal(roadWidth(side,0),9)
  assert.equal(roadWidth(approach,0),6.5)
  assert.equal(roadWidth(approach,0,.5),10.25)
  assert.equal(roadWidth(approach,2),14)
  assert.equal(map.road(40,32).edge,-5.125)
  assert.deepEqual(lane(approach,2,-1,80),lane(deck,2,-1,0))
  assert.deepEqual(lane(deck,0,1,180),lane(approach,0,1,0))
  const rails=new Barriers(finish(buildTile(map,0,0,streets)).barriers)
  for(let x=64;x<102;x+=.25){
   const y=map.surface(x,29.2)
   assert.equal(contact({x,z:29.2,y,a:Math.PI/2},false,rails.hits.bind(rails),[]),false)
  }
 }
})

test('offline terrain shares border heights, normals and 1 m skirts between cells',async()=>{
 const atlas={height:(x,z)=>420+.02*x+4*Math.sin(z*.05),coverCode:()=>10,waterSurface:()=>undefined}
 const band={step:16,size:64,radius:1280}
 const mesh=x=>finish(buildTerrain(atlas,x,-64,band))
 const left=mesh(-64),right=mesh(0)
 const a=left.parts.get('hillside').attributes,b=right.parts.get('hillside').attributes
 for(let j=0;j<=4;j++){
  assert.equal(a.position.getY(20+j),b.position.getY(j))
  for(const c of ['getX','getY','getZ'])assert.equal(a.normal[c](20+j),b.normal[c](j))
  assert.equal(b.position.getY(25+j),b.position.getY(j)-1)
 }
 const {body,bytes}=await encodeChunk('16_-1_-1',left)
 const glb=Uint8Array.from(gunzipSync(body)).buffer
 const {parts}=await decodeChunk('16_-1_-1',glb,bytes)
 for(const [k,attr] of Object.entries(a))assert.deepEqual(parts[0].attributes[k],attr.array)
 await assert.rejects(decodeChunk('16_0_0',glb,bytes))
 await assert.rejects(decodeChunk('16_-1_-1',glb,bytes+4))
 assert.ok(Array.from(nearby(-.1,0)).find(c=>c.key==='-1_0'))
})

test('road paint ends in the middle of a gap and survives meshopt with its rail colliders',async()=>{
 const map=new Atlas()
 map.height=()=>440
 map.coastDistance=()=>100
 const road=['r',9.4,1,'Road',12,[0,0,43,0,84,2]]
 map.index(road)
 const chunk=finish(buildTile(map,0,0,[road]))
 const {body,bytes}=await encodeChunk('0_0',chunk)
 const data=await decodeChunk('0_0',Uint8Array.from(gunzipSync(body)).buffer,bytes)
 const geo=data.parts.find(p=>p.kind==='asphalt').attributes
 const profile=geo.roadProfile
 assert.ok(profile[1]>0&&profile[2]===1&&profile[3]===1)
 const end=geo.uv.at(-1)*5*profile.at(-3)/9
 assert.ok(Math.abs(end-Math.round(end))<.0001)
 assert.deepEqual(profile,chunk.parts.get('asphalt').attributes.roadProfile.array)
 assert.ok(data.barriers.length>0)
 assert.deepEqual(data.barriers,chunk.barriers)
})
