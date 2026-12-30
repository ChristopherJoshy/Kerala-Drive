import test from 'node:test'
import assert from 'node:assert/strict'
import {PassengerTrip,busService,closestActivities} from '../src/excursions.ts'
import {dispatch,pursuitRange,Pursuit} from '../src/pursuit.ts'
import {Resolution} from '../src/resolution.ts'
import {contact,contactShape} from '../src/contact.ts'

test('the ticket clock follows distance along uneven road segments, including time corrections',()=>{
 const ride=new PassengerTrip({path:[[0,0],[0,-10],[90,-10]],departedAt:1000,arrivesAt:11000})
 assert.equal(ride.position(999).speed,0)
 assert.deepEqual(ride.position(6000),{x:40,z:-10,a:Math.PI/2,speed:10})
 assert.deepEqual(ride.position(1500),{x:0,z:-5,a:0,speed:10})
 assert.deepEqual(ride.position(11111),{x:90,z:-10,a:Math.PI/2,speed:0})
})

test('the jobs menu finds one nearest site per profession and hides drop-offs',()=>{
 const places=['dealer','pizza','dropoff','dealer','pizza'].map((kind,i)=>({kind,x:5-i,z:0}))
 assert.deepEqual(closestActivities(places,{x:0,z:0}),[places[4],places[3]])
})

test('private boarding stops keep the same bus and its actual final destination',()=>{
 const mission={kind:'bus',from:'a',to:'pickup',destination:'b',operator:'private',stop:1}
 const first=busService({mission})
 assert.equal(first.destination,'b')
 assert.equal(first.operator,'private')
 assert.deepEqual(busService({mission:{...mission,to:'b',stop:2}}),first)
 assert.equal(busService({ticket:{from:'a',to:'b'}}).operator,'ksrtc')
 assert.equal(busService({mission:{kind:'chai',from:'a',to:'b'}}),undefined)
})

test('private passenger service stops at its pickup and moves again after boarding',()=>{
 const ride=new PassengerTrip({path:[[0,0],[0,-100]],departedAt:1000,arrivesAt:15000,
  holdAt:6000,resumeAt:10000,holdProgress:.5,operator:'private'})
 assert.deepEqual(ride.position(8000),{x:0,z:-50,a:0,speed:0})
 assert.deepEqual(ride.position(11000),{x:0,z:-60,a:0,speed:10})
})

test('responding police close on a stopped suspect, avoid ramming and release the timer when they move',()=>{
 const target={x:0,y:10,z:0,speed:0}
 const car=new Pursuit({x:0,y:10,z:45},target)
 const tick=()=>car.advance(target,1/60,()=>10,()=>false)
 for(let i=0;i<600;i++)tick()
 assert.ok(car.stopped>2)
 assert.ok(car.z>=5.25&&car.z<8)
 target.speed=10
 tick()
 assert.equal(car.stopped,0)
 target.speed=0
 target.y=16
 tick()
 assert.equal(car.stopped,0)
})

test('three pursuit units dispatch at spaced road positions and back off during the search',()=>{
 const target={x:0,y:0,z:0,a:0,speed:32}
 const road={x:0,z:-200,dx:0,dz:1,length:400,index:0,road:['r',6,0,'',1,[0,-200,0,200]]}
 const atlas={road:()=>({s:road}),surface:()=>0,blocked:()=>false,water:()=>false}
 const units=[]
 for(let slot=0;slot<3;slot++)units.push(dispatch(atlas,target,slot,units))
 assert.deepEqual(units.map(unit=>unit.slot),[0,1,2])
 for(const [i,unit] of units.entries()){
  assert.ok(pursuitRange(unit,target)>25)
  for(const earlier of units.slice(0,i))assert.ok(pursuitRange(unit,earlier)>=16)
 }
 const rear=units[2]
 for(let i=0;i<130;i++)rear.advance(target,.016,()=>0,()=>false,units,true)
 assert.ok(rear.velocity<=16&&rear.velocity>0)
})

test('adaptive rendering ignores single stalls, sheds resolution, then recovers',()=>{
 const size=new Resolution()
 size.scale=.7
 assert.equal(size.measure(50,120),false)
 assert.equal(size.measure(120,120),false)
 assert.equal(size.measure(80,120),false)
 assert.equal(size.measure(75,120),true)
 assert.equal(size.scale,.6)
 for(let i=0;i<4;i++)size.measure(120,120)
 assert.equal(size.scale,.7)
})
test('Auto protects native detail at 60 Hz and limits reductions on a faster display',()=>{
 const quality=new Resolution()
 for(let i=0;i<5;i++){
  for(let j=0;j<60;j++)quality.frameInterval(1/60)
  quality.auto(60)
 }
 assert.equal(quality.scale,1)
 for(let i=0;i<8;i++){
  for(let j=0;j<40;j++)quality.frameInterval(1/120)
  quality.auto(74)
 }
 assert.equal(quality.scale,.8)
 assert.equal(quality.auto(43),false)
 assert.equal(quality.scale,.8)
 for(let i=0;i<8;i++)quality.auto(120)
 assert.equal(quality.scale,1)
})

test('the collision discs reach the nose of each enlarged body',()=>{
 for(const mode of ['sundown','bus','coconut','auto','truck']){
  const {width,reach}=contactShape(mode)
  const driver={mode,x:0,z:0,a:0}
  const chk=offset=>contact(driver,false,(_x,z,r)=>Math.abs(z+width+reach+offset)<r,[])
  assert.equal(chk(-.01),true)
  assert.equal(chk(.01),false)
 }
})
