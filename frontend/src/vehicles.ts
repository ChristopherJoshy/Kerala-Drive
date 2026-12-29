import type {Sound} from './audio'
import {chooseExit,curveSpeed,departure,follow,lane,type Exit} from './traffic'
import {driftAfterImpact,type TrafficBody} from './contact'
import {autoRickshaw,livery} from './trafficModels'
import {seat} from './people'
import {DistantTraffic,trafficLights} from './distantTraffic'
import {finishes,textureVehicle} from './materials'
import * as T from 'three/webgpu'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {type Mode,Driver} from './drive'
import {signalPhase,project,clamp,type Road,type Point,dist} from './map'
import {type Scenery} from './scenery'
import {MotionTrack,type Peer} from './snapshot'
import {worldClock} from './clock'
import {download} from './downloads'
const templates=new Map<string,T.Group>()
const requests=new Map<string,Promise<void>>()
const retryAt=new Map<string,number>()
const loader=new GLTFLoader()
const headlight=new T.MeshStandardMaterial({color:0xadb5bd,emissive:0xffefd2,roughness:.14,roughnessMap:finishes.glass.roughnessMap})
const tail=new T.MeshStandardMaterial({color:0x791405,emissive:0xf32009,roughness:.16,roughnessMap:finishes.glass.roughnessMap})
const glass=new T.SphereGeometry(1,10,6)
const projectors=new Set<T.MeshStandardMaterial>()
const auto=autoRickshaw()
lights(auto,'auto',1.12,2.1)
templates.set('auto',auto)
export function vehicleLights(strength:number){
 trafficLights(strength)
 for(const projector of projectors)projector.emissiveIntensity=.14+strength*12
 headlight.emissiveIntensity=.28+strength*7
 tail.emissiveIntensity=.25+strength*2.9
}
function lights(group:T.Group,id:string,width:number,length:number){
 const bus=id==='bus'
 group.userData.nose=length*.5
 if(id==='gt')return
 const front=[-1,1].map(side=>glass.clone().scale(bus?.145:id==='auto'?.102:.163,.071,.093)
  .translate(side*width*.35,bus?.69:id==='auto'?.79:.61,-length*.495))
 const back=[-1,1].map(side=>glass.clone().scale(.122,.079,.066)
  .translate(side*width*.38,bus?.82:.72,id==='auto'?1.3:length*.499))
 group.add(new T.Mesh(mergeGeometries(front)!,headlight),new T.Mesh(mergeGeometries(back)!,tail))
}
export function loadModel(key:string){
 const id=key.replace('-lod','')
 const pending=requests.get(key)
 if(pending)return pending
 const job=download()
 requests.set(key,loader.loadAsync('/'+key+'.glb',job.progress).then(({scene})=>{
  scene.rotation.y=id==='bus'?Math.PI/2:id==='coast'?-Math.PI/2:id==='gt'?0:Math.PI
  const box=new T.Box3().setFromObject(scene)
  const size=box.getSize(new T.Vector3())
  const scale=id==='time'?100:id==='coast'?1.18:id==='bus'||id==='gt'?1:Math.min(1.36,4.25/size.z)
  const center=box.getCenter(new T.Vector3())
  scene.position.set(-center.x,-box.min.y,-center.z).multiplyScalar(scale)
  scene.scale.multiplyScalar(scale)
  const paint=new Map<T.Material,T.MeshPhysicalMaterial>()
  let wheels:T.MeshStandardMaterial|undefined
  scene.traverse(obj=>{
   if(!(obj instanceof T.Mesh))return
   let m=obj.material as T.MeshStandardMaterial
   const wheel=m.name==='colormap'&&obj.name.startsWith('wheel')
   if(wheel){
    if(!wheels){
     wheels=m.clone()
     wheels.roughnessMap=null
     wheels.roughness=.92;wheels.metalness=0
    }
    obj.material=m=wheels
   }else if(m.name==='colormap'){
    m.roughness=.39;m.metalness=.18
   }
   textureVehicle(obj.geometry,m,wheel)
   if((id==='gt'&&m.name==='Body_Color')||m.name==='paint'||/body.?paint|car.?paint/i.test(m.name)){
    let finish=paint.get(m)
    if(!finish){
     finish=new T.MeshPhysicalMaterial()
     T.MeshStandardMaterial.prototype.copy.call(finish,m)
     if(id==='gt')finish.color.set(0xa41307)
     if(id==='bus')finish.color.set(0xa6160c)
     finish.roughness=.29;finish.metalness=.39;finish.clearcoat=.74;finish.clearcoatRoughness=.16
     finish.envMapIntensity=.94;paint.set(m,finish)
    }
    obj.material=finish
   }
   if(id==='gt'){
    if(obj.name==='lights'){projectors.add(m);m.emissive.set(0xfff3dd)}
    if(/Leather|Interior|Carpet|plastic|Carbon/.test(m.name)){m.metalness=.05;m.color.multiplyScalar(.22);m.roughness=.64}
    if(m.name==='metal_chrome'){m.metalness=.92;m.roughness=.15}
    if(m.name==='Tires'){m.roughness=.81;m.color.set(0x171a1c)}

    if(obj.name==='body'&&!paint.has(m)){m.color.set(0xac1608);m.metalness=.42;m.roughness=.27}
    if(obj.name==='glass'){m.color.set(0x243849);m.opacity=.5}if(obj.name==='lights_red'){m.emissive.set(0xe10400);m.emissiveIntensity=.6}
    if(obj.name==='rim_fl'||obj.name.startsWith('rim_'))m.color.set(0x494947)
   }
   if(/^(glass|Glass_Windows)|:Window_Geo/.test(obj.name)){
    m.color.set(0xaccce5);m.transparent=true;m.opacity=id==='gt'?.43:.17;m.depthWrite=false;m.roughness=.07
   }
   if(id==='bus'){
    if(m.name==='glass'||m.name==='screen'){m.color.set(0x587586);m.transparent=true;m.opacity=.47;m.depthWrite=false;m.metalness=.23;m.roughness=.12}
    if(m.name==='lamp'){m.emissive.set(0xffcb74);m.emissiveIntensity=1.35}
    if(m.name==='band')m.color.set(0xffebad)
   }
   obj.castShadow=!m.transparent&&(!['gt','time'].includes(id)||/body|rim|tire|chassis/i.test(obj.name));obj.receiveShadow=true
  })
  // The dashboard column is fixed in the parent. Only the rim, spokes
  // and hub rotate around the imported steering shaft's local Y axis.
  const steering=scene.getObjectByName('steering_wheel')
  const column=steering?.getObjectByName('steering_column')
  if(steering?.parent&&column)steering.parent.attach(column)
  const group=new T.Group();group.add(scene)
  lights(group,id,size.x*scale,size.z*scale)
  const canvas=document.createElement('canvas');canvas.width=canvas.height=128
  const ctx=canvas.getContext('2d')!
  const shade=ctx.createRadialGradient(64,64,19,64,64,64)
  shade.addColorStop(0,'#000e');shade.addColorStop(.68,'#000a');shade.addColorStop(1,'#0000')
  ctx.fillStyle=shade;ctx.fillRect(0,0,128,128)
  const shadow=new T.Mesh(new T.PlaneGeometry(size.x*scale*1.5,size.z*scale*1.42),new T.MeshBasicMaterial({map:new T.CanvasTexture(canvas),transparent:true,depthWrite:false}))
  shadow.rotation.x=-Math.PI/2;shadow.position.y=.023;group.add(shadow)
  templates.set(key,group)
 }).catch(error=>{
  requests.delete(key)
  retryAt.set(key,performance.now()+10000)
  throw error
 }).finally(job.finish))
 return requests.get(key)!
}
// Never block a frame or attach a late download to a player who switched
// cars. Only clone a ready template, and share downloads across the meet.
function available(key:string){
 const body=templates.get(key)
 if(!body&&!requests.has(key)&&performance.now()>=(retryAt.get(key)??0)){
  void loadModel(key).catch(()=>console.warn('Retrying vehicle download',key))
 }
 return body
}
export function remoteModel(id:string,car:T.Group|undefined,distanceSq:number,low:boolean){
 if(id!=='gt'&&id!=='time'&&id!=='coast')return car??model(id)
 const near=!low&&distanceSq<(car?.userData.detail===id?14*14:11*11)
 const key=near&&available(id)?id:id+'-lod'
 if(car?.userData.detail===key)return car
 const template=available(key)
 if(!template)return car
 const body=template.clone()
 if(!car){
  car=new T.Group()
  car.add(new T.Group())
  seat(car,id)
 }
 const mount=car.children[0]
 if(mount.children.length)removeModel(mount.children[0] as T.Group)
 mount.add(body)
 parts.delete(mount)
 car.userData.detail=key
 car.userData.nose=body.userData.nose
 return car
}
// Keep the driver outside the LOD so switching cameras cannot duplicate
// occupants. Both levels keep their original pivots and cast shadows.
export async function playerModel(id:string,low:boolean){
 const key=low?id+'-lod':id
 const chase=!low&&id==='gt'
 await Promise.all([loadModel(key),chase&&loadModel(id+'-lod')])
 const full=templates.get(key)!.clone()
 const group=new T.Group()
 group.userData.nose=full.userData.nose
 if(chase){
  const lod=new T.LOD()
  lod.addLevel(full,0)
  lod.addLevel(templates.get(id+'-lod')!.clone(),5.8,.12)
  group.add(lod)
 }else group.add(full)
 seat(group,id)
 return group
}
// Clones share their geometry and materials with the model templates.
export function removeModel(group:T.Group){
 group.removeFromParent()
 group.traverse(object=>object.dispose())
}
export function model(id:string){
 const full=templates.get(id)?.clone()
 if(!full)return
 const far=templates.get(id+'-lod')?.clone()
 if(!far)return full
 far.traverse(c=>{c.castShadow=false})
 seat(full,id)
 const group=new T.Group(),lod=new T.LOD()
 group.userData.nose=full.userData.nose
 lod.addLevel(full,0);lod.addLevel(far,id==='bus'?90:65,.16)
 group.add(lod)
 return group
}
export function setPose(g:T.Group,p:Point&{a:number,y?:number},land:Scenery){
 const {x,z,a}=p
 const dx=Math.sin(a),dz=-Math.cos(a),h=(x:number,z:number)=>land.atlas.surface(x,z,p.y)
 const y=p.y??h(x,z)
 g.position.set(x-land.origin.x,y+.04,z-land.origin.z)
 const pitch=Math.atan((h(x+dx*2,z+dz*2)-h(x-dx*2,z-dz*2))/4)
 g.rotation.set(pitch,-a,0,'YXZ')
}
const vertical=new T.Vector3(0,1,0),axle=new T.Vector3(1,0,0)
const turn=new T.Quaternion(),roll=new T.Quaternion()
const rests=new WeakMap<T.Object3D,T.Quaternion>()
const parts=new WeakMap<T.Object3D,ReturnType<typeof wheelParts>>()
function wheelParts(body:T.Object3D){
 const nodes=['fl','fr','rl','rr'].map(name=>body.getObjectByName('wheel_'+name))
 return {nodes,rim:body.getObjectByName('steering_wheel'),lamp:body.getObjectByName('lights_red') as T.Mesh}
}
function rest(obj:T.Object3D){
 let saved=rests.get(obj)
 if(!saved){saved=obj.quaternion.clone();rests.set(obj,saved)}
 return saved
}
export function wheels(car:T.Group,steer:number,spin:number,braking?:boolean){
 const body=car.children[0]
 if(body instanceof T.LOD){
  for(const {object} of body.levels)animateWheels(object,steer,spin,braking)
 }else animateWheels(body,steer,spin,braking)
}
const brakeLight=tail.clone()
function animateWheels(car:T.Object3D,steer:number,spin:number,braking?:boolean){
 let rig=parts.get(car)
 if(!rig){rig=wheelParts(car);parts.set(car,rig)}
 const tangent=Math.tan(steer)
 roll.setFromAxisAngle(axle,-spin)
 for(let i=0;i<4;i++){
  const node=rig.nodes[i]
  if(!node)continue
  // Ackermann geometry. Spin in the steered frame, never around world X.
  const side=i%2?1:-1
  const angle=i<2?Math.atan(tangent/(1-side*.84*tangent/2.65)):0
  const initial=rest(node)
  turn.setFromAxisAngle(vertical,-angle)
  node.quaternion.copy(turn).multiply(roll).multiply(initial)
 }
 const wheel=rig.rim
 if(wheel){
  const initial=rest(wheel)
  wheel.quaternion.copy(initial).multiply(turn.setFromAxisAngle(vertical,steer*5.3))
 }
 const lamp=rig.lamp
 if(lamp&&braking!==undefined){
  // Only the local driver has a brake input. Isolate it from shared GLB materials.
  if(lamp.material!==brakeLight){
   brakeLight.copy(lamp.material as T.MeshStandardMaterial)
   lamp.material=brakeLight
  }
  brakeLight.emissiveIntensity=braking?3:.5
 }
}
export type TrafficPose={id:string,kind:string,owner:string,x:number,y:number,z:number,a:number,v:number,road:number,dir:number,wait?:number,sign?:string,stamp:number,horn?:number}
export type NPC=TrafficBody&{vehicle:T.Group,id:Mode,label:string,track:Road,at:number,dir:number,wait:number,distance:number,cruise?:number,initialized?:boolean,lastStop?:number,turn?:Exit,hornDelay?:number,blocked?:number,uid?:string,sent?:number,horn?:number,remote?:{motion:MotionTrack,pos:Peer}}
export class Traffic {
 cars:NPC[]=[]
 distant=new DistantTraffic()
 private parked=new Map<string,T.Group[]>()
 private serial=0
 private seq=0
 shared=false
 private retired=new Set<string>()
 publish(self:string){
  const seq=++this.seq
  const traffic=[]
  for(const c of this.cars){
   if(c.remote||!c.initialized)continue
   c.uid??=self+'-'+(++this.serial).toString(16).padStart(8,'0')
   c.sent??=seq
   traffic.push({id:c.uid,kind:c.label==='KSRTC Fast Passenger'?'ksrtc':c.id,
    x:+c.x.toFixed(2),z:+c.z.toFixed(2),y:+(c.y??0).toFixed(2),a:+c.a.toFixed(4),v:+c.velocity.toFixed(2),
    road:c.track[4],dir:c.dir,wait:+c.wait.toFixed(2),sign:c.vehicle.userData.destination,horn:c.horn})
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
   if(dist(p,player)>470)continue
   let c=this.cars.find(v=>v.uid===p.id)
   if(!c){
    const route=this.locate(p)
    if(!route)continue
    const state=p.kind==='ksrtc',id=(state?'bus':p.kind) as Mode
    const vehicle=this.acquire(id)
    if(!vehicle)continue
    if(id==='bus')livery(vehicle,state,p.sign??'')
    const label=state?'KSRTC Fast Passenger':id==='bus'?'Private bus':id==='taxi'?'Town taxi':id==='auto'?'Auto-rickshaw':'Local lift'
    c={...route,uid:p.id,vehicle,id,label,x:p.x,y:p.y,z:p.z,a:p.a,velocity:p.v,wait:p.wait??0,initialized:true,horn:p.horn}
    setPose(vehicle,c,this.land)
    this.scene.add(vehicle)
    this.cars.push(c)
   }
   if(p.owner===self){
    if(c.remote){
     const route=this.locate(p)
     if(!route)continue
     Object.assign(c,route,{turn:undefined,x:p.x,y:p.y,z:p.z,a:p.a,velocity:p.v,wait:p.wait??0,remote:undefined})
    }
    c.sent=ack
   }else{
    if(p.horn&&c.horn!==p.horn)this.honk(c,player)
    c.horn=p.horn;c.wait=p.wait??0
    const pose={id:p.id,model:c.id,x:p.x,y:p.y,z:p.z,a:p.a,speed:p.v}
    c.remote??={motion:new MotionTrack(),pos:{...pose}}
    c.remote.motion.push(pose,p.stamp)
    if(c.track[4]!==p.road)Object.assign(c,this.locate(p))
   }
  }
 }
 resetNetwork(){
  this.shared=false;this.retired.clear()
  for(const c of this.cars){c.uid=undefined;c.sent=undefined;c.remote=undefined}
 }
 constructor(private scene:T.Scene,private land:Scenery,private sound:Sound){
  void this.distant.load(scene).catch(()=>console.warn('Using 3D traffic at all distances'))
 }
 private acquire(id:string){
  const vehicle=this.parked.get(id)?.pop()??model(id)
  if(vehicle)vehicle.visible=true
  return vehicle
 }
 get shaderSamples(){
  // Representative material layouts, including the secondary UV channel
  // on the shared vehicle colour atlas. Templates never belong to a car.
  return ['van','bus','auto'].map(id=>templates.get(id)!)
 }
 clear(){this.shared=false;this.retired.clear();for(const c of [...this.cars])this.remove(c)}
 populate(p:Point&{a:number,y?:number},initial=false){
  const atlas=this.land.atlas
  for(const [x,z,name,,kind,aliases] of atlas.nearSites(p.x,p.z,240)){
   if(kind!=='Bus stand'||this.cars.length>=12)continue
   const bay=departure(atlas,x,z)
   if(!bay||dist(p,bay)<(initial?10:145)||this.cars.some(c=>c.track===bay.track||dist(c,bay)<20))continue
   const vehicle=model('bus')!
   const state=/k\.?s\.?r\.?t\.?c/i.test(name+' '+aliases)
   livery(vehicle,state,atlas.locality(x,z)?.[3]??'')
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
     const vehicle=this.acquire(id)!
     if(id==='bus')livery(vehicle,true,atlas.locality(p.x,p.z)?.[3]??'')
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
    const vehicle=this.acquire(id)
    if(!vehicle)break
    const state=id==='bus'&&!this.cars.some(c=>c.label==='KSRTC Fast Passenger')
    const label=id==='bus'?(state?'KSRTC Fast Passenger':'Private bus'):id==='taxi'?'Town taxi':id==='auto'?'Auto-rickshaw':'Local lift'
    if(id==='bus')livery(vehicle,state,atlas.locality(x,z)?.[3]??'')
    this.cars.push({x,z,a:0,vehicle,id,label,track,at:j,dir,velocity:id==='bus'?7:10+n%3,wait:0,distance:0})
    this.scene.add(vehicle)
    break
   }
  }
 }
 update(dt:number,p:Point&{speed:number,a:number,y?:number},ride?:NPC,wet=0,peers:Peer[]=[],at=worldClock.now()){
  for(const c of [...this.cars]){
   if(c!==ride&&dist(p,c)>450){this.remove(c);continue}
   if(c.remote){
    const {motion,pos}=c.remote
    motion.sample(pos,at-65)
    c.x=pos.x;c.z=pos.z;c.y=pos.y;c.a=pos.a;c.velocity=pos.speed??0
    setPose(c.vehicle,c,this.land)
    continue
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
   const heavy=c.id==='bus'||c.id==='truck',half=c.id==='bus'?6.1:c.id==='auto'?1.45:2.1
   const tx=dx/length,tz=dz/length,remaining=length-c.distance
   if(!c.turn&&remaining<Math.max(24,c.velocity*2)){
    const waiting:Point[]=this.cars.filter(v=>v!==c&&v.velocity<2)
    if(c!==ride&&Math.abs(p.speed)<2)waiting.push(p)
    c.turn=chooseExit(this.land.atlas.at(path[q],path[q+1]).roads,path[q],path[q+1],tx,tz,heavy,waiting)
   }
   let gap=Infinity,leader=0
   const watch=(other:Point&{y?:number},heading:number,speed:number,extent:number)=>{
    if(other.y!==undefined&&c.y!==undefined&&Math.abs(c.y-other.y)>2.8)return
    const sx=other.x-c.x,sz=other.z-c.z
    const range=sx*tx+sz*tz
    if(range<0||range>62||Math.abs(sx*tz-sz*tx)>(heavy?2.55:2.1))return
    const clearance=range-half-extent
    if(clearance<gap){
     gap=clearance
     leader=Math.max(0,speed*(Math.sin(heading)*tx-Math.cos(heading)*tz))
    }
   }
   if(c!==ride)watch(p,p.a,p.speed,2.2)
   for(const other of peers)if(other.model==='gt'||other.model==='time'||other.model==='coast'||other.model==='walk')watch(other,other.a,other.speed??0,other.model==='walk'?.3:2.2)
   const playerGap=gap
   for(const v of this.cars)if(v!==c)watch(v,v.a,v.velocity,v.id==='bus'?6.1:2)
   const vehicleGap=gap
   for(const [x,z,kind] of this.land.atlas.at(c.x,c.z).stops){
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
   const max=c.id==='auto'?10.5:heavy?14.8:19.5
   const urban=c.track[2]&1?max:Math.min(10,max)
   const bend=c.turn?.turn??0
   const limit=bend>.3?Math.sqrt((heavy?12:23)/bend+4*Math.max(0,remaining-4)):Infinity
   const deadEnd=!c.turn&&(q+c.dir*2<0||q+c.dir*2>=path.length)
   if(deadEnd&&remaining<24){gap=Math.min(gap,remaining-half);leader=0}
   const desired=Math.min(urban*c.cruise,curveSpeed(c.track,k,c.dir,c.distance,heavy),limit)*(1-.21*wet)
   // No horns at lights or boarding stops. Warn only on a closing gap
   // or after the driver has been blocked by an idling player.
   const impeded=c.wait<=0&&gap===vehicleGap&&gap<12
   c.blocked=impeded&&leader<1?(c.blocked??0)+dt:0
   c.hornDelay=Math.max(0,(c.hornDelay??0)-dt)
   if(impeded&&!c.hornDelay&&(c.velocity-leader>3&&gap<(c.velocity-leader)*1.1||gap===playerGap&&c.blocked>2.6)){
    c.horn=(c.horn??0)+1
    this.honk(c,p)
    c.hornDelay=7+c.cruise*4
   }
   if(c.wait>0){c.wait=Math.max(0,c.wait-dt);gap=0}
   c.velocity=follow(c.velocity,desired,gap,leader,heavy,wet,dt)
   c.distance+=dt*c.velocity
   const pose=lane(c.track,k,c.dir,c.distance)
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
    const turn=Math.atan2(Math.sin(pose.angle-c.a),Math.cos(pose.angle-c.a))
    c.a+=turn*(1-Math.exp(-dt*(heavy?5.4:9.6)))
    driftAfterImpact(c,dt)
    const ex=pose.x-c.x,ez=pose.z-c.z
    const parallel=clamp(ex*tx+ez*tz,0,(c.velocity+1.6)*dt)
    const lateralSpeed=dt*Math.min(c.velocity*.84,1.45+c.velocity*.28)
    const lateral=clamp(-ex*tz+ez*tx,-lateralSpeed,lateralSpeed)
    c.x+=tx*parallel-tz*lateral;c.z+=tz*parallel+tx*lateral
   }
   c.y=this.land.atlas.roadHeight({road:c.track,index:Math.min(k,q),length,
    x:path[Math.min(k,q)],z:path[Math.min(k,q)+1],dx:tx*c.dir,dz:tz*c.dir},c.x,c.z)
   if(c.distance>=length){
    c.at=q;c.distance-=length
    if(c.turn){c.track=c.turn.track;c.at=c.turn.at;c.dir=c.turn.dir;c.turn=undefined}
   }
   setPose(c.vehicle,c,this.land)
  }
 }
 remove(c:NPC){
  // Bus liveries include a route-specific destination, so only pool
  // generic vehicles. The group owns no per-trip simulation state.
  const pool=this.parked.get(c.id)??[]
  if(c.id!=='bus'&&pool.length<2){
   c.vehicle.removeFromParent()
   pool.push(c.vehicle)
   this.parked.set(c.id,pool)
  }else removeModel(c.vehicle)
  this.cars.splice(this.cars.indexOf(c),1)
 }
}
