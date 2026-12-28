import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chooseExit,curveSpeed,departure,follow,lane} from '../src/traffic.ts'
import {Atlas,signalPhase} from '../src/map.ts'

test('a station departure uses the centre of its one-way bay with a public exit',()=>{
 const atlas=new Atlas()
 atlas.water=()=>false
 const bus=['r',3.9,48,'',1,[0,0,0,-40,0,-65]]
 atlas.index(bus)
 assert.equal(departure(atlas,6,-20),undefined)
 atlas.index(['r',8,1,'Highway',2,[-40,-65,0,-65,40,-65]])
 const bay=departure(atlas,6,-20)
 assert.equal(bay.x,0)
 assert.equal(bay.z,-20)
 assert.equal(chooseExit(atlas.at(0,0).roads,0,0,0,-1,true,[]),undefined)
})

const curve=['r',9.4,1,'Bend',1,[0,0,0,-12,12,-12,40,-12]]
test('a driver can route around a queue without entering a one-way road backwards',()=>{
 const edge=(id,x,z,flags=1)=>({road:['r',9.4,flags,'',id,[0,0,x*20,z*20]],index:0,dx:x,dz:z})
 const roads=[edge(1,0,-1),edge(2,1,0),edge(3,0,1)]
 assert.equal(chooseExit(roads,0,0,0,-1,true,[]).track[4],1)
 assert.equal(chooseExit(roads,0,0,0,-1,true,[{x:-2,z:-12}]).track[4],2)
 const wrong=edge(4,0,1,17)
 wrong.road[5]=[0,-20,0,0]
 assert.equal(chooseExit([wrong],0,0,0,-1,false,[]),undefined)
})
test('left-hand lanes stay continuous through vertices and reverse direction',()=>{
 const a=lane(curve,0,1,12),b=lane(curve,2,1,0)
 assert.deepEqual(a,b)
 assert.ok(lane(curve,0,1,0).x<0)
 assert.ok(lane(curve,2,-1,12).x>0)
 assert.ok(curveSpeed(curve,0,1,11,true)<curveSpeed(curve,0,1,11,false))
})
test('a bus anticipates stops, brakes without reversing and re-starts gradually',()=>{
 const dt=1/60
 let gap=45,v=13
 for(let i=0;i<720;i++){
  const next=follow(v,15,gap,0,true,0,dt)
  assert.ok(next>=0&&next>=v-7.71*dt)
  v=next
  gap-=v*dt
 }
 assert.ok(gap>=1&&gap<2.5&&v<.05)
 assert.ok(follow(0,15,Infinity,0,true,0,dt)>0)
 assert.ok(follow(8,14,20,7,false,1,dt)<follow(8,14,20,7,false,0,dt))
})
test('opposing axes never get simultaneous green signals',()=>{
 for(let i=0;i<96000;i+=100)assert.ok(signalPhase(1,0,i)!==2||signalPhase(0,1,i)!==2)
})
