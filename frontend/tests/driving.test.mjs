import test from 'node:test'
import assert from 'node:assert/strict'
import {Driver,step} from '../src/drive.ts'
import {Barriers,contact} from '../src/contact.ts'
import {Atlas,drivingWidth,xy,coordinates} from '../src/map.ts'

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
  assert.ok(Math.abs(d.steer)<.002&&Math.abs(d.yaw)<.04)
 }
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
 assert.equal(drivingWidth(6.5,1),9.4)
 assert.equal(drivingWidth(14,1),14)
 assert.equal(drivingWidth(1.6,8),1.6)
 const a=new Atlas()
 a.hospitals=[[4,7,'A'],[8,5,'B']]
 assert.equal(a.hospital(7,5)[2],'B')
})
