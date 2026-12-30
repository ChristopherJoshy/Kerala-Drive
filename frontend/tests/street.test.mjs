import test from 'node:test'
import assert from 'node:assert/strict'
import {Scene,Vector3,PerspectiveCamera} from 'three/webgpu'
import {WalkCamera} from '../src/walkCamera.ts'
import {obstructed,ShotEffects} from '../src/shotEffects.ts'
import {districtLife} from '../src/districtLife.ts'
import {walkingPerson,Pedestrians} from '../src/people.ts'
import {pose,oneShot,Encounters} from '../src/gestures.ts'
import {Driver} from '../src/drive.ts'
import {dustColour} from '../src/streetEffects.ts'
import {snackStand} from '../src/snackStand.ts'
import {playerCars} from '../src/vehicleCatalog.ts'
import {playerModel,wheels,removeModel} from '../src/vehicles.ts'

test('a jump leaves the ground once, follows gravity and lands without a hard fall',()=>{
 const d=new Driver()
 assert.equal(d.jump(),false)
 d.mode='walk';d.swimming=true
 assert.equal(d.jump(),false)
 d.swimming=false;d.y=56
 assert.equal(d.jump(),true)
 assert.equal(d.jump(),false)
 let high=0,impact=0,ticks=0
 while(!d.grounded&&ticks++<150){
  impact=d.walkFloor(56,ticks<4)
  high=Math.max(high,d.y-56)
 }
 assert.ok(high>.85&&high<.95)
 assert.ok(impact>4&&impact<4.4&&ticks>96&&ticks<110)
 assert.equal(d.y,56)
 assert.equal(d.jump(),true)
 d.place(0,0,0)
 assert.ok(d.grounded&&d.verticalSpeed===0)
})

test('all 14 district reactions move the rig and return to a neutral gait',()=>{
 const actor=walkingPerson(3)
 assert.equal(Object.keys(districtLife).length,14)
 const motions=new Set()
 for(const {gesture} of Object.values(districtLife)){
  assert.equal(oneShot(actor,gesture,.48),true)
  const sample=[...actor.arms.value.toArray(),...actor.posture.value.toArray()]
  assert.ok(sample.every(Number.isFinite)&&sample.some(v=>Math.abs(v)>.5))
  motions.add(JSON.stringify(sample))
  assert.equal(oneShot(actor,gesture,1.36),false)
  assert.equal(actor.arms.value.length()+actor.posture.value.length(),0)
 }
 assert.equal(motions.size,14)
 pose(actor,'cuff',1)
 assert.ok(actor.arms.value.x<0&&actor.posture.value.y<0)
 pose(actor,'fall',.55)
 assert.notEqual(actor.posture.value.z,0)
})

test('remember a witness, forget after 30 minutes and cap each local history',()=>{
 const a=new Encounters()
 for(let seed=0;seed<65;seed++)a.remember(seed,4,6,-1,200)
 assert.equal(a.get(0,201),undefined)
 assert.equal(a.get(64,201).x,4)
 assert.equal(a.get(64,1800200),undefined)
})
test('vendor reacts, chases and makes contact, then accepts returned snacks',()=>{
 const atlas={at:()=>({roads:[]}),surface:()=>0,immersion:()=>undefined,district:()=>'Kollam',road:()=>({}),water:()=>false}
 const people=new Pedestrians(new Scene(),{atlas,blocked:()=>false,origin:{x:0,z:0}})
 let hits=0
 people.onHit=()=>hits++
 people.vendor(4,3,0,0)
 const actor=people.crowd[4]
 people.update(0,0,.01,0)
 assert.equal(people.greet(0,0,0),'point')
 assert.equal(people.offend(0,0,5,0),1)
 for(let i=0;i<103;i++)people.update(0,0,1/60,0)
 assert.ok(actor.world.x<1.5&&hits===1)
 people.forgive(4,0,0)
 for(let i=0;i<140;i++)people.update(0,0,1/60,0)
 assert.equal(hits,1)
 assert.equal(people.memory.get(4).attitude,1)
 const original=people.reserve(4)
 original.restore(90,0,64,true)
 people.update(90,64,.02,0)
 assert.equal(actor.body.visible,true)
 assert.ok(people.nearestPerson(90,0,64).distance<1)
 const shop=snackStand(districtLife.Kollam)
 assert.equal(shop.goods.parent,shop.group)
 shop.group.traverse(o=>{if(o.isMesh)assert.ok(o.material.isMeshStandardMaterial&&o.material.roughnessMap)})
})
test('camera zoom keeps the centre ray stable and recovers from walls',()=>{
 const camera=new WalkCamera(),eye=new Vector3(),target=new Vector3(),forward=new Vector3(0,0,-1)
 const land={origin:{x:2000,z:4000},atlas:{surface:()=>0},blocked:()=>false}
 function frame(aim){
  camera.update(.25,land,new Vector3(),forward,eye,target,0,true,aim,false,false)
  const dir=target.clone().sub(eye)
  return eye.clone().addScaledVector(dir,(-10-eye.z)/dir.z)
 }
 const before=frame(false)
 assert.ok(frame(true).distanceTo(before)<.001)
 land.blocked=(x,z)=>z>=4001
 frame(false)
 assert.ok(eye.z<1)
 land.blocked=()=>false
 frame(false)
 assert.ok(eye.z>2&&eye.z<3.65)
})

test('cover stops shots, NPCs take damage and surface marks expire across origin shifts',()=>{
 const atlas={surface:()=>0,at:()=>({roads:[]}),immersion:()=>undefined,district:()=>'Kollam',road:()=>({}),water:()=>false}
 const land={atlas,blocked:x=>x>=2,origin:{x:0,z:0}}
 const start=new Vector3(0,1,0),dir=new Vector3(1,0,0)
 const stop=obstructed(land,start,dir,50)
 assert.ok(stop<=2&&stop>1.99)
 land.blocked=()=>false
 const people=new Pedestrians(new Scene(),land)
 people.vendor(4,3,0,0)
 people.update(0,0,.01,0)
 assert.equal(people.tag(start,dir,stop),undefined)
 assert.equal(people.sight(start,dir,50).distance,3)
 for(const hp of [66,32,0])assert.equal(people.tag(start,dir,50).health,hp)
 assert.equal(people.tag(start,dir,50),undefined)
 const fx=new ShotEffects(new Scene())
 fx.trace(start,new Vector3(stop,1,0),true)
 fx.update(.12,land.origin)
 assert.ok(fx.marks.visible&&fx.tracks.visible)
 fx.update(18,{x:12,z:8})
 assert.ok(!fx.tracks.visible&&Math.abs(fx.marks.instanceMatrix.array[12]-(stop-12))<.0001)
 fx.update(.01,land.origin)
 assert.equal(fx.marks.visible,false)
})

test('only unsupported high drops are fatal, water and stairs are safe',()=>{
 const d=new Driver()
 d.mode='walk';d.y=13
 assert.equal(d.walkFloor(12.75),0)
 assert.equal(d.walkFloor(0),0);assert.equal(d.grounded,false)
 let hit=0
 for(let i=0;i<230;i++)hit=Math.max(hit,d.walkFloor(0))
 assert.ok(hit>14&&d.grounded)
 d.y=40;d.swimming=true
 assert.equal(d.walkFloor(1),0)
 assert.equal(dustColour('asphalt',0,10,false),undefined)
 assert.equal(dustColour('grass',1,10,false),undefined)
 assert.equal(dustColour('earth',0,0,true),undefined)
 assert.notEqual(dustColour('earth',0,10,true),dustColour('earth',0,10,false))
})
test('all car cockpits keep double-size mirror glass, wheel clearance and a fitted console',async()=>{
 for(const {id} of playerCars){
  const car=await playerModel(id,false),hands=car.getObjectByName('cockpit_hands')
  for(const name of ['mirror_left','mirror_right','mirror_rear']){
   const pane=car.getObjectByName(name)
   assert.ok(pane.userData.width>=(name==='mirror_rear'?.52:.36),id)
   assert.ok(pane.userData.height>=(name==='mirror_rear'?.124:.148),id)
  }
  const [x,y,z]=car.userData.eye
  const camera=new PerspectiveCamera(76,16/9,.12,100)
  camera.position.set(x,y,z)
  camera.lookAt(x,y-.164,z-1)
  camera.updateMatrixWorld()
  car.updateMatrixWorld()
  const glass=car.getObjectByName('mirror_rear'),points=glass.geometry.attributes.position
  const sample=new Vector3()
  for(let i=0;i<points.count;i++){
   sample.fromBufferAttribute(points,i).applyMatrix4(glass.matrixWorld).project(camera)
   assert.ok(Math.abs(sample.x)<.94&&sample.y>0&&sample.y<.95,id+' rear glass cropped')
  }
  const driver=car.getObjectByName('occupant'),body=driver.geometry.attributes.position
  const rim=car.getObjectByName('steering_wheel')
  for(const side of [-1,1]){
   const grip=driver.worldToLocal(rim.localToWorld(new Vector3(side*hands.userData.radius,0,0)))
   let contacts=0
   for(let i=0;i<body.count;i++)if(sample.fromBufferAttribute(body,i).distanceTo(grip)<.05)contacts++
   assert.ok(contacts>=12,id+' seated driver misses rim')
  }
  const gauge=car.getObjectByName('instrument_cluster').getWorldPosition(new Vector3())
  const wheel=car.getObjectByName('steering_wheel').getWorldPosition(new Vector3())
  assert.ok(wheel.z-gauge.z>.155&&gauge.y<car.userData.eye[1]-.12,id)
  assert.ok(car.getObjectByName('console_display'),id)
  const lap=hands.getObjectByName('driver_lap')
  const gas=lap.getObjectByName('gas_foot'),brake=lap.getObjectByName('brake_foot')
  const pedal=gas.rotation.x,rest=brake.rotation.x
  hands.visible=true
  const initial=rim.quaternion.clone()
  const top=new Vector3(0,0,-1).applyQuaternion(initial)
  for(const turn of [-1,-.2,0,.2,1]){
   wheels(car,turn*.6,0,false,0,1,1/60,false,undefined,turn,Number(turn>0),Number(turn<0))
   const rotated=new Vector3(0,0,-1).applyQuaternion(rim.quaternion)
   assert.ok(Math.abs(rotated.x-Math.sign(turn))<1e-5,id+' direction')
   if(!turn)assert.ok(rotated.distanceTo(top)<1e-5)
   assert.equal(gas.rotation.x<pedal-.2,turn>0)
   assert.equal(brake.rotation.x<rest-.2,turn<0)
  }
  const cloth=lap.children.find(mesh=>mesh.name==='textile').geometry.attributes.position
  const sides=new Set()
  for(let i=0;i<cloth.count;i++){
   sample.fromBufferAttribute(cloth,i).applyMatrix4(lap.matrixWorld).project(camera)
   if(Math.abs(sample.x)<.6&&sample.y<0&&sample.y>-.99&&sample.z<1)sides.add(Math.sign(sample.x))
  }
  assert.equal(sides.size,2,id+' knees below field of view')
  removeModel(car)
 }
})
