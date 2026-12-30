import test from 'node:test'
import assert from 'node:assert/strict'
import {Atlas} from '../src/map.ts'
import {grove,trimGrove} from '../src/grove.ts'
import {Windfall} from '../src/windfall.ts'
import {trade} from '../src/shopArt.ts'
import {vergeSites} from '../src/streetscape.ts'
import {buildTile} from '../src/worldGeometry.ts'
import {finish} from '../encode.mjs'

test('street lights and planters have one tile owner and keep junctions, water and buildings clear',()=>{
 const road=['r',14,1,'Road',2,[60,62,198,62]]
 const segment={road,x:60,z:62,dx:1,dz:0,index:0,length:138}
 const sites=(overrides={})=>{
  const atlas={landuse:()=>'u',road:()=>({edge:2.65}),surface:()=>2,water:()=>false,blocked:()=>false,...overrides}
  return [0,128].flatMap(x=>[...vergeSites(atlas,new Set([segment]),x,0)])
 }
 const all=sites()
 assert.ok(all.some(s=>s.lamp)&&all.some(s=>!s.lamp))
 assert.equal(all.length,2*Math.round(segment.length/13))
 assert.equal(new Set(all.map(s=>s.x+','+s.z)).size,all.length)
 const [p]=all
 for(const obstruction of [
  {blocked:x=>Math.abs(x-p.x)<.1},
  {water:x=>Math.abs(x-p.x-1.32)<.1},
  {surface:x=>Math.abs(x-p.x+1.32)<.1?3:2},
  {road:x=>({edge:Math.abs(x-p.x-1.32)<.1?.5:2.65})}
 ])assert.deepEqual(sites(obstruction),all.slice(1))
 road[2]|=4
 assert.deepEqual(sites(),[])
})

test('all four broadleaf silhouettes retain their full crown across the distance blend',()=>{
 const atlas={
  road:()=>({edge:5}),water:()=>false,landuse:()=>'yard',blocked:()=>false,
  surface:()=>6,at:()=>({roads:[]}),trees:{'0_0':Array.from({length:4},(_,j)=>[12+j,12,'tree',12])}
 }
 const canopy=detail=>finish(grove(atlas,0,0,detail,false)).children.map(({geometry:g})=>{
  const {position:p,color:c}=g.attributes
  const foliage=new Set()
  for(let k=0;k<p.count;k++){
   if(c.getY(k)<=c.getX(k))continue
   foliage.add([p.getX(k),p.getY(k),p.getZ(k)].join(','))
  }
  if(!detail)assert.ok(g.index.count/3<700)
  return foliage
 })
 const near=canopy(true),far=canopy(false)
 assert.equal(far.length,4)
 far.forEach((crown,i)=>{
  assert.ok(crown.size>200)
  for(const vertex of crown)assert.ok(near[i].has(vertex))
 })
})

test('impact topples both palm detail levels, releases only its trunk and survives streaming',()=>{
 const atlas={
  road:()=>({edge:5}),water:()=>false,landuse:()=>'yard',blocked:()=>false,
  surface:()=>6,at:()=>({roads:[]}),trees:{'-1_0':[[-108,20,'palm',12],[-103,21,'palm',12]]}
 }
 const falls=new Windfall()
 function tile(detail,low,time){
  const g=finish(grove(atlas,-128,0,detail,low))
  g.userData.x=-128;g.userData.z=0
  falls.attach(g,-128,0,time)
  return g
 }
 const far=tile(false,false,0),near=tile(true,false,0)
 const groups=new Map([['near',near],['far',far]])
 const blocked=(g,x,z)=>g.userData.barriers.hits(x,z,.94,6)
 const angle=g=>g.userData.trunks[0].mesh.userData.source.matrices[0].elements[6]
 const car={x:-108,y:6,z:22.36,a:0,speed:2,side:0}
 assert.equal(falls.strike(car,groups,1,atlas.surface),0)
 car.speed=22;car.y=12
 assert.equal(falls.strike(car,groups,1,atlas.surface),0)
 assert.ok(blocked(far,-108,20))
 car.y=6
 assert.equal(falls.strike(car,groups,1,atlas.surface),22)
 assert.ok(car.speed<22&&car.speed>0)
 assert.ok(!blocked(far,-108,20)&&blocked(far,-103,21))
 assert.equal(falls.strike(car,groups,1,atlas.surface),0)
 assert.ok(falls.update(1.6))
 trimGrove(near,car.x,car.z)
 assert.ok(angle(near)<0&&angle(near)>-.9)
 assert.equal(angle(near),angle(far))
 assert.ok(Math.abs(near.userData.trunks[0].mesh.instanceMatrix.array[6]-angle(near))<1e-6)
 falls.update(3)
 assert.equal(falls.update(4),false)
 const reloaded=tile(false,true,16)
 assert.ok(angle(far)<-.95)
 assert.equal(angle(reloaded),angle(far))
 assert.ok(!blocked(reloaded,-108,20)&&blocked(reloaded,-103,21))
})

test('projecting signs face both approaches and stay within a verified shop setback',()=>{
 const a=new Atlas()
 a.height=()=>3
 const shop=['b',5,[10,11,26,11,26,21,10,21],'retail']
 a.index(shop)
 a.index(['r',6,0,'Bazaar',1,[0,3,46,3]])
 a.sites.set('0_0',[[22,13,'Hill Bakery','','Bakery'],[14,15,'Chemist','','Pharmacy']])
 a.attachTenants('0_0')
 const sign=finish(buildTile(a,0,0,[shop])).parts.get('signs')
 const {uv,position,normal}=sign.attributes
 const slots=new Set()
 assert.equal(position.count,16)
 for(let i=0;i<position.count;i++){
  assert.ok(position.getZ(i)>11-a.storefront(shop).depth&&position.getZ(i)<11)
  slots.add(Math.floor((1-uv.getY(i))*16))
  assert.ok(Math.abs(normal.getX(i))>.99)
 }
 assert.equal(normal.getX(0),-normal.getX(4))
 assert.deepEqual(slots,new Set([trade('Bakery').index,trade('Pharmacy').index]))
})
