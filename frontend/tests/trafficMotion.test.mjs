import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Scene} from 'three/webgpu'
import {Traffic,model} from '../src/vehicles.ts'
import {Atlas} from '../src/map.ts'
import {TrafficDriver} from '../src/trafficDriver.ts'
import {closingTraffic,steerTraffic,settleTraffic} from '../src/trafficMotion.ts'
import {walkPace,walkingPerson} from '../src/people.ts'

test('each nearby vehicle has steering wheels and samples its actual axles on a bridge incline',()=>{
 for(const id of ['auto','taxi','sedan','van','suv','truck','bus']){
  const body=model(id,0,id==='bus')
  const size=body.userData
  assert.ok(body.getObjectByName('wheel_fl'))
  assert.ok(body.getObjectByName('wheel_rr'))
  assert.equal(body.children[0].levels[1].object.getObjectByName('wheel_fl'),undefined)
  const samples=[]
  const map={surface:(x,z,y)=>{samples.push([x,z,y]);return y<7?1:12-.17*z+.028*x}}
  const pose=settleTraffic(map,{x:0,z:0,a:0,velocity:7,y:12},size,1/60,0,0,false)
  assert.ok(Math.abs(pose.y-12)<.012&&Math.abs(pose.pitch-Math.atan(.17))<.01)
  assert.ok(Math.abs(pose.roll-Math.atan(.028))<.012)
  assert.ok(samples.every(([,,y])=>y>7))
  assert.equal(samples[1][1],-size.frontAxle)
  assert.equal(samples[4][1],size.wheelbase-size.frontAxle)
 }
})

test('a displaced car steers back into its lane without translating sideways or rotating in place',()=>{
 const c={x:1.2,z:0,a:0,velocity:0}
 const aim={x:0,z:0,angle:0}
 steerTraffic(c,aim,2.8,false,.3,1/60)
 assert.equal(c.x,1.2);assert.equal(c.a,0)
 c.velocity=9
 for(let i=0;i<215;i++){
  const last={...c}
  steerTraffic(c,aim,2.8,false,.3,1/60)
  assert.ok(Math.abs(c.steer-last.steer)<=1.56/60)
  assert.ok(Math.abs(Math.hypot(c.x-last.x,c.z-last.z)-9/60)<.0001)
 }
 assert.ok(Math.abs(c.x)<.08)
})

test('drivers brake for an incoming crossing but allow a departing one and a flyover to pass',()=>{
 const c={x:0,z:0,y:0,a:0,velocity:12}
 const watch=(x,y)=>closingTraffic(c,0,-1,2,1,{x,y,z:-15},Math.PI/2,9,2,1)
 assert.ok(watch(-9,0)?.crossing)
 assert.equal(watch(-9,7),undefined)
 assert.equal(watch(1,0),undefined)
})

test('a driver can leave the vehicle, miss a moving target and recover the original seat',()=>{
 const c={x:0,z:0,a:0,y:4,velocity:0,id:'taxi',vehicle:model('taxi',1),reaction:'fight'}
 const land={origin:{x:0,z:0},blocked:()=>false,atlas:{surface:()=>4,immersion:()=>undefined}}
 const seat=c.vehicle.getObjectByName('occupant')
 const exit=TrafficDriver.exit(land,c),scene=new Scene()
 const driver=new TrafficDriver(scene,c,[exit.x,4,exit.z,0,0,0])
 const player={mode:'walk',x:exit.x+1,y:4,z:0},events=[]
 const tick=()=>driver.step(land,c,player,1/60,e=>events.push(e))
 assert.equal(seat.visible,false)
 tick()
 player.x+=5
 for(let i=0;i<40;i++)tick()
 assert.deepEqual(events,['swing'])
 for(let i=0;i<100;i++)tick()
 assert.deepEqual(events,['swing','swing','hit'])
 player.mode='gt'
 for(let i=0;i<145;i++)if(!tick())break
 assert.equal(tick(),false)
 driver.dispose()
 assert.equal(seat.visible,true)
 assert.equal(scene.children.length,0)
 land.blocked=()=>true
 assert.equal(TrafficDriver.exit(land,c),undefined)
})

test('remote driver poses render without applying a second impact or producing an extra driver',()=>{
 const map=new Atlas(),scene=new Scene()
 map.height=()=>4;map.coastDistance=()=>100
 map.index(['r',9,1,'',5,[0,30,0,-55]])
 const t=new Traffic(scene,{atlas:map,origin:{x:0,z:0}},{horn(){}})
 const p={x:1,z:0,a:0,speed:0,mode:'walk'}
 const car={id:'12345678-12345671',kind:'taxi',owner:'other',x:-2,z:0,y:4,a:0,v:0,road:5,dir:1,
  stamp:2000,reaction:'fight',pursuing:'other',until:3000,driver:[1,4,0,0,1,.7]}
 const events=[]
 t.onConfrontation=e=>events.push(e)
 for(let i=0;i<4;i++){
  t.sync('me',i,[car],p)
  t.update(.02,p,undefined,0,[],car.stamp)
  assert.equal(scene.children.length,2)
  car.stamp+=100
 }
 assert.deepEqual(events,[])
 assert.equal(t.publish('me').traffic.length,0)
 t.sync('me',5,[{...car,driver:undefined,reaction:'cooldown',pursuing:undefined}],p)
 assert.equal(scene.children.length,1)
 t.clear()
 assert.equal(scene.children.length,0)
})

test('walking and running share facial detail, hinged hands and planted feet in one draw',()=>{
 const actor=walkingPerson(2)
 const limbs=new Set(actor.body.geometry.attributes.limb.array)
 for(const bone of [-7,7,-4,4,5,8])assert.ok(limbs.has(bone))
 assert.equal(walkPace(0),0)
 assert.ok(walkPace(6.8)>walkPace(3.2)&&walkPace(3.2)>walkPace(1.5))
 assert.ok(actor.material.roughnessMap&&actor.material.positionNode)
 actor.material.dispose()
})

test('a fleeing NPC leaves the scene along its lane while a chase picks the target branch',()=>{
 const map=new Atlas(),scene=new Scene()
 map.height=()=>4;map.coastDistance=()=>100
 for(const road of [
  ['r',10,1,'Approach',10,[0,60,0,0]],['r',10,1,'Left',11,[0,0,-65,0,-130,0]],
  ['r',10,1,'Right',12,[0,0,65,0,130,0]]
 ])map.index(road)
 const t=new Traffic(scene,{atlas:map,origin:{x:0,z:0}},{horn(){}})
 const player={x:52,z:-2.35,y:4,a:Math.PI/2,speed:9,mode:'gt'}
 const car={id:'12345678-12345671',kind:'taxi',owner:'me',x:-2.35,z:55,y:4,a:0,v:6,road:10,dir:1,
  stamp:2000,reaction:'chase',pursuing:'me',until:19000}
 t.sync('me',1,[car],player)
 t.update(1/60,player,undefined,0,[],2000)
 assert.equal(t.cars[0].turn.track[4],12)
 t.sync('me',2,[{...car,reaction:'flee',pursuing:undefined}],player)
 for(let i=0;i<100;i++)t.update(1/60,player,undefined,0,[],2100+i*16)
 assert.ok(t.cars[0].z<44&&t.cars[0].velocity>6)
 assert.equal(t.cars[0].driver,undefined)
 t.clear()
})
