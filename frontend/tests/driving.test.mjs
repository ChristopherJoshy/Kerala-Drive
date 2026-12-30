import test from 'node:test'
import assert from 'node:assert/strict'
import {Driver,step} from '../src/drive.ts'
import {Barriers,contact,walkingImpact,vehicleDistance} from '../src/contact.ts'
import {Atlas,drivingWidth,xy,coordinates} from '../src/map.ts'
import {wheelContact,wheelRoadContact} from '../src/surface.ts'

const forward={turn:0,gas:1,brake:0,slide:false,boost:false}
function run(d,t,input=forward,grip=1){
 for(let i=0;i<Math.round(t/step);i++)d.move(input,grip,0,false)
}
test('steering follows the player only, even during lateral slip',()=>{
 for(const side of [-8,8]){
  const d=new Driver()
  d.speed=22
  d.side=side
  d.yaw=.3*Math.sign(side)
  run(d,.1)
  assert.equal(d.steer,0)
  run(d,.1,{...forward,turn:-Math.sign(side)})
  assert.ok(d.steer*side<0)
 }
})
test('acceleration, shift, braking, reversing, and steering return',()=>{
 const d=new Driver()
 run(d,3)
 assert.ok(d.speed>20&&d.gear>1&&d.z<0)
 run(d,.6,{...forward,gas:0,brake:1})
 assert.ok(d.speed<19)
 run(d,3,{...forward,gas:0,brake:1})
 assert.ok(d.speed<0&&d.speed>=-10.1)
 d.place(0,0,0)
 run(d,1,{...forward,turn:1})
 assert.ok(d.steer>0&&d.x>0)
 run(d,1)
 assert.ok(Math.abs(d.steer)<.001)
})
test('brakes override boost and throttle, stop before reverse and retain wet grip limits',()=>{
 const stop=(grip,gas,slide=false)=>{
  const d=new Driver()
  d.speed=100/3.6
  const input={...forward,gas,brake:slide?0:1,boost:true,slide}
  for(let i=0;i<720&&d.speed>0;i++)d.move(input,grip,0,false)
  assert.equal(d.speed,0)
  const metres=-d.z
  run(d,.5,input,grip)
  assert.equal(d.speed,0)
  run(d,.4,input,grip)
  if(gas||slide)assert.equal(d.speed,0)
  else assert.ok(d.speed<0)
  return metres
 }
 const dry=stop(1.04,0)
 assert.ok(dry>27&&dry<32)
 assert.equal(stop(1.04,1),dry)
 assert.ok(stop(.76,0)>dry+7)
 assert.ok(stop(1.04,1,true)<50)
})
test('braking in reverse with the accelerator stops before launching forward',()=>{
 const d=new Driver()
 run(d,.5,{...forward,gas:0,brake:1})
 assert.ok(d.speed<-1)
 run(d,.6)
 assert.ok(d.speed>1)
})
test('wet grip reduces launch, manual gear stays selected',()=>{
 const a=new Driver(),b=new Driver()
 a.manual=true
 run(a,3)
 run(b,3,forward,.62)
 assert.equal(a.gear,1)
 assert.ok(a.speed>b.speed)
})
test('steering responds on power without killing acceleration or snapping on release',()=>{
 for(const grip of [1.04,.82,.65]){
  const d=new Driver()
  run(d,3,forward,grip)
  const speed=d.speed
  assert.ok(speed>(grip>=.82?22:17))
  run(d,.35,{...forward,turn:1},grip)
  assert.ok(d.speed>speed&&d.yaw>.35&&d.a>.075)
  run(d,.55,forward,grip)
  assert.ok(Math.abs(d.steer)<.002&&Math.abs(d.yaw)<.085)
  run(d,.68,forward,grip)
  assert.ok(Math.abs(d.yaw)<.020)
 }
})

const neutral={...forward,gas:0}
test('ABS modulates slip under hard braking and releases on lift, parking and reset',()=>{
 for(const power of ['petrol','turbo','electric']){
  const d=new Driver()
  d.power=power;d.speed=31
  run(d,.3,{...neutral,brake:.22},1.04)
  assert.equal(d.absActive,false)
  const samples=[]
  for(let i=0;i<100;i++){
   d.move({...neutral,brake:1},.72,0,false)
   samples.push(d.brakeSlip)
  }
  assert.ok(d.absActive&&d.speed<24)
  assert.ok(Math.max(...samples)<.21&&Math.max(...samples)>.14)
  assert.ok(samples.filter((v,i)=>v<samples[i-1]).length>12)
  d.move(neutral,.72,0,false)
  assert.equal(d.absActive,false)
  if(power==='electric'){
   // Lift-off regeneration still decelerates the wheels, with much lower
   // rolling slip. Applying power removes that remaining brake demand.
   assert.ok(d.regen>0&&d.brakeSlip<samples.at(-1)-.02)
   run(d,.14,neutral,.72)
   assert.ok(d.brakeSlip>0&&d.brakeSlip<.04)
   d.move(forward,.72,0,false)
  }
  assert.ok(!d.absActive&&d.brakeSlip===0)
  run(d,.3,{...neutral,brake:1},.72)
  assert.ok(d.absActive)
  d.place(0,0,0)
  assert.ok(!d.absActive&&d.brakeSlip===0)
 }
})
test('a wet highway swerve recovers with or without braking, while the handbrake permits drift',()=>{
 for(const side of [-1,1])for(const brake of [0,1]){
  const d=new Driver()
  d.speed=44
  let peak=0
  for(let i=0;i<240;i++){
   const patch=wheelContact({surface:()=>0},d,0,false,2.92,.93,1.47)
   d.move(i<96?{...neutral,turn:side,brake}:neutral,.74,0,false,0,0,0,0,0,patch)
   peak=Math.max(peak,Math.abs(d.side))
  }
  assert.ok(peak<4.5&&d.x*side>3)
  assert.ok(Math.abs(d.yaw)<.03&&Math.abs(d.side)<.22)
  const drift=new Driver()
  drift.speed=24
  run(drift,.7,{...neutral,slide:true,turn:side},.74)
  assert.ok(Math.abs(drift.side)>5&&!drift.absActive)
 }
})
function terrainStep(d,surface,input=neutral){
 const patch=wheelContact({surface},d,0,false)
 d.move(input,1.04,patch.grade,false,0,0,0,patch.bank,patch.bump,patch)
 return patch
}

test('wheel heights recover the mapped grade and bank at the selected deck',()=>{
 const levels=[]
 const surface=(x,z,deck)=>{levels.push(deck);return 100+.09*x-.16*z}
 const patch=wheelContact({surface},{x:0,y:100,z:0,a:0},0,false,3.4,.98)
 assert.ok(Math.abs(patch.grade-.16)<.004)
 assert.ok(Math.abs(patch.bank-Math.atan(.09))<.004)
 assert.deepEqual(levels,[100,100,100,100,100])
 assert.ok(patch.wheels[1]>patch.wheels[0]&&patch.wheels[0]>patch.wheels[2])
})

test('a tyre reaching the verge loses road surface progressively',()=>{
 const road={x:0,z:45,dx:0,dz:-1,length:90,road:['r',6,1,'Street',1,[0,45,0,-45]],index:0}
 const contact=x=>wheelRoadContact(road,{x,z:0,a:0},2.8,.88)
 assert.deepEqual(contact(0),{front:1,rear:1})
 assert.ok(contact(2.15).front<1&&contact(2.15).front>.5)
 assert.deepEqual(contact(4.5),{front:0,rear:0})
})

test('the chassis unloads over a fast crest and settles on the descending surface',()=>{
 const profile=(_x,z)=>9-.19*Math.sqrt(z*z+6)
 const drive=new Driver()
 drive.place(0,9,0);drive.y=profile(0,9);drive.speed=22
 let airtime=0,extraHeight=0,minLoad=1
 for(let i=0;i<490;i++){
  const patch=terrainStep(drive,profile)
  assert.ok(Number.isFinite(drive.y)&&drive.y>=patch.centre-.117)
  if(!drive.grounded){
   airtime+=step
   minLoad=Math.min(minLoad,drive.normalLoad)
  }
  extraHeight=Math.max(extraHeight,drive.y-patch.centre)
 }
 assert.ok(airtime>.1&&airtime<2)
 assert.ok(extraHeight>.15&&extraHeight<4.5)
 assert.ok(minLoad<.12&&drive.grounded)
 assert.ok(Math.abs(drive.y-profile(drive.x,drive.z))<.18)
})

test('airborne steering cannot instantly rotate lateral momentum',()=>{
 const drive=new Driver()
 drive.y=1.6;drive.speed=18;drive.side=4
 const originalSide=drive.side
 for(let i=0;i<24;i++)terrainStep(drive,()=>0,{...neutral,turn:1,brake:1})
 assert.equal(drive.grounded,false)
 assert.ok(Math.abs(drive.yaw)<.005)
 assert.ok(Math.abs(drive.side-originalSide)<.02)
 assert.ok(drive.speed>17.9)
})

test('a one-sided bump articulates the wheels and damps out without changing yaw',()=>{
 const profile=(x,z)=>x>0?.25*Math.exp(-((z/.85)**2)):0
 const drive=new Driver()
 drive.place(0,7,0);drive.speed=11
 let travel=0
 for(let i=0;i<410;i++){
  terrainStep(drive,profile)
  travel=Math.max(travel,Math.abs(drive.wheelTravel[1]-drive.wheelTravel[0]))
  assert.ok(drive.wheelTravel.every(offset=>Number.isFinite(offset)&&Math.abs(offset)<=.211))
 }
 assert.ok(travel>.08)
 assert.ok(Math.abs(drive.roll)<.025&&Math.abs(drive.yaw)<.02)
 assert.ok(Math.abs(drive.y)<.03)
})
test('a short steering input changes the path under power before 150 ms',()=>{
 for(const side of [1,-1]){
  const d=new Driver()
  d.speed=20;d.gear=2
  run(d,.14,{...forward,turn:side})
  assert.ok(side*d.yaw>.21&&side*d.x>.015)
 }
})
test('guardrail, post, building and rotated bus contacts',()=>{
 const barriers=new Barriers()
 barriers.add(-4,-2,4,-2)
 barriers.add(20,10)
 const hit=barriers.hits.bind(barriers)
 const d=new Driver()
 assert.equal(contact(d,false,hit,[]),true)
 assert.equal(contact(d,true,hit,[]),false)
 assert.equal(hit(20.85,10,.94),true)
 assert.equal(contact(d,false,(x,z)=>z>1,[]),true)
 const bus={id:'bus',x:6,z:0,a:Math.PI/2}
 assert.equal(contact(d,true,hit,[bus]),true)
 bus.z=6
 assert.equal(contact(d,true,hit,[bus]),false)
})
test('coordinate round trip, wider roads, stable paths and hospital search',()=>{
 assert.equal(coordinates(xy(10.099304,77.114137)),'10.09930° N  77.11414° E')
 assert.equal(drivingWidth(6.5,1),18.8)
 assert.equal(drivingWidth(14,1),28)
 assert.equal(drivingWidth(6.5,5),9.4)
 assert.equal(drivingWidth(6.5,5,[6.5,2,0]),6.5)
 assert.equal(drivingWidth(3,0),7.8)
 assert.equal(drivingWidth(1.6,8),1.6)
 const a=new Atlas()
 a.hospitals=[[4,7,'A'],[8,5,'B']]
 assert.equal(a.hospital(7,5)[2],'B')
})

test('a bus can push a walker clear, but never through a barrier or between bridge decks',()=>{
 const bus={id:'bus',x:0,y:12,z:0,a:0,velocity:14}
 const p={x:.13,y:12,z:-6.7,a:0}
 assert.equal(walkingImpact(p,{...bus,y:20},.016,()=>false),0)
 assert.equal(walkingImpact(p,{...bus,velocity:0},.016,()=>false),0)
 assert.equal(walkingImpact(p,bus,.016,()=>false),14)
 assert.ok(vehicleDistance(p.x,p.z,bus)>.31)
 p.x=-.14;p.z=-6.7
 walkingImpact(p,bus,.016,x=>x<-.7)
 assert.ok(p.x>=-.7&&p.x<-.14)
})
