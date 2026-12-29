import test from 'node:test'
import assert from 'node:assert/strict'
import {snapshot,interpolate} from '../src/snapshot.ts'
import {Replay} from '../src/replay.ts'

test('motion-v1 decodes the Go sample, rejects partial packets and caps peer count',()=>{
 const wire='0101e80387d6120000010203040504f07b43004834a2ff4704fc4ebbfe7ff80ce02e1aff'
 const packet=Uint8Array.from(Buffer.from(wire,'hex'))
 assert.deepEqual(snapshot(packet.buffer),{tick:1234567,online:1000,peers:[{
  id:'AAECAwQF',model:'bus',x:44226.4,z:-61470,y:9.5,a:2.022,speed:-3.25,
  steer:1,pitch:-.08,roll:.12,spin:1.2,yaw:-.23
 }]})
 assert.equal(snapshot(packet.slice(0,-1).buffer),undefined)
 packet[14]=99
 assert.equal(snapshot(packet.buffer),undefined)
 const oversized=new Uint8Array(8+28*100)
 oversized.set([1,100])
 assert.equal(snapshot(oversized.buffer),undefined)
})

test('other drivers steer smoothly and wheels turn forward across wrapped and multi-turn packets',()=>{
 const a={model:'gt',x:0,z:0,a:0,spin:3.1,steer:-.2,speed:1}
 const out={}
 interpolate(out,a,{...a,spin:-3.1,steer:.4},.5,.05)
 assert.ok(Math.abs(out.spin-Math.PI)<.001)
 assert.ok(Math.abs(out.steer-.1)<.001)
 for(const speed of [-45,45]){
  interpolate(out,{...a,speed},{...a,speed,z:-speed*.05},.5,.05)
  assert.ok(Math.abs(out.spin-3.1-Math.sign(speed)*Math.PI)<.001)
 }
})

test('replay and peers cross the yaw wrap without spinning or overshooting stops',()=>{
 const a={x:44226.4,z:-61470,y:9.5,a:3.13,speed:18,pitch:0,roll:0,gear:3}
 const b={...a,a:-3.13}
 const middle={}
 interpolate(middle,a,b,.5,.05)
 assert.equal(middle.x,a.x)
 assert.equal(middle.z,a.z)
 assert.ok(Math.abs(middle.a-Math.PI)<.001)
 const replay=new Replay()
 const input={turn:0,gas:1,brake:0,slide:false,boost:false}
 for(let i=0;i<2160;i++)assert.ok(replay.record(i?a:b,input))
 assert.equal(replay.record(a,input),false)
 const saved=replay.pack()
 assert.equal(saved.length,45360)
 const copy=new Replay()
 copy.restore(saved)
 const q=copy.sample(1/24)
 assert.equal(q.z,a.z)
 assert.ok(Math.abs(Math.abs(q.a)-Math.PI)<.001)
 assert.equal(copy.sample(180),undefined)
 assert.throws(()=>copy.restore(saved.slice(1)))
})
