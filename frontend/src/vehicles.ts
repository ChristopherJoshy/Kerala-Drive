import type {Sound} from './audio.ts'
import {chooseExit,curveSpeed,departure,evasiveBrake,follow,lane,planTrafficTrip,trafficCruise,trafficImpact,type Exit,type TrafficTrip} from './traffic.ts'
import {driftAfterImpact,type TrafficBody} from './contact.ts'
import {createPlayerVehicle,createPoliceVehicle,createTrafficVehicle,isTrafficKind,livery,trafficVariant} from './trafficModels.ts'
import {DistantTraffic} from './distantTraffic.ts'
import {fleetLights,flashPolice} from './vehicleSurfaces.ts'
import {addInstruments,disposeInstruments,vehicleSpeed} from './vehicleInstruments.ts'
import {selectedCar} from './vehicleCatalog.ts'
import * as T from 'three/webgpu'
import type {Mode} from './drive.ts'
import {signalPhase,project,clamp,laneOffset,roadWidth,type Road,type Point,dist} from './map.ts'
import type {Scenery} from './scenery.ts'
import {MotionTrack,type Peer} from './snapshot.ts'
import {worldClock} from './clock.ts'
import {poseHands} from './vehicleCockpit.ts'
import {rimLock} from './steering.ts'
import {animateShifter} from './vehicleGearshift.ts'
import {steerTraffic,closingTraffic,settleTraffic,type Chassis} from './trafficMotion.ts'
import {TrafficDriver,type Reaction,type FootPose,type Confrontation} from './trafficDriver.ts'
import {sightDistance} from './shotEffects.ts'

const templates=new Map<string,T.Group>()
export function animatePoliceLights(){flashPolice(worldClock.now())}
export function vehicleLights(strength:number){fleetLights(strength);animatePoliceLights()}

function template(id:string,far:boolean,variant=0,publicBus=false){
 const key=JSON.stringify([id,far,variant,publicBus])
 let asset=templates.get(key)
 if(!asset){
  asset=id==='police'?createPoliceVehicle(far,variant):isTrafficKind(id)?createTrafficVehicle(id,variant,far,publicBus):createPlayerVehicle(id,far)
  if(asset)templates.set(key,asset)
 }
 return asset
}

export async function loadModel(key:string){
 const far=key.endsWith('-lod'),id=far?key.slice(0,-4):key
 if(!template(id,far))throw new Error('Unknown vehicle '+id)
}

export async function playerModel(id:string,_low:boolean){
 const asset=template(id,false)
 if(!asset||!selectedCar(id))throw new Error('Unknown player vehicle '+id)
 const car=asset.clone()
 addInstruments(car)
 return car
}

export function remoteModel(id:string,car:T.Group|undefined,distanceSq:number,low:boolean){
 if(!selectedCar(id))return car??model(id)
 const near=low?18:32,far=distanceSq>(near*(car?.userData.detail==='far'?1:1.18))**2
 const detail=far?'far':'near'
 if(car?.userData.detail===detail)return car
 const source=template(id,far)
 if(!source)return car
 if(!car)car=new T.Group()
 car.clear().add(source.clone())
 car.userData={...source.userData,detail}
 parts.delete(car)
 return car
}

export function removeModel(group:T.Group){
 disposeInstruments(group)
 group.removeFromParent()
 group.traverse(object=>{
  if(object instanceof T.Mesh)brakeLights.get(object)?.dispose()
  object.dispose()
 })
}

export function model(id:string,variant=0,publicBus=false,destination=''){
 if(id!=='police'&&!isTrafficKind(id))return
 const near=template(id,false,variant,publicBus)!.clone()
 const far=template(id,true,variant,publicBus)!.clone()
 if(id==='bus')livery(near,publicBus,destination,variant)
 const group=new T.Group(),lod=new T.LOD()
 lod.autoUpdate=false
 lod.addLevel(near,0);lod.addLevel(far,1)
 far.visible=false
 group.add(lod)
 group.userData={...near.userData}
 return group
}
export function setPose(g:T.Group,p:Point&{a:number,y?:number},land:Scenery){
 const {x,z,a}=p
 const dx=Math.sin(a),dz=-Math.cos(a),h=(x:number,z:number)=>land.atlas.surface(x,z,p.y)
 const y=p.y??h(x,z)
 g.position.set(x-land.origin.x,y+.006,z-land.origin.z)
 const pitch=Math.atan((h(x+dx*2,z+dz*2)-h(x-dx*2,z-dz*2))/4)
 g.rotation.set(pitch,-a,0,'YXZ')
}
const vertical=new T.Vector3(0,1,0),axle=new T.Vector3(1,0,0)
const turn=new T.Quaternion(),roll=new T.Quaternion()
const rests=new WeakMap<T.Object3D,T.Quaternion>()
const parts=new WeakMap<T.Object3D,ReturnType<typeof wheelParts>>()
const handsByCar=new WeakMap<T.Group,T.Object3D|null>()
function wheelParts(body:T.Object3D){
 const nodes=['fl','fr','rl','rr'].map(name=>body.getObjectByName('wheel_'+name))
 return {nodes,heights:nodes.map(node=>node?.position.y??0),rim:body.getObjectByName('steering_wheel'),lamp:body.getObjectByName('lights_red') as T.Mesh}
}
function rest(obj:T.Object3D){
 let saved=rests.get(obj)
 if(!saved){saved=obj.quaternion.clone();rests.set(obj,saved)}
 return saved
}
export function wheels(car:T.Group,steer:number,spin:number,braking?:boolean,speedMps?:number,gear?:number,dt=0,electric?:boolean,wheelTravel?:readonly number[],wheelInput?:number,gas=0,brake=0){
 const body=car.children[0]
 if(!body)return
 let hands=handsByCar.get(car)
 if(hands===undefined){hands=car.getObjectByName('cockpit_hands')??null;handsByCar.set(car,hands)}
 const shift=gear===undefined?undefined:animateShifter(car,gear,dt,speedMps??0,electric)
 // Positive road steer is right. The tilted cabin rim rotates around local +Y.
 const rotation=-(wheelInput===undefined?steer*5.3:clamp(wheelInput,-1,1)*rimLock)
 if(hands?.visible)poseHands(hands,rotation,shift,gas,brake)
 const {track,wheelbase,modelScale=1}=car.userData
 if(body instanceof T.LOD){
  for(const {object} of body.levels)if(object.visible)animateWheels(object,steer,spin,track,wheelbase,braking,modelScale,wheelTravel,rotation)
 }else animateWheels(body,steer,spin,track,wheelbase,braking,modelScale,wheelTravel,rotation)
 if(speedMps!==undefined){
  addInstruments(car)
  vehicleSpeed(car,speedMps)
 }
}
const brakeLights=new WeakMap<T.Mesh,T.MeshStandardMaterial>()
function animateWheels(car:T.Object3D,steer:number,spin:number,track=.84,wheelbase=2.65,braking?:boolean,scale=1,travel?:readonly number[],rotation=steer*5.3){
 let rig=parts.get(car)
 if(!rig){rig=wheelParts(car);parts.set(car,rig)}
 const tangent=Math.tan(steer)
 roll.setFromAxisAngle(axle,-spin)
 for(let i=0;i<4;i++){
  const node=rig.nodes[i]
  if(!node)continue
  // Driver samples the tyres front-left through rear-right in metres.
  // Each rig has its own local rest height and the model root scales it.
  node.position.y=rig.heights[i]+(travel?.[i]??0)/scale
  // Ackermann geometry. Spin in the steered frame, never around world X.
  const side=i%2?1:-1
  const angle=i<2?Math.atan(tangent/(1-side*track*tangent/wheelbase)):0
  const initial=rest(node)
  turn.setFromAxisAngle(vertical,-angle)
  node.quaternion.copy(turn).multiply(roll).multiply(initial)
 }
 const wheel=rig.rim
 if(wheel){
  const initial=rest(wheel)
  wheel.quaternion.copy(initial).multiply(turn.setFromAxisAngle(vertical,rotation))
 }
 const lamp=rig.lamp
 if(lamp&&braking!==undefined){
  let brakeLight=brakeLights.get(lamp)
  if(!brakeLight){
   brakeLight=(lamp.material as T.MeshStandardMaterial).clone()
   brakeLights.set(lamp,brakeLight);lamp.material=brakeLight
  }
  brakeLight.emissiveIntensity=braking?3:.5
 }
}
export type TrafficPose={id:string,kind:string,owner:string,x:number,y:number,z:number,a:number,v:number,road:number,dir:number,wait?:number,sign?:string,stamp:number,horn?:number,goal?:[number,number],
 reaction?:Reaction,pursuing?:string,until?:number,driver?:FootPose}
export type NPC=TrafficBody&{vehicle:T.Group,id:Mode,label:string,track:Road,at:number,dir:number,wait:number,distance:number,cruise?:number,initialized?:boolean,lastStop?:number,turn?:Exit,hornDelay?:number,blocked?:number,uid?:string,sent?:number,horn?:number,remote?:{motion:MotionTrack,pos:Peer},
 trip?:TrafficTrip,goal?:Point,planAfter?:number,tripCount?:number,bias?:number,passUntil?:number,
 steer?:number,lean?:number,nod?:number,spin?:number,previousSpeed?:number,previousYaw?:number,
 reaction?:Reaction,pursuing?:string,until?:number,driver?:TrafficDriver,foot?:FootPose,retryExit?:number,
 driverHealth?:number,driverDead?:boolean}
export class Traffic {
 cars:NPC[]=[]
 distant=new DistantTraffic()
 private parked=new Map<string,T.Group[]>()
 private serial=0
 private seq=0
 shared=false
 private retired=new Set<string>()
 onConfrontation:(kind:Confrontation)=>void=()=>{}
 private driverAt(origin:T.Vector3,dir:T.Vector3,distance:number){
  let best=distance,hit:NPC|undefined,foot=false
  for(const c of this.cars){
   if(c.remote||c.driverDead)continue
   if(c.driver){
    if(c.driver.dead)continue
    const [x,y,z]=c.driver.pose
    const d=sightDistance(origin,dir,x,y,z,1.8,.48)
    if(d<best){best=d;hit=c;foot=true}
    continue
   }
   if(Math.abs(origin.x-c.x)>best+8||Math.abs(origin.z-c.z)>best+8)continue
   const seat=c.vehicle.getObjectByName('occupant')
   if(!seat||!seat.visible)continue
   const at=seat.getWorldPosition(new T.Vector3())
   const d=sightDistance(origin,dir,at.x+(this.land.origin?.x??0),at.y,at.z+(this.land.origin?.z??0),1.7,.48)
   if(d<best){best=d;hit=c;foot=false}
  }
  return hit?{hit,distance:best,foot}:undefined
 }
 sight(origin:T.Vector3,dir:T.Vector3,distance:number){
  return this.driverAt(origin,dir,distance)?.distance
 }
 tag(origin:T.Vector3,dir:T.Vector3,distance:number){
  const target=this.driverAt(origin,dir,distance)
  if(!target)return
  const c=target.hit
  c.driverHealth=Math.max(0,(c.driverHealth??100)-34)
  if(!c.driverHealth){
   c.driverDead=true;c.wait=24;c.reaction='cooldown';c.pursuing=undefined;c.until=0
   if(c.driver)c.driver.die()
   else{
    const seat=c.vehicle.getObjectByName('occupant')
    if(seat){seat.rotation.set(1.15,0,.16,'YXZ');seat.visible=true}
   }
  }
  return {distance:target.distance,health:c.driverHealth}
 }
 publish(self:string){
  const seq=++this.seq
  const traffic=[]
  for(const c of this.cars){
   if(c.remote||!c.initialized)continue
   // Preserve the same appearance on each client and across simulator handover.
   const variant=c.vehicle.userData.variant as number
   c.uid??=self+'-'+(4*++this.serial+variant).toString(16).padStart(8,'0')
   c.sent??=seq
   traffic.push({id:c.uid,kind:c.label==='KSRTC Fast Passenger'?'ksrtc':c.id,
    x:+c.x.toFixed(2),z:+c.z.toFixed(2),y:+(c.y??0).toFixed(2),a:+c.a.toFixed(4),v:+c.velocity.toFixed(2),
    road:c.track[4],dir:c.dir,wait:+c.wait.toFixed(2),sign:c.vehicle.userData.destination,horn:c.horn,
    goal:c.goal?[c.goal.x,c.goal.z]:undefined,driver:c.driver?.pose.map(n=>+n.toFixed(3))})
  }
  return {type:'traffic',seq,traffic,retired:[...this.retired]}
 }
 // Recover the actual mapped lane from the world-space position. Local
 // array indices are unreliable across streamed map tile boundaries.
 private locate(p:TrafficPose){
  let best=Infinity,route
  for(const s of this.land.atlas.at(p.x,p.z).roads){
   if(s.road[4]!==p.road)continue
   const hit=project(s,p.x,p.z)
   if(hit.d>=best)continue
   best=hit.d
   route={track:s.road,at:s.index+(p.dir<0?2:0),dir:p.dir,distance:p.dir>0?hit.t:s.length-hit.t}
  }
  return route
 }
 action(uid:string,type:string,x:number,z:number){
  const c=this.cars.find(v=>v.uid===uid)
  if(!c||c.remote)return
  if(type==='impact'){
   c.slideX=(c.slideX??0)+x;c.slideZ=(c.slideZ??0)+z
  }else c.wait=type==='hail'?25:0
 }
 private honk(c:NPC,p:Point&{a:number}){
  const range=dist(c,p)
  this.sound.horn(c.id==='bus'||c.id==='truck',range,((c.x-p.x)*Math.cos(p.a)+(c.z-p.z)*Math.sin(p.a))/Math.max(1,range))
 }
 sync(self:string,ack:number,cars:TrafficPose[],player:Point&{a:number}){
  const seen=new Set(cars.map(p=>p.id))
  for(const id of this.retired)if(!seen.has(id))this.retired.delete(id)
  for(const c of [...this.cars]){
   if(c.uid&&seen.has(c.uid))continue
   if(c.remote||c.sent!==undefined&&c.sent<=ack||!this.shared&&cars.length)this.remove(c)
  }
  this.shared=true
  for(const p of cars){
   if(this.retired.has(p.id)){
    if(p.owner===self)continue
    this.retired.delete(p.id)
   }
   if(dist(p,player)>(p.owner===self&&p.goal?1000:470))continue
   let c=this.cars.find(v=>v.uid===p.id)
   if(!c){
    const route=this.locate(p)
    if(!route)continue
    const state=p.kind==='ksrtc',id=(state?'bus':p.kind) as Mode
    const variant=parseInt(p.id.slice(-1),16)&3
    const vehicle=this.acquire(id,variant,state,p.sign??'')
    if(!vehicle)continue
    const label=state?'KSRTC Fast Passenger':id==='bus'?'Private bus':id==='taxi'?'Town taxi':id==='auto'?'Auto-rickshaw':'Local lift'
    c={...route,uid:p.id,vehicle,id,label,x:p.x,y:p.y,z:p.z,a:p.a,velocity:p.v,wait:p.wait??0,initialized:true,horn:p.horn,
     goal:p.goal?{x:p.goal[0],z:p.goal[1]}:undefined}
    setPose(vehicle,c,this.land)
    this.scene.add(vehicle)
    this.cars.push(c)
   }
   if(c.pursuing!==p.pursuing){
    if(p.pursuing===self)this.onConfrontation('chase')
    if(c.pursuing===self)this.onConfrontation('escape')
    c.trip=c.turn=c.goal=c.planAfter=undefined
   }
   if(c.reaction!==p.reaction&&p.reaction==='flee'){
    if(dist(c,player)<15)this.onConfrontation('flee')
    c.wait=0;c.trip=c.turn=c.goal=c.planAfter=undefined
   }
   c.reaction=p.reaction;c.pursuing=p.pursuing;c.until=p.until
   if(p.owner===self){
    if(c.remote){
     c.driverHealth=undefined;c.driverDead=false
     const seat=c.vehicle.getObjectByName('occupant')
     if(seat){seat.rotation.set(0,0,0);seat.visible=true}
     const route=this.locate(p)
     if(!route)continue
     Object.assign(c,route,{turn:undefined,trip:undefined,planAfter:undefined,x:p.x,y:p.y,z:p.z,a:p.a,velocity:p.v,wait:p.wait??0,remote:undefined})
    }
    c.sent=ack;c.foot=undefined
    if(!p.pursuing&&c.driver){c.driver.dispose();c.driver=undefined}
   }else{
    c.foot=p.driver
    if(p.driver&&!c.driver)c.driver=new TrafficDriver(this.scene,c,[...p.driver])
    if(!p.driver&&c.driver){c.driver.dispose();c.driver=undefined}
    if(p.horn&&c.horn!==p.horn)this.honk(c,player)
    c.horn=p.horn;c.wait=p.wait??0
    c.goal=p.goal?{x:p.goal[0],z:p.goal[1]}:undefined
    const pose={id:p.id,model:c.id,x:p.x,y:p.y,z:p.z,a:p.a,speed:p.v}
    c.remote??={motion:new MotionTrack(),pos:{...pose}}
    c.remote.motion.push(pose,p.stamp)
    if(c.track[4]!==p.road)Object.assign(c,this.locate(p))
   }
  }
 }
 resetNetwork(){
  this.shared=false;this.retired.clear()
  for(const c of this.cars){
   c.uid=undefined;c.sent=undefined;c.remote=undefined
   c.driver?.dispose();c.driver=c.foot=c.reaction=c.pursuing=undefined
   c.driverHealth=undefined;c.driverDead=false
   const seat=c.vehicle.getObjectByName('occupant')
   if(seat){seat.rotation.set(0,0,0);seat.visible=true}
  }
 }
 private scene:T.Scene
 private land:Scenery
 private sound:Sound
 constructor(scene:T.Scene,land:Scenery,sound:Sound){
  this.scene=scene;this.land=land;this.sound=sound
 }
 private acquire(id:string,variant:number,publicBus=false,destination=''){
  const vehicle=this.parked.get(id+variant)?.pop()??model(id,variant,publicBus,destination)
  if(vehicle){
   vehicle.visible=true
   const seat=vehicle.getObjectByName('occupant')
   if(seat){seat.rotation.set(0,0,0);seat.visible=true}
  }
  return vehicle
 }
 get shaderSamples(){
  return ['van','bus','auto'].map(id=>template(id,false)!.clone())
 }
 clear(){this.shared=false;this.retired.clear();for(const c of [...this.cars])this.remove(c)}
 populate(p:Point&{a:number,y?:number},initial=false){
  const atlas=this.land.atlas
  for(const [x,z,name,,kind,aliases] of atlas.nearSites(p.x,p.z,240)){
   if(kind!=='Bus stand'||this.cars.length>=12)continue
   const bay=departure(atlas,x,z)
   if(!bay||dist(p,bay)<(initial?10:145)||this.cars.some(c=>c.track===bay.track||dist(c,bay)<20))continue
   const state=/k\.?s\.?r\.?t\.?c/i.test(name+' '+aliases)
   const vehicle=this.acquire('bus',trafficVariant(name),state,atlas.locality(x,z)?.[3]??'')!
   this.scene.add(vehicle)
   this.cars.push({...bay,vehicle,id:'bus',label:state?'KSRTC Fast Passenger':'Private bus',
    dir:1,velocity:0,wait:22})
  }
  // Seed a vehicle ahead on the actual road the driver is using, including
  // short segments. Keep to the left and respect one-way flags.
  const s=atlas.road(p.x,p.z,p.y).s
  if(s&&!(s.road[2]&40)&&s.road[1]>=5&&this.cars.length<12&&!this.cars.some(c=>dist(c,p)<85)){
   const path=s.road[5]
   const heading=Math.sin(p.a)*s.dx-Math.cos(p.a)*s.dz>=0?1:-1
   let at=s.index+(heading<0?2:0)
   let remaining=(initial?32:185)+(heading>0?project(s,p.x,p.z).t:s.length-project(s,p.x,p.z).t)
   for(let j=0;j<path.length;j+=2){
    const q=at+2*heading
    if(q<0||q>=path.length)break
    const len=Math.hypot(path[q]-path[at],path[q+1]-path[at+1])
    if(remaining<=len){
     const dir=s.road[2]&16?1:-heading
     const pose=lane(s.road,at,heading,remaining)
     if(!initial&&dist(p,pose)<145||this.cars.some(c=>dist(c,pose)<38))break
     const id=s.road[1]>=6.4&&(/highway|state road/i.test(s.road[3])||s.road[1]>8)?'bus':'taxi'
     const vehicle=this.acquire(id,trafficVariant(s.road[4]+at),id==='bus',atlas.locality(p.x,p.z)?.[3]??'')!
     this.scene.add(vehicle)
     this.cars.push({x:path[at],z:path[at+1],a:0,vehicle,id,label:id==='bus'?'KSRTC Fast Passenger':'Town taxi',track:s.road,at:dir===heading?at:q,dir,velocity:id==='bus'?7:8,wait:0,distance:dir===heading?remaining:len-remaining})
     break
    }
    remaining-=len;at=q
   }
  }
  if(this.cars.length>=11)return
  const candidates=new Set<Road>()
  for(let i=-320;i<=320;i+=32)for(let j=-320;j<=320;j+=32){
   for(const {road} of atlas.at(p.x+i,p.z+j).roads)
    if(!(road[2]&40)&&road[1]>=4.4&&road[5].length>=6)candidates.add(road)
  }
  const tracks=[...candidates].sort((a,b)=>Number(b[2]&1)-Number(a[2]&1)||b[5].length-a[5].length)
  for(const track of tracks){
   if(this.cars.length>=11)break
   const points=track[5],n=this.cars.length
   const id=(['bus','auto','sedan','suv','bus','truck','van','auto','taxi','truck','suv'] as Mode[])[n]
   if((id==='bus'||id==='truck')&&track[1]<5.9)continue
   for(let j=0;j<points.length-2;j+=2){
    const x=points[j],z=points[j+1],d=Math.hypot(x-p.x,z-p.z)
    if(d<(initial?28:145)||d>290||this.cars.some(c=>Math.hypot(c.x-x,c.z-z)<38))continue
    const dir=track[2]&16||n%2===1?1:-1
    if(dir<0&&j===0)continue
    const state=id==='bus'&&!this.cars.some(c=>c.label==='KSRTC Fast Passenger')
    const vehicle=this.acquire(id,trafficVariant(track[4]+j+n),state,id==='bus'?atlas.locality(x,z)?.[3]??'':'')
    if(!vehicle)break
    const label=id==='bus'?(state?'KSRTC Fast Passenger':'Private bus'):id==='taxi'?'Town taxi':id==='auto'?'Auto-rickshaw':'Local lift'
    this.cars.push({x,z,a:0,vehicle,id,label,track,at:j,dir,velocity:id==='bus'?7:10+n%3,wait:0,distance:0})
    this.scene.add(vehicle)
    break
   }
  }
 }
 ground(c:NPC,dt:number,range=0){
  const chassis=c.vehicle.userData as Chassis&{tyreRadius:number}
  const da=c.a-(c.previousYaw??c.a),dv=c.velocity-(c.previousSpeed??c.velocity)
  c.previousYaw=c.a;c.previousSpeed=c.velocity
  const inv=dt>0?1/dt:0
  const rate=Math.atan2(Math.sin(da),Math.cos(da))*inv
  const pose=settleTraffic(this.land.atlas,c,chassis,dt,dv*inv,rate,!!(c.track[2]&2))
  c.y=pose.y
  c.vehicle.position.set(c.x-this.land.origin.x,c.y+.006,c.z-this.land.origin.z)
  c.vehicle.rotation.set(pose.pitch,-c.a,pose.roll,'YXZ')
  c.spin=((c.spin??0)+c.velocity*dt/chassis.tyreRadius)%(2*Math.PI)
  if(c.remote)c.steer=clamp(Math.atan(rate*chassis.wheelbase/Math.max(1,c.velocity)),-.62,.62)
  if(range<140&&c.vehicle.visible)wheels(c.vehicle,c.steer??0,c.spin,dv*inv<-.85||c.velocity<.45,undefined,undefined,dt,undefined,pose.travel)
 }
 update(dt:number,p:Point&{speed:number,a:number,y?:number,mode?:Mode},ride?:NPC,wet=0,peers:Peer[]=[],at=worldClock.now()){
  let planBudget=dt>0
  const atlas=this.land.atlas
  for(const c of [...this.cars]){
   const playerRange=dist(p,c)
   if(c!==ride&&playerRange>(c.remote||!c.goal?470:990)){
    if(c.uid&&!c.remote)this.retired.add(c.uid)
    this.remove(c);continue
   }
   if(c.remote){
    const {motion,pos}=c.remote
    motion.sample(pos,at-65)
    c.x=pos.x;c.z=pos.z;c.y=pos.y;c.a=pos.a;c.velocity=pos.speed??0
    this.ground(c,dt,playerRange)
    c.driver?.draw(this.land,dt,c.foot)
    continue
   }
   if(c.driverDead){
    c.wait=24
    c.velocity=Math.max(0,c.velocity-8*dt)
    c.x+=Math.sin(c.a)*c.velocity*dt;c.z-=Math.cos(c.a)*c.velocity*dt
    this.ground(c,dt,playerRange);c.driver?.draw(this.land,dt)
    if(playerRange>95){if(c.uid)this.retired.add(c.uid);this.remove(c)}
    continue
   }
   const chase=!!c.pursuing&&at<(c.until??0)&&!ride&&playerRange<165
   if(chase&&c.reaction==='fight'&&p.mode==='walk'&&!c.driver&&!c.driverDead&&at>=(c.retryExit??0)){
    c.retryExit=at+2100
    const door=TrafficDriver.exit(this.land,c)
    if(door)c.driver=new TrafficDriver(this.scene,c,[door.x,door.y,door.z,c.a,0,0])
   }
   if(c.driver){
    c.velocity=0
    if(chase&&c.driver.step(this.land,c,p,dt,this.onConfrontation)){
     this.ground(c,dt,playerRange)
     continue
    }
    c.driver.dispose();c.driver=undefined;c.retryExit=at+2200
   }
   const path=c.track[5]
   let k=c.at,q=k+2*c.dir
   if(q<0||q>=path.length){
    // Never flip a bus around in place at a dead end.
    if(c===ride||dist(c,p)<75){c.velocity=0;continue}
    if(c.uid)this.retired.add(c.uid)
    this.remove(c);continue
   }
   const dx=path[q]-path[k],dz=path[q+1]-path[k+1],length=Math.hypot(dx,dz)||1
   const bus=c.id==='bus',heavy=bus||c.id==='truck',half=c.vehicle.userData.nose as number
   const halfWidth=(c.vehicle.userData.width as number)*.5
   const tx=dx/length,tz=dz/length,remaining=length-c.distance
   if(chase&&planBudget&&at>=(c.planAfter??0)){
    // Replan toward a real road vertex ahead of the moving player. Keep
    // the previous legal route if the target is off-road or unreachable.
    planBudget=false;c.planAfter=at+1200
    const target=atlas.road(p.x,p.z,p.y).s
    if(target){
     const along=Math.sin(p.a)*target.dx-Math.cos(p.a)*target.dz
     const i=target.index+(p.speed*along>=0?2:0),v=target.road[5]
     const trip=planTrafficTrip(atlas,c.track,c.at,c.dir,heavy,c.track[4],{x:v[i],z:v[i+1]})
     if(trip?.steps.length){c.goal=trip.goal;c.trip=trip;c.turn=trip.steps[0]}
    }
   }
   if(!chase&&planBudget&&!c.trip&&c.wait<=0&&at>=(c.planAfter??0)&&playerRange<850){
    planBudget=false
    const seed=c.track[4]+c.at+(c.tripCount??0)*3791
    c.trip=planTrafficTrip(atlas,c.track,c.at,c.dir,heavy,seed,c.goal)
    if(!c.trip&&c.goal&&playerRange<470){
     c.goal=undefined
     c.trip=planTrafficTrip(atlas,c.track,c.at,c.dir,heavy,seed)
    }
    if(c.trip){
     c.goal=c.trip.goal
     c.tripCount=(c.tripCount??0)+1
     c.turn=c.trip.steps[0]
    }else c.planAfter=at+1900
   }
   if(!c.trip&&!c.turn&&remaining<Math.max(24,c.velocity*2)){
    const waiting:Point[]=this.cars.filter(v=>v!==c&&v.velocity<2)
    if(c!==ride&&Math.abs(p.speed)<2)waiting.push(p)
    c.turn=chooseExit(this.land.atlas.at(path[q],path[q+1]).roads,path[q],path[q+1],tx,tz,heavy,waiting)
   }
   let gap=Infinity,leader=0,crossing=false,yieldLeft=0
   const watch=(other:Point&{y?:number},heading:number,speed:number,extent:number,width:number)=>{
    const otherCar=closingTraffic(c,tx,tz,half,halfWidth,other,heading,speed,extent,width)
    if(!otherCar)return
    if(otherCar.oncoming&&otherCar.side>-.3&&otherCar.clearance<34)yieldLeft=.67
    if(otherCar.clearance<gap){
     gap=otherCar.clearance
     leader=otherCar.leader
     crossing=otherCar.crossing
    }
   }
   if(c!==ride)watch(p,p.a,p.speed,p.mode==='walk'?.3:2.5,p.mode==='walk'?.32:1.1)
   for(const other of peers)if(selectedCar(other.model)||other.model==='walk')watch(other,other.a,other.speed??0,other.model==='walk'?.3:2.5,other.model==='walk'?.32:1.1)
   const playerGap=gap
   for(const v of this.cars)if(v!==c)watch(v,v.a,v.velocity,v.vehicle.userData.nose as number,(v.vehicle.userData.width as number)*.5)
   const vehicleGap=gap
   for(const [x,z,kind] of atlas.at(c.x,c.z).stops){
    const along=(x-c.x)*tx+(z-c.z)*tz
    if(along<half||Math.abs((x-c.x)*tz-(z-c.z)*tx)>5.6)continue
    if(kind==='bus_stop'){
     if(c.id!=='bus'||c.lastStop===x)continue
     if(along-half<2.1){c.wait=3.2;c.lastStop=x}
    }else if(signalPhase(tx,tz)===2)continue
    const toLine=along-half-(kind==='bus_stop'?0:5.5)
    if(toLine<gap){gap=toLine;leader=0}
   }
   if(c.cruise===undefined)c.cruise=.91+.17*Math.abs(Math.sin(c.track[4]+c.at))
   const urban=c.id==='auto'?12:trafficCruise(heavy,bus,!!(c.track[2]&1))
   const bend=c.turn?.turn??0
   const limit=bend>.3?Math.sqrt((heavy?12:23)/bend+4*Math.max(0,remaining-4)):Infinity
   const endOfTrip=!chase&&c.trip?.steps.length===0
   const deadEnd=!c.turn&&(endOfTrip||q+c.dir*2<0||q+c.dir*2>=path.length)
   if(deadEnd&&remaining<34){gap=Math.min(gap,remaining-half);leader=0}
   const hurry=chase||c.reaction==='flee'&&at<(c.until??0)
   const desired=Math.min(urban*c.cruise*(hurry?1.24:1),curveSpeed(c.track,k,c.dir,c.distance,heavy),limit)*(1-.21*wet)
   // No horns at lights or boarding stops. Warn only on a closing gap
   // or after the driver has been blocked by an idling player.
   const impeded=c.wait<=0&&gap===vehicleGap&&gap<12
   c.blocked=impeded&&leader<1?(c.blocked??0)+dt:0
   if(planBudget&&c.trip&&c.turn&&c.blocked>2.6&&remaining<28&&at>=(c.planAfter??0)){
    planBudget=false
    c.planAfter=at+2800
    const alternative=planTrafficTrip(atlas,c.track,c.at,c.dir,heavy,c.track[4],c.goal,c.turn)
    if(alternative&&alternative.steps[0]){
     c.trip=alternative;c.turn=alternative.steps[0]
    }
   }
   const width=roadWidth(c.track,Math.min(k,q),c.dir>0?c.distance/length:1-c.distance/length)
   const edgeClearance=laneOffset(width,c.track[2])-halfWidth-.25
   const canPass=!heavy&&edgeClearance>.7&&!(c.track[2]&4)&&remaining>27
   if(canPass&&c.blocked>1.8&&!this.cars.some(v=>v!==c&&Math.abs((v.x-c.x)*tx+(v.z-c.z)*tz)<30&&
    (v.x-c.x)*tz-(v.z-c.z)*tx < -halfWidth&&Math.abs((v.x-c.x)*tz-(v.z-c.z)*tx)<halfWidth+3.7)){
    c.passUntil=at+1750
   }
   const margin=Math.max(0,width*.5-laneOffset(width,c.track[2])-halfWidth-.4)
   const nudge=yieldLeft?-Math.min(yieldLeft,margin):canPass&&at<(c.passUntil??0)?Math.min(2.4,edgeClearance):0
   c.bias=(c.bias??0)+(nudge-(c.bias??0))*Math.min(1,dt*2.4)
   c.hornDelay=Math.max(0,(c.hornDelay??0)-dt)
   if(impeded&&!c.hornDelay&&(c.velocity-leader>3&&gap<(c.velocity-leader)*1.1||gap===playerGap&&c.blocked>2.6)){
    c.horn=(c.horn??0)+1
    this.honk(c,p)
    c.hornDelay=7+c.cruise*4
   }
   if(chase&&p.mode==='walk'&&playerRange<14)gap=Math.min(gap,Math.max(0,playerRange-half-3))
   if(c.wait>0){c.wait=Math.max(0,c.wait-dt);gap=0}
   c.velocity=gap===vehicleGap&&crossing&&c.velocity>9&&gap<7&&c.wait<=0?
    evasiveBrake(c.velocity,desired,wet,dt):follow(c.velocity,desired,gap,leader,heavy,wet,dt)
   if(endOfTrip&&remaining<half+3.2&&c.velocity<.36){
    if(c!==ride&&playerRange>470){
     if(c.uid)this.retired.add(c.uid)
     this.remove(c);continue
    }
    c.trip=undefined;c.goal=undefined;c.turn=undefined
    c.wait=bus?6:3
   }
   const pose=lane(c.track,k,c.dir,c.distance)
   pose.x-=tz*c.bias;pose.z+=tx*c.bias
   if(c.turn&&bend>.12){
    const preview=clamp((.52*c.velocity+2-remaining)/(.52*c.velocity+2),0,1)
    if(preview){
     const next=lane(c.turn.track,c.turn.at,c.turn.dir,0)
     const delta=Math.atan2(Math.sin(next.angle-pose.angle),Math.cos(next.angle-pose.angle))
     pose.angle+=delta*preview*.54
    }
   }
   if(!c.initialized){
    c.x=pose.x;c.z=pose.z;c.a=pose.angle;c.initialized=true
   }else{
    driftAfterImpact(c,dt)
    const wheelbase=c.vehicle.userData.wheelbase
    steerTraffic(c,pose,wheelbase,heavy,wet,dt)
    const along=(c.x-pose.x)*tx+(c.z-pose.z)*tz
    c.distance+=clamp(c.velocity+along*2.8,0,c.velocity*1.38)*dt
   }
   c.y=this.land.atlas.roadHeight({road:c.track,index:Math.min(k,q),length,
    x:path[Math.min(k,q)],z:path[Math.min(k,q)+1],dx:tx*c.dir,dz:tz*c.dir},c.x,c.z)
   if(c.distance>=length){
    c.at=q;c.distance-=length
    if(c.turn){
     c.track=c.turn.track;c.at=c.turn.at;c.dir=c.turn.dir
     c.trip?.steps.shift()
     c.turn=c.trip?.steps[0]
    }
   }
   this.ground(c,dt,playerRange)
  }
  if(dt<=0)return
  for(let i=0;i<this.cars.length;i++){
   const a=this.cars[i]
   if(a.remote||Math.hypot(a.x-p.x,a.z-p.z)>430)continue
   for(let j=i+1;j<this.cars.length;j++){
    const b=this.cars[j]
    if(b.remote)continue
    const aa=a.vehicle.userData,bb=b.vehicle.userData
    if(!trafficImpact(a,b,{nose:aa.nose,width:aa.width,length:aa.length},{nose:bb.nose,width:bb.width,length:bb.length}))continue
    this.ground(a,0,dist(a,p))
    this.ground(b,0,dist(b,p))
   }
  }
 }
 remove(c:NPC){
  c.driver?.dispose()
  const seat=c.vehicle.getObjectByName('occupant')
  if(seat){seat.rotation.set(0,0,0);seat.visible=true}
  c.driverHealth=undefined;c.driverDead=false
  // Bus liveries include a route-specific destination, so only pool
  // generic vehicles. The group owns no per-trip simulation state.
  const key=c.id+c.vehicle.userData.variant
  const pool=this.parked.get(key)??[]
  if(c.id!=='bus'&&pool.length<2){
   c.vehicle.removeFromParent()
   pool.push(c.vehicle)
   this.parked.set(key,pool)
  }else removeModel(c.vehicle)
  this.cars.splice(this.cars.indexOf(c),1)
 }
}
