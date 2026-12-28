import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Atlas,buildingKind,inside} from '../src/map.ts'
import {landmark} from '../src/landmarkFronts.ts'
import {buildTile} from '../src/worldGeometry.ts'
import {finish} from '../encode.mjs'

function flatMap(){
 const a=new Atlas(async path=>new Response(await readFile('public'+path)))
 a.height=()=>1
 return a
}

test('mapped school wings keep their own pins and use their actual building class',()=>{
 const a=flatMap(),name='Test School'
 const wing=x=>['b',0,[x,0,x+10,0,x+10,10,x,10],'school','flat','','',name]
 const list=[wing(0),wing(19)]
 a.cells.set('0_0',list)
 const pins=[5,24].map(x=>[x,5,name,'','School','',''])
 a.sites.set('0_0',pins)
 for(const f of list)a.index(f)
 a.attachSites('0_0')
 for(const [i,h] of list.entries())assert.equal(a.buildingSites.get(h),pins[i])
 const single=wing(40)
 a.buildingProfile=()=>({height:3.5})
 assert.equal(a.buildingHeight(single,'School',1100),3.5)
 single[1]=6.4
 assert.equal(a.buildingHeight(single,'School',1100),6.4)
 for(const [tag,kind] of [['school','School'],['kindergarten','School'],['university','College'],['hospital','Hospital'],['college','College']]){
  single[3]=tag
  assert.equal(buildingKind(single),kind)
  const {parts}=finish(buildTile(a,0,0,[single]))
  assert.ok(parts.has('plaster')&&parts.has('glazing')&&!parts.has('buildings'))
 }
})

test('the statewide supplement has valid rings and retains a single owner per building',async()=>{
 const a=flatMap()
 await a.loadComplexes()
 const seen=new Set()
 let courts=0
 for(const [key,[remove,add]] of Object.entries(a.complexes)){
  const old=remove.map(r=>['b',0,r])
  const next=a.tileFeatures(key,old)
  assert.equal(next.length,add.length)
  for(const h of next){
   const ring=h[2]
   assert.equal(key,Math.floor(ring[0]/1024)+'_'+Math.floor(ring[1]/1024))
   const id=ring.join(',')
   assert.ok(!seen.has(id))
   seen.add(id)
   for(const path of [ring,...h[8]??[]]){
    assert.ok(path.length>=6&&path.length%2===0&&path.every(Number.isFinite))
   }
   for(const hole of h[8]??[]){
    // A valid inner ring may touch an exterior vertex (cell 63_1).
    for(let k=0;k<hole.length;k+=2){
     const x=hole[k],z=hole[k+1]
     assert.ok(inside(ring,x,z)||ring.some((v,j)=>j%2===0&&v===x&&ring[j+1]===z))
    }
    courts++
   }
  }
 }
 assert.ok(seen.size>=1400&&courts>=900)
 const shared=a.tileFeatures('-86_-221',[]).filter(h=>h[2][0]===-88006.2&&h[2][1]===-226250)
 assert.equal(shared.length,1)
 assert.equal(shared[0][8].length,4)
})

test('CET courtyard stays open in roof, collision, imagery and preview after indoor corridors are excluded',async()=>{
 const a=flatMap()
 await a.loadComplexes()
 const road=id=>['r',4,0,'',id,[99525.4,160836.1,99525.1,160834,99488,160838.1]]
 const key='97_157'
 const tile=a.tileFeatures(key,[road(1535787373),road(801937097)])
 assert.deepEqual(tile.filter(f=>f[0]==='r').map(f=>f[4]),[801937097])
 const h=tile.find(h=>h[7]==='Department of Computer Science and Engineering')
 assert.equal(h[8].length,1)
 a.index(h)
 assert.ok(a.blocked(99511,160829,true))
 assert.ok(!a.blocked(99507,160848,true))
 assert.ok(!a.acceptHouse(['b',0,[99500,160844,99508,160844,99508,160852,99500,160852]]))
 a.satellite.building=(ring,within)=>{
  assert.ok(within(ring,99511,160829))
  assert.ok(!within(ring,99507,160848))
  return {height:9}
 }
 const {parts}=finish(buildTile(a,97,157,[h]))
 // The flat roof is concrete. Plaster also contains the projecting cornices.
 const mesh=parts.get('detail'),p=mesh.attributes.position
 let roofArea=0
 for(let i=0;i<mesh.index.count;i+=3){
  const v=Array.from(mesh.index.array.slice(i,i+3))
  if(!v.every(k=>Math.abs(p.getY(k)-12.23)<.001))continue
  const [x,y,z]=v.map(k=>[p.getX(k),p.getZ(k)])
  roofArea+=Math.abs((y[0]-x[0])*(z[1]-x[1])-(y[1]-x[1])*(z[0]-x[0]))/2
 }
 assert.ok(Math.abs(roofArea-2079)<1)
 h[2][0]=0
 assert.equal(a.tileFeatures(key,[]).find(f=>f[7]===h[7])[2][0],99479.8)
})

test('St Michael’s keeps its L-shaped building while the duplicate site outline is retired',()=>{
 const a=flatMap()
 const court=['b',0,[37786.4,54612,37791.9,54654.6,37836.8,54655.7,37832,54607.6],'school']
 const school=['b',0,[37792.6,54640.8,37791.9,54654.6,37826.9,54650.3,37827.1,54611,37819.3,54611,37819.2,54641],'school']
 assert.deepEqual(a.tileFeatures('36_53',[court]),[court])
 const tile=a.tileFeatures('36_53',[court,school])
 assert.deepEqual(tile,[school,['yard',[court[2]]]])
 a.index(tile[1])
 assert.equal(a.landuse(37811.9,54633.3),'yard')
 assert.equal(a.acceptHouse(['b',0,[37802.6,54639.7,37802.5,54629.5,37792.2,54622.6,37792.4,54639.8]]),false)
 assert.equal(landmark(school).kind,'thathampally')
 a.index(school)
 assert.ok(!a.blocked(37811.9,54633.3,true)&&a.blocked(37811.9,54644,true))
})

test('an access road opens a courtyard without leaving a solid collision or erasing the opposite wing',()=>{
 const a=flatMap()
 const h=['b',8,[0,0,40,0,40,40,0,40],'school','','','', '',[[10,10,30,10,30,30,10,30]]]
 a.index(['r',4,0,'',21,[-6,20,15,20]])
 a.index(h)
 a.fitFrontage(h)
 assert.ok(a.clearOfRoad(h))
 assert.ok(!a.blocked(4,20)&&!a.blocked(24,20)&&a.blocked(35,20)&&a.blocked(6,8))
})

test('photo elevations match the actual front edges, including the trimmed Palai forecourt',async()=>{
 const a=flatMap()
 await a.loadComplexes()
 const h=a.tileFeatures('77_29',[]).find(h=>h[7]==="St. Joseph's Block")
 assert.equal(landmark(h).face,4)
 a.index(['r',3.9,0,'',219490484,[79621.3,30226.1,79641.9,30260.1]])
 a.fitFrontage(h)
 const e=landmark(h)
 assert.equal(e.kind,'sjcet')
 assert.equal(h[2][e.face*2],79661.9)
 const hospital=['b',0,[101997.3,167445.9,101981.2,167420.6,102042,167382.5,102039.3,167378.3,102077.7,167354.3],'hospital']
 assert.equal(landmark(hospital).kind,'ananthapuri')
 a.height=(x,z)=>z>167400?14:8
 assert.equal(a.foundation(hospital),8.23)
 assert.equal(landmark(['b',0,[23439.4,-18240.8],'school']).kind,'vadakkekara')
})

test('an irregular tiled home has a watertight projected roof with no overhang across the yard',()=>{
 const a=flatMap()
 a.buildingProfile=()=>({height:5.5,roof:1})
 const ring=[0,0,16,0,16,6,6,6,6,15,0,15]
 for(const shape of ['', 'hipped','flat']){
  const h=['b',0,ring,'house',shape]
  const g=finish(buildTile(a,0,0,[h])).parts.get('roof')
  if(shape==='flat'){assert.equal(g,undefined);continue}
  const p=g.attributes.position
  let area=0,peak=0
  for(let i=0;i<p.count;i+=3){
   const [v,w,t]=[i,i+1,i+2].map(k=>[p.getX(k),p.getZ(k)])
   peak=Math.max(peak,p.getY(i),p.getY(i+1),p.getY(i+2))
   assert.ok(inside(ring,(v[0]+w[0]+t[0])/3,(v[1]+w[1]+t[1])/3))
   area+=Math.abs((w[0]-v[0])*(t[1]-v[1])-(w[1]-v[1])*(t[0]-v[0]))*.5
  }
  assert.ok(Math.abs(peak-6.73)<.001)
  assert.equal(area,150)
 }
})
