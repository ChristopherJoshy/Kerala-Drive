import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Atlas} from '../src/map.ts'
import {planTrafficTrip,trafficImpact} from '../src/traffic.ts'

test('an assigned trip follows connected road vertices and resumes from a handover',()=>{
 const atlas=new Atlas()
 const approach=['r',12,1,'Approach',10,[0,20,0,0]]
 const east=['r',12,17,'One-way east',11,[0,0,65,0,130,0]]
 const westWrong=['r',12,17,'One-way to junction',12,[-150,0,-50,0,0,0]]
 const north=['r',12,1,'North',13,[130,0,130,-80,130,-160,130,-240]]
 for(const road of [approach,east,westWrong,north])atlas.index(road)
 const trip=planTrafficTrip(atlas,approach,0,1,false,31,{x:130,z:-240})
 assert.deepEqual(trip.goal,{x:130,z:-240})
 assert.deepEqual(trip.steps.map(step=>step.track[4]),[11,11,13,13,13])
 assert.equal(planTrafficTrip(atlas,approach,0,1,false,31,{x:-150,z:0}),undefined)
 const handover=planTrafficTrip(atlas,east,2,1,false,777,trip.goal)
 assert.deepEqual(handover.steps.map(step=>step.track[4]),[13,13,13])
})

test('a wider bus can resolve a real crossing collision without hitting a separate deck',()=>{
 const car={x:0,z:0,y:0,a:0,velocity:0}
 const bus={x:0,z:8.2,y:0,a:0,velocity:12}
 const carSize={width:2.1,length:4.4,nose:2.2}
 const busSize={width:3,length:13,nose:6.5}
 assert.equal(trafficImpact(car,bus,carSize,busSize),true)
 assert.ok(bus.velocity<12)
 assert.ok(car.z<0)
 assert.equal(trafficImpact({x:0,z:0,y:9,a:0,velocity:0},bus,carSize,busSize),false)
})
