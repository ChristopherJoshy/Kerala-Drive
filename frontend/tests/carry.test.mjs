import test from 'node:test'
import assert from 'node:assert/strict'
import {Scene} from 'three/webgpu'
import {Driver} from '../src/drive.ts'
import {Barriers} from '../src/contact.ts'
import {launch,flightTime,shoreCrossing} from '../src/pedestrianContact.ts'
import {Pedestrians} from '../src/people.ts'

test('throw follows an arc, stops before a wall and clears rails and steep banks',()=>{
 const start={x:10,y:3,z:8,a:Math.PI/2}
 const arc=launch(start,()=>false,()=>3)
 assert.ok(arc(.12).y>arc(0).y)
 assert.equal(arc(flightTime).y,3)
 assert.ok(Math.abs(arc(2).x-14.32)<.001)
 const blocked=launch(start,(x,z,r)=>x+r>12,()=>3)
 assert.ok(blocked(2).x>11&&blocked(2).x<=11.69)
 const rail=new Barriers([10.32,6,10.32,10,.13,3,3,4096])
 const downhill=launch(start,(x,z,r,y)=>rail.hits(x,z,r,y,true),x=>x<12?3:-12,8)
 start.x=100
 assert.equal(downhill(0).x,10)
 assert.ok(downhill(downhill.duration*.25).y>3)
 assert.ok(downhill.duration>flightTime)
 assert.equal(downhill(4).x,18)
 assert.equal(downhill(4).y,-12)
})

test('walking, swimming, swimming fast, recovery and walking again',()=>{
 const d=new Driver()
 d.mode='walk'
 const move=boost=>{
  for(let i=0;i<240;i++)d.move({gas:1,brake:0,turn:0,slide:false,boost},1,0,false)
  return Math.round(d.speed*100)
 }
 assert.equal(move(false),320)
 d.swimming=true
 assert.equal(move(false),182)
 assert.equal(move(true),285)
 d.place(2,3,0)
 assert.equal(d.swimming,false)
 assert.equal(move(false),320)
})

test('a walker can cross only a low shore rail, cars and solid objects still collide',()=>{
 let flags=1,level=5
 const map={road:x=>({edge:x,s:{road:['r',18,flags]}}),surface:()=>6,waterSurface:()=>level,waterArea:()=>['w']}
 const rail=new Barriers([.44,0,.44,10,.13,6,6,4096])
 const crest=shoreCrossing(map,.44,1,6)
 assert.ok(crest.y>6.7&&!crest.swimming)
 assert.equal(rail.hits(.44,1,.31,6),true)
 assert.equal(rail.hits(.44,1,.31,6,!!crest),false)
 rail.add(.44,1,.44,1,.18,6,6,8)
 assert.equal(rail.hits(.44,1,.31,6,!!crest),true)
 assert.ok(shoreCrossing(map,2.3,1,6).swimming)
 flags=5
 assert.equal(shoreCrossing(map,.44,1,6),undefined)
 flags=1
 level=1
 assert.equal(shoreCrossing(map,.44,1,6),undefined)
})

test('a carried pedestrian stays reserved and rejoins a sidewalk after release',()=>{
 const s={x:-120,z:0,dx:1,dz:0,index:0,length:240,road:['r',6,0,'Local',42,[-120,0,120,0]]}
 const atlas={road:()=>({s,edge:1}),nearSites:()=>[],blocked:()=>false,water:()=>false,
  surface:()=>0,at:()=>({roads:[s],stops:[]}),landuse:()=>'u'}
 const people=new Pedestrians(new Scene(),{atlas,blocked:()=>false,origin:{x:0,z:0}})
 const actor=people.crowd[0]
 actor.seed=33
 actor.route={points:[{x:0,z:4},{x:7,z:4}]}
 actor.world={x:0,y:0,z:4}
 assert.equal(people.takeNearby(4,0,4),undefined)
 const lift=people.takeNearby(0,0,4)
 assert.equal(lift.variant,0)
 assert.equal(people.takeNearby(0,0,4),undefined)
 assert.equal(actor.body.visible,false)
 lift.restore(3,0,4)
 assert.equal(actor.held,false)
 assert.deepEqual(actor.route.points[0],{x:3,z:4})
 lift.restore(6,0,4)
 assert.deepEqual(actor.route.points[0],{x:3,z:4})
})
