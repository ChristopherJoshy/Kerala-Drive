import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Box3,BoxGeometry,Group,Vector3} from 'three/webgpu'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {playerCars,selectedCar,vehicleScale} from '../src/vehicleCatalog.ts'
import {createPlayerVehicle,createTrafficVehicle,trafficVariant} from '../src/trafficModels.ts'
import {pedestrianContact} from '../src/pedestrianContact.ts'
import {model,playerModel,wheels,removeModel} from '../src/vehicles.ts'
import {person,walkerScale} from '../src/people.ts'
import {alignShade,Assembly,flashPolice} from '../src/vehicleSurfaces.ts'
import {wheelContact,traction} from '../src/surface.ts'
import {Driver} from '../src/drive.ts'
import {walkRoute} from '../src/pedestrianRoutes.ts'
import {animatedWheels,snapshot} from '../src/snapshot.ts'

test('indexed bodywork retains every face, normal and UV seam on flat and rounded panels',()=>{
 const a=new Assembly(),body=new Group()
 const size=[.6,.24,.12],pos=[.28,.72,-1.8]
 const references=[new BoxGeometry(...size).toNonIndexed(),new RoundedBoxGeometry(...size,1,.04)]
 for(const r of [0,.04])a.box('paint',0xc73a2e,pos,size,r,.3)
 a.mount(body)
 const g=body.children[0].geometry
 assert.ok(g.attributes.position.count<g.index.count*.5)
 const expanded=g.toNonIndexed()
 for(const ref of references)ref.rotateX(.3).translate(...pos)
 for(const channel of ['position','normal','uv']){
  assert.deepEqual(Array.from(expanded.attributes[channel].array),
   references.flatMap(ref=>Array.from(ref.attributes[channel].array)))
 }
})

test('all player cars steer under power and stay controllable while braking from 100 km/h',()=>{
 const ground={surface:()=>0}
 for(const spec of playerCars){
  const {wheelbase,track,frontAxle}=createPlayerVehicle(spec.id).userData
  const drive=(turn,wet,gas=0)=>{
   const d=new Driver()
   d.power=spec.power;d.mode=spec.id;d.speed=100/3.6;d.gear=3
   for(let i=0;i<(gas?120:700)&&d.speed>0;i++){
    const p=wheelContact(ground,d,wet,false,wheelbase,track,frontAxle)
    const {grip,drag}=traction(false,false,'',wet,p.pool)
    d.move({gas,brake:1-gas,turn,slide:false,boost:false},grip,p.grade,false,drag,p.pool,0,p.bank,p.bump,p)
    if(gas&&i===17)assert.ok(d.x>.045,spec.id)
    if(!gas)assert.ok(Math.abs(d.side)<2,spec.id)
   }
   if(!gas)assert.equal(d.speed,0,spec.id)
   return d
  }
  const straight=drive(0,0),light=drive(.25,0),hard=drive(1,0),wet=drive(1,1)
  assert.ok(straight.odo>26&&straight.odo<32,spec.id)
  assert.ok(light.odo<straight.odo*1.08&&light.x>1,spec.id)
  assert.ok(hard.odo<straight.odo*1.13&&hard.x>light.x,spec.id)
  assert.ok(wet.odo>hard.odo+5&&wet.odo<44,spec.id)
  const launch=drive(1,0,1)
  assert.ok(launch.a>.29&&launch.speed>27,spec.id)
 }
})

test('the support plane stays on the banked road through body roll, lift and parking',async()=>{
 for(const car of [await playerModel('sundown',false),model('bus',0,true)]){
  const shade=car.getObjectByName('contactShade')
  const road={a:1.23,roadPitch:.18,roadRoll:-.09,roadOffset:-.12}
  car.position.set(134,102,206)
  car.rotation.set(.26,-road.a,.04,'YXZ')
  alignShade(shade,car,road)
  const origin=shade.getWorldPosition(new Vector3())
  assert.ok(origin.distanceTo(new Vector3(134,102-.12+.033,206))<1e-6)
  const normal=shade.getWorldDirection(new Vector3()).applyAxisAngle(new Vector3(0,1,0),road.a)
  assert.ok(Math.abs(normal.z/normal.y-Math.tan(road.roadPitch))<1e-6)
  assert.ok(Math.abs(normal.x+Math.sin(road.roadRoll))<1e-6)
  alignShade(shade,car,{...road,roadOffset:-1})
  assert.equal(shade.visible,false)
  alignShade(shade,car)
  assert.ok(shade.visible&&shade.position.equals(new Vector3(0,.017,0)))
  assert.ok(Math.abs(shade.rotation.x+Math.PI/2)<1e-6)
  removeModel(car)
 }
})

test('physics samples the axle positions and tyre sizes of each player model',()=>{
 for(const {id} of playerCars){
  const car=createPlayerVehicle(id),samples=[]
  const {wheelbase,track,frontAxle,tyreRadius}=car.userData
  wheelContact({surface(x,z){samples.push([x,z]);return 0}},{x:0,y:0,z:0,a:0},0,false,wheelbase,track,frontAxle)
  for(const [i,name] of ['fl','fr','rl','rr'].entries()){
   const {x,y,z}=car.getObjectByName('wheel_'+name).getWorldPosition(new Vector3())
   assert.ok(Math.abs(x-samples[i+1][0])<1e-6&&Math.abs(z-samples[i+1][1])<1e-6,id)
   assert.ok(Math.abs(y-tyreRadius)<.005,id)
  }
 }
})

function inspectSurfaces(vehicle){
 let triangles=0
 vehicle.traverse(object=>{
  if(!object.isMesh||object.material.isMeshBasicMaterial)return
  const {geometry,material}=object
  assert.equal(material.isMeshStandardMaterial,true)
  assert.ok(material.roughnessMap||material.normalMap)
  assert.equal(material.roughnessMap?.colorSpace??'', '')
  assert.equal(geometry.getAttribute('uv').count,geometry.getAttribute('position').count)
  assert.ok(geometry.getAttribute('position').array.every(Number.isFinite))
  triangles+=(geometry.index?.count??geometry.getAttribute('position').count)/3
 })
 return triangles
}

test('player cars have unique footprints, fitted cabins and mapped PBR surfaces',()=>{
 const footprints=new Set()
 assert.deepEqual(['gt','time','coast'].map(id=>selectedCar(id).id),['sundown','neelam','coconut'])
 for(const entry of playerCars){
  const near=createPlayerVehicle(entry.id),far=createPlayerVehicle(entry.id,true)
  const box=new Box3().setFromObject(near)
  const {style,width,length,height,eye}=near.userData
  footprints.add([style,width,length,height].join(':'))
  assert.ok(eye[0]>0&&eye[1]>0&&eye[1]<height&&Math.abs(eye[2])<length/2)
  assert.ok(box.min.y>=-.01)
  const wheel=near.getObjectByName('steering_wheel')
  assert.ok(wheel)
  const position=wheel.getWorldPosition(new Vector3()),tilt=Math.atan2(eye[1]-position.y,eye[2]-position.z)
  assert.ok(tilt>.45&&tilt<.66,entry.id+' steering view')
  assert.ok(near.getObjectByName('occupant'))
  const hands=near.getObjectByName('cockpit_hands')
  assert.equal(hands?.visible,false,entry.id)
  for(const key of ['mirror_left','mirror_right','mirror_rear']){
   const glass=near.getObjectByName(key)
   assert.ok(glass?.isMesh,entry.id+' '+key)
   const uv=glass.geometry.getAttribute('uv')
   assert.ok(uv.array.every(value=>value>=0&&value<=1))
   assert.ok(glass.geometry.getAttribute('normal').getZ(0)>.9)
  }
  assert.equal(near.scale.x,vehicleScale)
  assert.ok(box.max.y<height*1.16,entry.id)
  assert.ok(inspectSurfaces(near)>inspectSurfaces(far),entry.id)
 }
 assert.equal(footprints.size,26)
})

test('new unlocks append to the multiplayer model table without moving existing indices',()=>{
 const expected=['gt','time','coast','walk','bus','taxi','van','suv','sedan','truck',
  'sundown','lagoon','kaveri','monsoon','scarlet','pepper','coconut','backwater','neelam','firefly',
  'thumba','ponmudi','periyar','anila','kadal','nilgiri','mini','banyan','mango','swiftlet','malabar','vembanad','kovalam','mala','pulse','pearl']
 for(const [i,id] of expected.entries()){
  for(const [version,stride] of [[1,28],[2,30]]){
   const packet=new ArrayBuffer(8+stride),view=new DataView(packet)
   view.setUint8(0,version);view.setUint8(1,1);view.setUint8(14,i)
   assert.equal(snapshot(packet)?.peers[0]?.model,id)
  }
  if(i>=10){
   assert.equal(playerCars[i-10].id,id)
   assert.ok(animatedWheels(id))
  }
 }
})

test('procedural traffic keeps distinct silhouettes and close bounds at both detail levels',()=>{
 const bodies=new Set()
 for(const kind of ['auto','taxi','sedan','suv','van','truck','bus']){
  for(const variant of [0,2]){
   const stateBus=kind==='bus'&&variant===2
   const high=createTrafficVehicle(kind,variant,false,stateBus)
   const low=createTrafficVehicle(kind,variant,true,stateBus)
   const {style,width,length,height}=high.userData
   bodies.add([style,width,length,height].join(':'))
   const hi=new Box3().setFromObject(high).getSize(new Vector3())
   const lo=new Box3().setFromObject(low).getSize(new Vector3())
   // Contact overlays are outside the geometry budget and can be wider than the body.
   assert.ok(lo.z/hi.z>.70&&lo.y/hi.y>.98,kind)
   assert.ok(inspectSurfaces(low)<inspectSurfaces(high),kind)
  }
 }
 assert.equal(bodies.size,14)
 assert.deepEqual(new Set(Array.from({length:8},(_,i)=>trafficVariant(i))),new Set([0,1,2,3]))
})

test('instrument speed reads zero at spawn and after a complete stop',async()=>{
 const car=await playerModel('sundown',true)
 const gauges=car.getObjectByName('instrument_cluster')
 assert.equal(gauges.userData.speed,0)
 wheels(car,0,0,false,10)
 assert.equal(gauges.userData.speed,36)
 wheels(car,0,0,false,-5)
 assert.equal(gauges.userData.speed,18)
 wheels(car,0,0,true,0)
 assert.equal(gauges.userData.speed,0)
 removeModel(car)
})

test('cockpit grips rotate with the rim and forearms reach their wrist targets',async()=>{
 const car=await playerModel('sundown',false)
 const hands=car.getObjectByName('cockpit_hands')
 const wheel=car.getObjectByName('steering_wheel')
 hands.visible=true
 const grip=hands.getObjectByName('grip_left')
 const arm=hands.getObjectByName('forearm_left')
 const local=wheel.worldToLocal(grip.getWorldPosition(new Vector3()))
 const rest=grip.position.clone()
 wheels(car,.24,0,false,15)
 assert.ok(rest.distanceTo(grip.position)>.1)
 assert.ok(local.distanceTo(wheel.worldToLocal(grip.getWorldPosition(new Vector3())))<.005)
 const wrist=arm.localToWorld(new Vector3(0,1,0))
 assert.ok(wrist.distanceTo(grip.getWorldPosition(new Vector3()))<.08)
 removeModel(car)
})

test('wheel travel uses the individual tyre samples in metres and returns to rest when parked',async()=>{
 const car=await playerModel('monsoon',true)
 const tyres=['fl','fr','rl','rr'].map(name=>car.getObjectByName('wheel_'+name))
 const positions=()=>tyres.map(node=>node.getWorldPosition(new Vector3()))
 const rest=positions(),travel=[.09,-.07,-.04,.15]
 assert.ok(rest[0].x<0&&rest[1].x>0&&rest[0].z<0&&rest[2].z>0)
 wheels(car,.2,.4,false,4,1,.016,false,travel)
 wheels(car,.2,.8,false,4,1,.016,false,travel)
 for(const [i,p] of positions().entries()){
  assert.ok(Math.abs(p.y-rest[i].y-travel[i])<1e-8)
  assert.equal(p.x,rest[i].x)
  assert.equal(p.z,rest[i].z)
 }
 wheels(car,0,0,false,0,1,0,false)
 assert.deepEqual(positions(),rest)
 removeModel(car)
})

test('a gear change moves the lever and left hand while the right hand keeps steering',async()=>{
 const car=await playerModel('sundown',false)
 const hands=car.getObjectByName('cockpit_hands')
 const left=hands.getObjectByName('grip_left'),right=hands.getObjectByName('grip_right')
 const rim=car.getObjectByName('steering_wheel'),lever=car.getObjectByName('gear_lever')
 hands.visible=true
 wheels(car,0,0,false,12,1,.016,false)
 const rest=left.position.clone(),rightOnRim=rim.worldToLocal(right.getWorldPosition(new Vector3()))
 const first=lever.rotation.x
 assert.ok(first<0)
 for(let i=0;i<22;i++)wheels(car,.17,0,false,12,2,.016,false)
 assert.ok(rest.distanceTo(left.position)>.25)
 assert.ok(lever.rotation.x>0)
 assert.ok(rightOnRim.distanceTo(rim.worldToLocal(right.getWorldPosition(new Vector3())))<.005)
 const grip=lever.localToWorld(new Vector3(0,.112,0))
 assert.ok(grip.distanceTo(left.getWorldPosition(new Vector3()))<.046)
 for(let i=0;i<23;i++)wheels(car,0,0,false,12,2,.016,false)
 assert.ok(rest.distanceTo(left.position)<.005)
 assert.ok(lever.rotation.x>0)
 removeModel(car)
})

test('the EV selector ignores forward gear numbers and reaches for reverse only on a direction change',async()=>{
 const car=await playerModel('thumba',true)
 const hands=car.getObjectByName('cockpit_hands'),left=hands.getObjectByName('grip_left')
 hands.visible=true
 wheels(car,0,0,false,8,1,.016,true)
 const rest=left.position.clone(),selector=car.getObjectByName('drive_selector'),drive=selector.rotation.x
 assert.equal(car.getObjectByName('manual_shifter').visible,false)
 assert.equal(car.getObjectByName('electric_shifter').visible,true)
 wheels(car,0,0,false,8,2,.14,true)
 assert.ok(rest.distanceTo(left.position)<.005)
 assert.equal(selector.rotation.x,drive)
 for(let i=0;i<22;i++)wheels(car,0,0,false,-2,1,.016,true)
 assert.ok(rest.distanceTo(left.position)>.20)
 assert.ok(drive<0&&selector.rotation.x>0)
 wheels(car,0,0,false,0,1,0,true)
 assert.ok(selector.rotation.x>0)
 assert.ok(rest.distanceTo(left.position)<.005)
 removeModel(car)
})

test('walkers share compact textured geometry and react to either end of a moving car',()=>{
 const subjects=Array.from({length:12},(_,i)=>person(false,i))
 assert.equal(new Set(subjects.map(p=>p.geometry)).size,12)
 assert.equal(person(false,2).geometry,subjects[2].geometry)
 assert.equal(subjects[2].scale.y,walkerScale)
 assert.ok(inspectSurfaces(person(false,2,false,true))<inspectSurfaces(subjects[2]))
 const car={x:0,y:0,z:0,a:0,speed:5}
 assert.ok(pedestrianContact(car,{x:.44,y:0,z:-2.01},.015))
 assert.ok(pedestrianContact({...car,speed:-5},{x:-.44,y:0,z:2.01},.015))
 assert.equal(pedestrianContact(car,{x:1.4,y:0,z:-2.01},.015),undefined)
 assert.equal(pedestrianContact(car,{x:0,y:3,z:-2.01},.015),undefined)
 assert.equal(pedestrianContact({...car,speed:0},{x:0,y:0,z:-2.01},.015),undefined)
})

test('the police SUV shares a scaled PBR silhouette and alternates its emergency strobes',()=>{
 const police=model('police',0)
 const levels=police.children[0].levels
 for(const {object} of levels){
  assert.equal(object.scale.x,vehicleScale)
  assert.ok(inspectSurfaces(object)>0)
  const red=object.getObjectByName('sirenRed').material
  const blue=object.getObjectByName('sirenBlue').material
  flashPolice(25)
  assert.ok(red.emissiveIntensity>blue.emissiveIntensity)
  flashPolice(525)
  assert.ok(blue.emissiveIntensity>red.emissiveIntensity)
 }
})

test('mapped walking routes continue through path junctions to a public destination',()=>{
 const path=(id,x,length)=>({
  x,z:0,dx:1,dz:0,length,index:0,road:['r',1.7,8,'',id,[x,0,x+length,0]]
 })
 const first=path(121,0,12),second=path(122,12,62)
 const shop=[31,2,'Market','','Shop','','']
 const atlas={
  nearSites:()=>[shop],at:()=>({roads:[first,second]}),
  blocked:()=>false,water:()=>false,road:()=>({s:second,edge:-1})
 }
 const land={atlas,blocked:()=>false}
 const route=walkRoute(land,{s:first,at:2,side:1},733)
 assert.equal(route.site,shop)
 assert.equal(route.end.s,second)
 assert.equal(route.points.at(-1).x,31)
 const onward=walkRoute(land,route.end,824,shop)
 assert.ok(onward.points.at(-1).x>45)
 assert.equal(onward.site,undefined)
})
