import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import {Barriers,breakKmh,impactSpeed} from '../src/contact.ts'
import {Windfall} from '../src/windfall.ts'
import {grove,trimGrove} from '../src/grove.ts'
import {StreetSigns} from '../src/wayfinding.ts'
import {Roadblock} from '../src/roadblock.ts'
import {finish} from '../encode.mjs'

const vehicle=(kmh,x=0,z=2.26)=>({x,y:6,z,a:0,speed:kmh/3.6,side:0})
test('impact uses actual closing speed, including reversing and sideways motion',()=>{
 const car=vehicle(72)
 assert.equal(impactSpeed(car,0,0,.2),20)
 assert.equal(impactSpeed({...car,speed:-20},0,0,.2),0)
 assert.equal(impactSpeed({...car,speed:-20,z:-car.z},0,0,.2),20)
 assert.equal(impactSpeed({...car,side:8},1,car.z,.2),8)
 assert.equal(impactSpeed({...car,mode:'walk'},0,0,.2),0)
 assert.equal(impactSpeed({...car,y:0,z:1.85},0,0,.2),20)
})
for(const kind of ['palm','tree'])test(kind+' only yields at its rated direct speed',()=>{
 const atlas={road:()=>({edge:5}),water:()=>false,landuse:()=>'yard',blocked:()=>false,
  surface:()=>6,at:()=>({roads:[]}),trees:{'0_0':[[12,12,kind,12]]}}
 const tree=finish(grove(atlas,0,0,false,false)),fall=new Windfall()
 tree.userData.x=tree.userData.z=0
 fall.attach(tree,0,0,0)
 const strike=speed=>fall.strike(vehicle(speed,12,14.26),new Map([['tile',tree]]),1,atlas.surface)
 assert.equal(strike(breakKmh[kind]-.1),0)
 assert.ok(strike(breakKmh[kind])>0)
 assert.equal(strike(85),0)
})
test('only the struck lamp folds, even after the instance list is compacted and reloaded',()=>{
 const road=['r',14,1,'Street',2,[0,62,128,62]]
 const segment={road,x:0,z:62,dx:1,dz:0,index:0,length:128}
 const atlas={landuse:()=>'u',road:()=>({edge:2.65}),surface:()=>6,water:()=>false,
  at:()=>({roads:[segment]}),blocked:()=>false,satellite:{canopy:()=>0}}
 const fall=new Windfall()
 function load(now){
  const g=finish(grove(atlas,0,0,false,true))
  g.userData.x=g.userData.z=0
  fall.attach(g,0,0,now)
  return g
 }
 const g=load(0),groups=new Map([['tile',g]])
 const [lamp,other]=g.userData.trunks.filter(t=>t.kind==='lamp')
 const {x,z}=lamp
 const strike=speed=>fall.strike(vehicle(speed,x,z+2.26),groups,1,atlas.surface)
 assert.equal(strike(39.9),0)
 assert.ok(g.userData.barriers.hits(x,z,.4,6))
 assert.ok(strike(40)>0)
 assert.equal(strike(100),0)
 fall.update(3)
 trimGrove(g,290,62)
 for(const tile of [g,load(5)]){
  trimGrove(tile,x,z)
  const mesh=tile.getObjectByName('Street lights')
  assert.ok(mesh.instanceMatrix.array[6]<-.96)
  assert.ok(!tile.userData.barriers.hits(x,z,.4,6))
  assert.ok(tile.userData.barriers.hits(other.x,other.z,.4,6))
 }
})
test('knocking down a sign clears both posts, preserves its neighbours and persists on reload',()=>{
 const signs=new StreetSigns()
 function load(){
  const group=new T.Group(),barriers=new Barriers()
  const posts=[-1,1].map(x=>barriers.add(x,0,x,0,.064,6))
  const geometry=new T.BoxGeometry(3,.8,.1).translate(0,8,0)
  barriers.add(6,0)
  signs.attach(group,geometry,[{x:0,y:6,z:0,dx:0,dz:-1,start:0,end:24,posts}],0,0)
  return {hit:group.userData.hitSign,barriers,positions:geometry.attributes.position}
 }
 const {hit,barriers,positions}=load(),now=performance.now()*.001
 assert.equal(hit(vehicle(14.9,1),now),0)
 assert.equal(hit({...vehicle(75,1),y:9},now),0)
 assert.ok(barriers.hits(-1,0,.5,6))
 assert.ok(hit(vehicle(15,1),now)>0)
 assert.equal(hit(vehicle(75,1),now),0)
 signs.update(now+1)
 assert.ok(positions.getY(0)<6.3)
 for(const tile of [barriers,load().barriers]){
  assert.ok(!tile.hits(-1,0,.5,6)&&!tile.hits(1,0,.5,6))
  assert.ok(tile.hits(6,0,.5,6))
 }
})
test('police leave a passing lane and avoid bridges, barricades break at 30 km/h',()=>{
 const scene=new T.Scene(),origin={x:0,z:0},block=new Roadblock()
 const s={road:['r',12,5,'Road',1,[0,0,0,-250]],index:0,x:0,z:0,dx:0,dz:-1,length:250}
 const map={road:()=>({s,edge:-6}),water:()=>false,blocked:()=>false,surface:()=>6}
 const spawn=t=>block.update(scene,origin,map,vehicle(80,0,0),t,true)
 spawn(0)
 assert.equal(scene.children.length,0)
 s.road[2]=1;spawn(2)
 assert.equal(scene.children.length,1)
 const model=scene.children[0]
 assert.ok(block.blocked(-3,-155,.6,6))
 assert.ok(!block.blocked(3,-155,.6,6)&&!block.blocked(-3,-155,.6,12))
 assert.equal(block.strike(vehicle(29.9,-3,-152.7),3),0)
 assert.ok(block.strike(vehicle(30,-3,-152.7),3)>0)
 assert.ok(!block.blocked(-3,-155,.6,6))
 origin.z=-120;spawn(4)
 assert.ok(Math.abs(model.rotation.x)>1.5&&Math.abs(model.position.z+37.2)<.01)
 block.clear()
 assert.ok(!model.visible)
})
