import test from 'node:test'
import assert from 'node:assert/strict'
import {snapshot,interpolate,MotionTrack} from '../src/snapshot.ts'
import {WorldClock} from '../src/clock.ts'
import {Replay} from '../src/replay.ts'

test('timed motion packets preserve sample age and reject a mismatched stride',()=>{
 const packet=Uint8Array.from(Buffer.from('0201e80387d6120000010203040504f07b43004834a2ff4704fc4ebbfe7ff80ce02e1aff8f00','hex'))
 const {peers,tick}=snapshot(packet.buffer)
 assert.equal(tick-peers[0].age,1234567-143)
 assert.equal(snapshot(packet.slice(0,-2).buffer),undefined)
})
test('shared clock expands ticks across wrap and rebases after sleep',()=>{
 const clock=new WorldClock(),epoch=2**32*420
 clock.sync(epoch,90,110)
 assert.equal(clock.now(130),epoch+30)
 assert.equal(clock.timestamp(0xfffffffb),epoch-5)
 assert.equal(clock.timestamp(3),epoch+3)
 clock.sync(epoch+550,115,615)
 assert.equal(clock.now(620),epoch+520)
 clock.sync(epoch+3600000,630,650)
 assert.equal(clock.now(645),epoch+3600005)
 assert.ok(clock.renderTime(658)>clock.renderTime(655))
})
test('a gap in moving traffic neither restarts on duplicates nor freezes on a good prediction',()=>{
 const track=new MotionTrack(),out={}
 const pose=z=>({id:'other',x:0,z,a:0,speed:10,model:'bus'})
 track.push(pose(0),0)
 track.push(pose(-1),100)
 track.push(pose(50),100)
 track.push(pose(55),90)
 track.sample(out,50);assert.equal(out.z,-.5)
 track.sample(out,120);assert.equal(out.z,-1.2)
 track.push(pose(-2),200)
 track.sample(out,140);assert.ok(Math.abs(out.z+1.4)<1e-6)
 track.sample(out,500)
 assert.ok(out.z<=-2&&out.z>=-3.2)
 const end=out.z
 track.sample(out,1500);assert.equal(out.z,end)
 track.push(pose(-8800),1600)
 track.sample(out,1600);assert.equal(out.z,-8800)
})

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
