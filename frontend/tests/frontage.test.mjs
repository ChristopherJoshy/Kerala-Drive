import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import {Atlas} from '../src/map.ts'
import {buildTile} from '../src/worldGeometry.ts'
import {dressFronts} from '../src/frontage.ts'
import {packNormals} from '../src/decodeChunk.ts'
import {finish} from '../encode.mjs'
import {splitBlocks} from '../src/districtGeometry.ts'

function street(hillside=false){
 const atlas=new Atlas()
 atlas.height=hillside?(x,z)=>1530+.18*z:()=>4
 atlas.coastDistance=()=>1000
 const home=['b',hillside?6.7:10,[10,10,34,10,34,23,10,23],hillside?'house':'commercial']
 const road=['r',10,1,'Market Road',1,[0,3.33,64,3.33]]
 const list=[road,home]
 for(const f of list)atlas.index(f)
 atlas.cells.set('0_0',list)
 const chunk=finish(buildTile(atlas,0,0,list))
 const run=()=>finish(dressFronts(atlas,'0_0',0,0,chunk,{x:20,z:6}))
 return {atlas,home,chunk,run,concrete:chunk.parts.get('detail')}
}

test('shop sunshades match the built windows and preserve packed normals and batch count',()=>{
 const {atlas,chunk,concrete:g,run}=street()
 const normal=new T.InterleavedBuffer(packNormals(g.attributes.normal.array),4)
 g.setAttribute('normal',new T.InterleavedBufferAttribute(normal,3,0,true))
 const before=g.attributes.position.array.slice(),indices=g.index.array.slice()
 const count=finish(splitBlocks(g)).length,materials=chunk.parts.size
 const glass=chunk.parts.get('glazing').attributes.position
 const heads=new Set()
 for(let i=0;i<glass.count;i+=4)if(glass.getZ(i)<10&&glass.getY(i)>7)heads.add(glass.getY(i+2))
 run()
 const {position:p,uv,color,normal:n}=g.attributes
 assert.equal(chunk.parts.size,materials)
 assert.equal(finish(splitBlocks(g)).length,count)
 assert.ok(n.isInterleavedBufferAttribute&&n.normalized)
 assert.deepEqual(p.array.slice(0,before.length),before)
 assert.deepEqual(g.index.array.slice(0,indices.length),indices)
 assert.ok(p.count>before.length/3)
 for(const a of [uv,n,color])assert.equal(a.count,p.count)
 let aligned=0
 for(let i=before.length/3;i<p.count;i++){
  const x=p.getX(i),z=p.getZ(i),y=p.getY(i)
  assert.ok(atlas.road(x,z).edge>.23)
  assert.ok(y>6.9,'keep the ground-floor display open')
  assert.ok(Math.hypot(n.getX(i),n.getY(i),n.getZ(i))>.98)
  if(z<9.2&&[...heads].some(h=>Math.abs(y-h-.188)<.001))aligned++
 }
 assert.ok(aligned>=4)
})

test('hill homes get stepped plinths, while designated landmarks keep their original facade',()=>{
 const {concrete:g,run,atlas,home}=street(true)
 const n=g.attributes.position.count,base=atlas.foundation(home)-.1
 atlas.buildingSites.set(home,[10,10,'General Hospital','','Hospital'])
 run()
 assert.equal(g.attributes.position.count,n)
 atlas.buildingSites.delete(home)
 run()
 const p=g.attributes.position,feet=new Set()
 for(let i=n;i<p.count;i++)if(p.getY(i)<base-.5)feet.add(p.getY(i).toFixed(2))
 assert.ok(feet.size>=3)
})
