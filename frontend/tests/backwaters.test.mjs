import test from 'node:test'
import assert from 'node:assert/strict'
import {Atlas} from '../src/map.ts'
import {buildTile} from '../src/worldGeometry.ts'
import {meadow} from '../src/grove.ts'
import {ricePlot} from '../src/terrain.ts'
import {finish} from '../encode.mjs'

test('one water batch distinguishes sea-level lagoons, ocean and canals independently of height',()=>{
 const map=new Atlas()
 map.height=()=>1.5
 map.streamLevel=()=>0
 const features=[
  ['o',[[0,0,10,0,10,10,0,10]]],
  ['w',[[20,0,30,0,30,10,20,10]]],
  ['s',3,[40,0,40,10]]
 ]
 const {parts}=finish(buildTile(map,0,0,features))
 const {position,color}=parts.get('water').attributes
 const types=new Set()
 for(let i=0;i<position.count;i++){
  const x=position.getX(i)
  assert.equal(position.getY(i),0)
  assert.equal(color.getX(i),Number(x<15))
  assert.equal(color.getY(i),Number(x>35))
  types.add(color.getX(i)+2*color.getY(i))
 }
 assert.equal(types.size,3)
})

test('rice stays on shared soil rows across tile seams and off roads, bunds, buildings and water',()=>{
 const map={
  landuse:(x,z)=>z<12?'i':'t',surface:(x,z)=>3+.01*x+.03*z,
  road:x=>({edge:Math.abs(x-8)}),blocked:(x,z)=>x<-11&&z>1,water:(_,z)=>z<-10
 }
 const {width,length,skew,row}=ricePlot
 const full=new Set()
 for(const low of [false,true]){
  const plants=new Set()
  for(const ox of [-16,0])for(const oz of [-16,0]){
   const mesh=meadow(map,ox,oz,low).children.find(m=>m.geometry.userData.kind==='rice')
   assert.ok(mesh.material.isMeshStandardNodeMaterial&&mesh.material.roughnessNode)
   assert.equal(mesh.count,mesh.instanceMatrix.count)
   for(const {elements:m} of mesh.userData.source.matrices){
    const x=ox+m[12],z=oz+m[14],u=x+skew*z,v=z-skew*x
    assert.ok(x>=ox&&x<ox+16&&z>=oz&&z<oz+16)
    assert.ok(Math.abs(m[13]+.36-map.surface(x,z))<1e-6)
    assert.equal(map.landuse(x,z),'i')
    assert.ok(map.road(x,z).edge>=2&&!map.blocked(x,z)&&!map.water(x,z))
    assert.ok(Math.abs(u/row-Math.floor(u/row)-.5)<1e-7)
    assert.ok(Math.abs(u-width*(Math.floor(u/width)+.5))>=1.35)
    assert.ok(Math.abs(v-length*(Math.floor(v/length)+.5))>=1.35)
    const key=x.toFixed(4)+','+z.toFixed(4)
    assert.ok(!plants.has(key))
    plants.add(key)
    if(low)assert.ok(full.has(key))
    else full.add(key)
   }
  }
  assert.ok(plants.size>180)
  if(low)assert.ok(plants.size<full.size*.6)
 }
})
