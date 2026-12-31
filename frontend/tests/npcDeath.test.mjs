import test from 'node:test'
import assert from 'node:assert/strict'
import {walkingPerson} from '../src/people.ts'
import {pose} from '../src/gestures.ts'
import {Pedestrians} from '../src/people.ts'
import {Scene} from 'three/webgpu'

test('only fatal vehicle hits on people report a new leaderboard event',()=>{
 const people=new Pedestrians(new Scene(),{
  atlas:{district:()=>undefined,water:()=>false},blocked:()=>false,origin:{x:0,z:0}
 })
 const events=[]
 people.onRoadKill=(...args)=>events.push(args)
 const car={x:0,y:0,z:0,a:0,speed:8.99}
 for(const seed of [1,2,3,4]){
  people.vendor(seed,0,0,-2)
  people.crowd[seed].body.visible=true
 }
 people.crowd[3].world.y=3
 people.crowd[4].world.y=3
 people.impact(car,.016)
 assert.deepEqual(events,[])
 car.speed=9
 people.crowd[3].world.y=0
 people.impact(car,.016)
 people.impact(car,.016)
 assert.deepEqual(events,[[3,0,0,-2]])
})

test('fatal pose settles into a still articulated posture',()=>{
 const actor=walkingPerson(2)
 pose(actor,'death',.15)
 const early=[...actor.arms.value.toArray(),...actor.posture.value.toArray()]
 pose(actor,'death',1.15)
 const settled=[...actor.arms.value.toArray(),...actor.posture.value.toArray()]
 assert.notDeepEqual(early,settled)
 assert.ok(settled.some(value=>Math.abs(value)>.1))
 pose(actor,'death',7)
 assert.deepEqual([...actor.arms.value.toArray(),...actor.posture.value.toArray()],settled)
})

test('player and dog carry restores clear reservations without walker-only rig fields',()=>{
 const land={
  atlas:{district:()=>undefined,road:()=>({s:undefined}),water:()=>undefined,surface:()=>0},
  blocked:()=>false,origin:{x:0,z:0}
 }
 const people=new Pedestrians(new Scene(),land)
 for(const seed of [0,1]){
  people.vendor(seed,0,0,0)
  const carried=people.takeNearby(0,0,0)
  assert.ok(carried,`seed ${seed} is available to carry`)
  carried.restore(0,0,0,false,3)
 }
})

test('fatal restore settles prone at ground height and clears the attack pose',()=>{
 const land={
  atlas:{district:()=>undefined,road:()=>({s:undefined}),water:()=>undefined,surface:()=>0},
  blocked:()=>false,origin:{x:0,z:0}
 }
 const people=new Pedestrians(new Scene(),land)
 people.vendor(0,2,0,3)
 const carried=people.takeNearby(2,0,3)
 carried.restore(2,0,3,false,6)
 people.next=10
 people.update(0,0,2)
 const actor=people.crowd[0]
 assert.ok(Math.abs(actor.body.rotation.x+Math.PI/2)<1e-8)
 assert.equal(actor.world.y,-.035)
 assert.equal(actor.punch,0)
 assert.equal(actor.attack.value,0)
})
