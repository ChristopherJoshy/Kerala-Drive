import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BodyDamage,crush} from '../src/damage.ts'
import {CameraBoom,releaseOrbit} from '../src/cameraBoom.ts'
import {renderRatio} from '../src/lighting.ts'
import {wheelPedal,mouseAxis,rimLock,wheelAxis,assist,TouchWheel,steerToward,displayWheel} from '../src/steering.ts'
import {depressions,fieldSize,pitDepth,wheelContact} from '../src/surface.ts'
import {playerModel,wheels,removeModel} from '../src/vehicles.ts'
import {playerCars} from '../src/vehicleCatalog.ts'
import {Driver} from '../src/drive.ts'

test('keyboard rim crosses both locks smoothly without changing the road steering axis',()=>{
 for(const hz of [15,30,60,120,144]){
  let x=0
  for(const [target,full] of [[1,true],[-1,true],[0,true],[1,false],[0,false]]){
   for(let i=0;i<3*hz;i++){
    const next=displayWheel(x,target,1/hz,full)
    assert.ok(Math.abs(next-x)*450<=32.0001)
    assert.ok((next-x)*(target*(full?1:.4)-x)>=0)
    x=next
   }
   assert.equal(x*450,target*(full?450:180))
  }
 }
})

test('chase arm clears a wall inside the old blind spot, then smoothly recovers',()=>{
 const boom=new CameraBoom()
 const sweep=(floor,wall)=>boom.update(0,0,0,1,0,8,3,1/60,floor,wall)
 const clear=()=>false,flat=()=>0
 assert.equal(sweep(flat,clear),8)
 const hit=sweep(flat,(x,z,r)=>x-r<=-1.5)
 assert.ok(hit<1.5&&hit>0)
 const release=sweep(flat,clear)
 assert.ok(release>hit&&release<2.5)
 for(let i=0;i<90;i++)sweep(flat,clear)
 assert.ok(boom.distance>7.95)
 const bank=sweep(x=>x< -3?10:0,clear)
 assert.ok(bank<3)
 boom.reset()
 sweep(x=>-x*.42,clear)
 assert.ok(boom.height>=8*.42+.44)
 assert.equal(releaseOrbit(.5,0),.5)
 assert.equal(releaseOrbit(.5,4),0)
})

test('touch wheel unwraps 900 degrees, holds at the stops and can reverse immediately',()=>{
 const wheel=new TouchWheel()
 const at=i=>[Math.cos(i*Math.PI/8),Math.sin(i*Math.PI/8)]
 wheel.start(...at(0),false)
 for(let i=1;i<=20;i++){
  wheel.move(...at(i))
  assert.ok(Math.abs(wheel.value*450-i*22.5)<1e-6)
 }
 wheel.move(...at(21))
 assert.equal(wheel.value,1)
 for(let i=20;i>=-19;i--)wheel.move(...at(i))
 assert.ok(Math.abs(wheel.value+1)<1e-6)
 wheel.move(0,0);wheel.move(1,0)
 assert.ok(Math.abs(wheel.value+1)<1e-6)
 wheel.start(0,0,false);wheel.move(.3,.8)
 assert.equal(wheel.value,.3)
 wheel.start(-.7,.2,true)
 assert.equal(wheel.value,-.7)
 for(const hz of [30,60,120]){
  let x=0
  for(let i=0;i<hz*.5;i++)x=steerToward(x,1,1/hz)
  assert.equal(x,1)
  for(let i=0;i<hz*.3;i++)x=steerToward(x,0,1/hz)
  assert.equal(x,0)
 }
})

test('wheel, mouse, pedal and steering assistance inputs are bounded',()=>{
 assert.equal(2*rimLock*180/Math.PI,900)
 assert.equal(mouseAxis(500,1000),0)
 assert.equal(mouseAxis(0,1000),-1)
 assert.equal(mouseAxis(1000,1000),1)
 assert.equal(wheelAxis(NaN),0)
 assert.equal(wheelAxis(1.4),1)
 assert.equal(wheelPedal(),0)
 assert.equal(wheelPedal(1),0)
 assert.equal(wheelPedal(-1),1)
 assert.equal(assist(0,.5,1).turn,1)
 assert.ok(assist(32,.3,1).throttle<.6)
})

test('high DPI budget limits the adaptive buffers and preserves native resolution',()=>{
 assert.equal(renderRatio('Auto',false,1920,1080,1),1)
 assert.equal(renderRatio('Native',false,1920,1080,2),2)
 assert.ok(renderRatio('Auto',true,844,390,3)**2*844*390<=1_050_001)
})

test('a dry pothole drops one tyre a few cm, matching the wet surface coordinates',()=>{
 const i=depressions.indexOf(255)
 assert.ok(i>=0)
 const x=i%fieldSize/4,z=Math.floor(i/fieldSize)/4
 const ground={surface:()=>0}
 for(const rain of [0,1]){
  const p=wheelContact(ground,{x:x+.8,y:0,z:z+1.2,a:0},rain,false,2.5,.8,1.2)
  assert.ok(p.wheels[0]<-.049&&p.wheels[0]>-.063)
  if(rain)assert.ok(p.pool>.1)
 }
 assert.equal(pitDepth(.86),0)
})

test('a wheel climbing a pothole lip kicks the correct corner once and settles',()=>{
 function cross(indices,speed){
  const d=new Driver()
  const hits=[]
  d.speed=speed
  const input={gas:0,brake:0,turn:0,slide:false,boost:false}
  const step=depth=>{
   const pits=[0,0,0,0]
   for(const i of indices)pits[i]=depth
   d.move(input,1,0,false,0,0,0,0,0,{wheels:pits.map(n=>-n),centre:0,grade:0,bank:0,front:1.4,rear:1.4,halfTrack:.81,pits,height:-depth*indices.length/4})
   if(d.roadHit)hits.push([d.roadHit,d.hitSide,d.hitRear])
  }
  for(const depth of [0,.026,.055,.042,.022,.03,.01,0])step(depth)
  const roll=d.roll,up=d.verticalSpeed
  for(let i=0;i<150;i++)step(0)
  assert.ok(Math.abs(d.verticalSpeed)<.01)
  return {roll,up,hits}
 }
 const left=cross([0],19),right=cross([1],19),both=cross([0,1],19)
 assert.ok(left.roll<0&&right.roll>0)
 assert.equal(both.roll,0)
 assert.ok(both.up>left.up*1.6)
 assert.equal(left.hits.length,1)
 assert.deepEqual(left.hits[0].slice(1),[-1,false])
 assert.deepEqual(cross([3],12).hits[0].slice(1),[1,true])
 assert.ok(cross([0],4).hits[0][0]<left.hits[0][0])
 assert.equal(cross([0],0).hits.length,0)
})

test('all player models deform only their own geometry, rotate the rim and fully repair',async()=>{
 for(const {id} of playerCars)for(const low of [false,true]){
  const car=await playerModel(id,low)
  const rim=car.getObjectByName('steering_wheel')
  const rest=rim.quaternion.clone()
  wheels(car,.55,0,false,undefined,1,1/60,false,undefined,1)
  assert.ok(Math.abs(rim.quaternion.angleTo(rest)-Math.PI/2)<.0001,id)
  const body=new BodyDamage(),paint=car.children[0].children.find(mesh=>mesh.name==='paint')
  const shared=paint.geometry,pristine=shared.attributes.position.array.slice()
  body.attach(car,low)
  const zones=crush([0,0,0,0],23,-.75,false,low)
  assert.ok(zones[0]>zones[1]&&zones[2]===0&&zones[3]===0)
  assert.deepEqual(crush(zones,3,0,true,low),zones)
  body.apply(zones)
  assert.ok(body.severity>0)
  assert.ok(paint.geometry!==shared,id)
  assert.ok(pristine.some((v,i)=>Math.abs(v-paint.geometry.attributes.position.array[i])>.012),id)
  assert.deepEqual(shared.attributes.position.array,pristine)
  body.apply()
  assert.equal(body.severity,0)
  assert.equal(paint.geometry,shared)
  removeModel(car)
 }
})

test('severe damage reduces available power and steering lock',()=>{
 const run=damage=>{
  const d=new Driver()
  d.damage=damage
  for(let i=0;i<180;i++)d.move({turn:0,gas:1,brake:0,slide:false,boost:false},1,0,false)
  const speed=d.speed
  d.place(0,0,0)
  for(let i=0;i<24;i++)d.move({turn:1,gas:0,brake:0,slide:false,boost:false},1,0,false)
  return {speed,steer:d.steer}
 }
 assert.ok(run(1).speed<run(0).speed*.9)
 assert.ok(run(1).steer<run(0).steer)
})
