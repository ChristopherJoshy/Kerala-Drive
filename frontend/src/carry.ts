import * as T from 'three/webgpu'
import {pose} from './gestures.ts'
import {finishes} from './materials.ts'
import {person,walkingPerson,streetDog,type Pedestrians} from './people.ts'
import type {Driver} from './drive.ts'
import type {Scenery} from './scenery.ts'
import type {Network} from './network.ts'
import {dist} from './map.ts'
import {remoteModel,removeModel,setPose} from './vehicles.ts'
import {flightTime,launch} from './pedestrianContact.ts'

type Pose={x:number,y:number,z:number,a:number}
export type CarryEvent=Pose&{id:string,target:string,distance?:number,grabbed?:boolean,knot?:number,action:'seat'|'rideInvite'|'hold'|'tie'|'throw'|'release'|'invite'|'error',name?:string,message?:string,parked?:Pose&{model?:string}}
type Actor={motion?:ReturnType<typeof walkingPerson>|ReturnType<typeof streetDog>,dog:boolean,event:CarryEvent,rig:T.Group,body:T.Mesh,belts:T.Group,vehicle?:T.Group,npc?:ReturnType<Pedestrians['takeNearby']>,flight?:ReturnType<typeof launch>,at:number}
const strap=new T.MeshStandardMaterial({color:0xff952d,roughness:.78,...finishes.fabric})
const loop=new T.TubeGeometry(new T.CatmullRomCurve3([
 new T.Vector3(-.72,-.34,0),new T.Vector3(-.31,.07,0),new T.Vector3(0,.23,0),
 new T.Vector3(.31,.07,0),new T.Vector3(.72,-.34,0)
]),16,.033,6)

export class Carry{
 onLanded?:()=>void
 onAction?:(action:'grab'|'rope'|'throw'|'land')=>void
 private links=new Map<string,Actor>()
 private invite?:{ride:boolean,id:string,name:string,until:number}
 private self?:Actor
 private bar=document.createElement('div')
 private last=''
 private charging=0
 private aimPointer=-1
 private range?:number
 private vertical=0
 private readout=document.createElement('output')
 private guide=new T.Line(new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(new Float32Array(25*3),3)),
  new T.LineBasicMaterial({color:0xffde54,transparent:true,opacity:.97}))
 private marker=new T.Mesh(new T.RingGeometry(.21,.29,32),new T.MeshBasicMaterial({color:0xffde54,side:T.DoubleSide}))
 get aiming(){return !!this.charging}
 private distance(){return this.range??Math.min(8,2+(performance.now()-this.charging)*.005)}
 beginThrow(pointer=-1){
  if(!this.lifting||this.aiming)return false
  this.aimPointer=pointer
  this.charging=performance.now()
  this.readout.hidden=false
  this.bar.classList.add('aiming')
  return true
 }
 adjustAim(turn:number,metres:number){
  if(!this.aiming)return
  this.driver.a+=turn
  this.vertical+=metres
  // Ignore finger jitter while auto-charging. Once aimed vertically,
  // hold the chosen range until release, even at maximum charge.
  if(this.range===undefined&&Math.abs(this.vertical)<.22)return
  this.range=T.MathUtils.clamp(this.distance()+this.vertical,1.5,8)
  this.vertical=0
 }
 finishThrow(pointer=-1){
  if(!this.aiming||this.aimPointer!==pointer)return
  // carryAction submits the final facing before the server validates the throw.
  if(this.lifting&&!this.net.carryAction('throw',undefined,{speed:this.distance()}))this.notify('Waiting for the world server')
  this.cancelThrow()
 }
 cancelThrow(){
  this.charging=this.vertical=0;this.range=undefined;this.aimPointer=-1
  this.bar.classList.remove('aiming')
  this.readout.hidden=true
  this.guide.visible=this.marker.visible=false
 }
 private aim(){
  if(!this.charging||!this.lifting)return
  const {x,z}=this.land.origin
  const arc=launch(this.driver,this.land.blocked,this.floor,this.distance())
  const points=this.guide.geometry.getAttribute('position')
  for(let i=0;i<25;i++){
   const v=arc(i*flightTime/24)
   points.setXYZ(i,v.x-x,v.y+.09,v.z-z)
   if(i===24){
    this.marker.position.set(v.x-x,v.y+.09,v.z-z)
    const label=dist(v,this.driver).toFixed(1)+' m'
    if(this.readout.value!==label)this.readout.value=label
   }
  }
  points.needsUpdate=true
  this.guide.visible=this.marker.visible=true
 }
 private send(action:string,target?:string){
  if(!this.net.carryAction(action,target))this.notify('Waiting for the world server')
 }
 constructor(private scene:T.Scene,private land:Scenery,private net:Network,private driver:Driver,
  private people:Pedestrians,private notify:(s:string)=>void,private parked:()=>Pose|undefined,private car:()=>T.Group,private cry:(dog:boolean)=>void){
  this.guide.frustumCulled=false;this.marker.rotation.x=-Math.PI/2
  this.cancelThrow();scene.add(this.guide,this.marker)
  this.bar.id='carryActions'
  this.readout.id='throwRange'
  this.readout.setAttribute('aria-live','off')
  document.getElementById('hud')!.append(this.bar,this.readout)
  net.onCarry=e=>e?this.receive(e):this.clear()
 }
 private get me(){return this.net.playerID}
 get restrained(){return !!this.self?.event.grabbed&&this.riding&&!this.self.flight}
 get active(){return !!this.self}
 get riding(){return this.self?.event.target===this.me&&!!this.me}
 get lifting(){return this.self?.event.action==='hold'&&!this.riding}
 private remove(actor:Actor){
  actor.rig.removeFromParent()
  if(actor.motion){
   const mat=actor.motion.body.material
   if(!Array.isArray(mat))mat.dispose()
   if(actor.dog)actor.body.geometry.dispose()
  }
  if(actor.vehicle)removeModel(actor.vehicle)
  this.links.delete(actor.event.id)
  if(!actor.npc){
   this.net.hiddenWalkers.delete(actor.event.target)
   const walker=this.net.actor(actor.event.target)
   if(walker)walker.visible=true
   if(actor.event.target===this.me)this.onLanded?.()
  }
  this.net.lifting.delete(actor.event.id)
  if(this.self===actor){this.self=undefined;this.cancelThrow()}
 }
 private floor=(x:number,z:number)=>this.land.atlas.surface(x,z,this.driver.y)
 private release(actor:Actor){
  const e=actor.event,p=e.parked??e
  if(actor.npc||e.target===this.me){
   const offset=actor.belts.visible||!actor.motion?2.22:1.1
   let x=p.x+Math.cos(p.a)*offset,z=p.z+Math.sin(p.a)*offset
   if(this.land.blocked(x,z,.28,p.y)){
    x=p.x-Math.cos(p.a)*offset;z=p.z-Math.sin(p.a)*offset
    if(this.land.blocked(x,z,.28,p.y)){x=p.x;z=p.z}
   }
   const y=this.floor(x,z)
   if(actor.npc)actor.npc.restore(x,y,z,e.id===this.me)
   else {this.driver.place(x,z,p.a);this.driver.y=y}
  }
  this.remove(actor)
 }
 detach(){
  if(this.self){
   if(!this.self.flight)this.send('release')
   if(this.self.event.id===this.me&&!this.self.event.parked)Object.assign(this.self.event,{x:this.driver.x,y:this.driver.y,z:this.driver.z,a:this.driver.a})
   this.release(this.self)
  }
  this.invite=undefined
  this.buttons()
 }
 private clear(){
  for(const a of this.links.values())this.release(a)
  this.invite=undefined
  this.buttons()
 }
 private receive(e:CarryEvent){
  if(e.action==='error'){this.notify(e.message??'Unavailable');return}
  if(e.action==='invite'||e.action==='rideInvite'){
   if(this.active||this.driver.mode!=='walk'||this.driver.swimming){this.send('release',e.target);return}
   this.invite={ride:e.action==='rideInvite',id:e.target,name:e.name??'Driver',until:performance.now()+12000}
   this.buttons()
   return
  }
  let actor=this.links.get(e.id)
  if(e.action==='release'||e.action==='throw'){
   if(!actor||actor.event.target!==e.target)return
   this.net.lifting.delete(e.id)
   if(actor===this.self)this.cancelThrow()
   if(e.action==='release'){
    actor.event={...e,parked:actor.event.parked}
    this.release(actor)
   }else{
    if(dist(e,this.driver)<14)this.onAction?.('throw')
    actor.event=e;actor.at=performance.now()
    actor.flight=launch(e,this.land.blocked,this.floor,e.distance)
   }
   this.buttons()
   return
  }
  if(e.action==='hold'&&e.grabbed&&e.target===this.me&&!actor)this.onAction?.('grab')
  if(e.action==='tie'&&actor?.event.action!=='tie'&&dist(e,this.driver)<14)this.onAction?.('rope')
  if(e.target===this.me&&this.self?.npc)this.release(this.self)
  if(actor&&(actor.event.target!==e.target||actor.flight)){this.release(actor);actor=undefined}
  if(!actor){
   const seed=e.target.startsWith('npc:')?Number(e.target.slice(4)):undefined
   const npc=seed===undefined?undefined:this.people.reserve(seed)
   const variant=npc?.variant??e.target.charCodeAt(0)%4
   const dog=!!npc&&(variant===1||variant===10)
   const motion=e.action==='seat'?undefined:dog?streetDog(variant===10):walkingPerson(variant)
   const rig=new T.Group(),body=motion?.body??person(true,variant,true),belts=new T.Group()
   if(e.action==='hold'&&dist(e,this.driver)<14)this.cry(dog)
   for(const z of [-.36,.4]){
    const band=new T.Mesh(loop,strap)
    band.position.z=z
    belts.add(band)
   }
   rig.add(body,belts);this.scene.add(rig)
   actor={event:e,rig,body,belts,motion,npc,dog,at:performance.now()};this.links.set(e.id,actor)
  }
  actor.event=e;actor.belts.visible=e.action==='tie'
  if(this.self===actor&&!this.lifting)this.cancelThrow()
  if(actor.vehicle&&!e.parked){removeModel(actor.vehicle);actor.vehicle=undefined}
  if(e.parked?.model&&e.id!==this.me&&!actor.vehicle){
   actor.vehicle=remoteModel(e.parked.model,undefined,dist(e.parked,this.driver)**2,true)
   if(actor.vehicle){
    const occupant=actor.vehicle.getObjectByName('occupant')
    if(occupant)occupant.visible=false
    this.scene.add(actor.vehicle)
   }
  }
  if(e.id===this.me||e.target===this.me){this.self=actor;this.invite=undefined}
  if(e.action==='hold')this.net.lifting.add(e.id)
  else this.net.lifting.delete(e.id)
  if(!actor.npc)this.net.hiddenWalkers.add(e.target)
  this.buttons()
 }
 private nearby(){
  const d=this.driver
  return this.net.peers.find(p=>p.model==='walk'&&Math.hypot(p.x-d.x,p.z-d.z,(p.y??d.y)-d.y)<=(d.mode==='walk'?3:5)&&
   !this.net.hiddenWalkers.has(p.id)&&!this.net.lifting.has(p.id)&&!this.net.muted.has(p.id))
 }
 act(code:string){
  if(!this.net.ready||!this.net.admitted)return
  const d=this.driver,actor=this.self
  if(actor){
   if(actor.flight)return
   if(this.restrained){
    if(actor.event.action==='tie'&&(code==='KeyA'||code==='KeyD')){
     this.net.carryAction('knot',undefined,{seq:actor.event.knot??0,data:code.slice(-1)})
    }
    return
   }
   const a=code==='KeyU'?'release':code==='KeyT'?'tie':''
   if(!a||a!=='release'&&(!this.lifting||d.mode!=='walk'))return
   if(a==='tie'&&(!this.parked()||dist(this.parked()!,d)>5)){this.notify('Stand within 5 m of your parked car');return}
   this.send(a)
   return
  }
  if(this.invite){
   if(code==='KeyU'||code==='KeyG'){
    this.send(code==='KeyG'&&d.mode==='walk'&&!d.swimming?'accept':'release',this.invite.id);this.invite=undefined
   }
  }else if(code==='KeyG'&&!d.swimming){
   const other=this.nearby()
   if(other){this.send(d.mode==='walk'?'ask':'offer',other.id);return}
   if(d.mode!=='walk')return
   const npc=this.people.nearestPerson(d.x,d.y,d.z,true)
   if(!npc||npc.distance>2.5){this.notify('Walk closer to someone');return}
   this.net.carryAction('pickup','npc:'+npc.seed,{x:npc.x,y:npc.y,z:npc.z})
  }
  this.buttons()
 }
 buttons(){
  const d=this.driver,a=this.self,car=this.parked()
  if(this.invite&&performance.now()>=this.invite.until)this.invite=undefined
  const options:[string,string][]=[]
  if(a){
   if(!a.flight){
    if(this.lifting){
     options.push(['Y','Hold to throw'])
     if(car&&dist(car,d)<=5)options.push(['T','Tie · ₹100'])
    }
    if(this.restrained){
     if(a.event.action==='tie'){
      const k=a.event.knot??0
      for(const side of ['A','D'])options.push([side,side==='ADDA'[k]?'Pull! '+(k+1)+'/4':'Slack'])
     }else options.push(['','Held'])
    }else options.push(['U',this.riding?a.event.action==='seat'?'Leave ride':'Get free':'Release'])
   }
  }else if(this.invite){
   options.push(['G',this.invite.name+(this.invite.ride?' · Accept ride':' · Allow carry, throw & tie')],['U','Decline'])
  }else if(this.me&&!d.swimming&&(d.mode==='walk'||Math.abs(d.speed)<1)){
   const peer=this.nearby()
   if(peer)options.push(['G',(d.mode!=='walk'?'Offer ride · ':localStorage.chaos==='on'?'Grab / ask ':'Ask ')+this.net.name(peer.id)])
   else if(d.mode==='walk'){
    const npc=this.people.nearestPerson(d.x,d.y,d.z,true)
    if(npc&&npc.distance<=2.5)options.push(['G',npc.dog?'Pick up dog':'Carry'])
   }
  }
  // Keep the captured button mounted if walking past the car changes the tie option.
  if(this.aiming&&this.lifting)return
  const id=JSON.stringify(options)
  if(this.last===id)return
  this.last=id
  this.bar.replaceChildren(...options.map(([key,title])=>{
   const b=document.createElement('button')
   b.textContent=title+(key?' · '+key:'')
   b.disabled=!key
   if(key==='Y'){
    b.textContent=matchMedia('(pointer:coarse)').matches?'Drag to throw':'Hold Y · Aim'
    b.title='Hold and drag to aim. Release to throw.'
    let x=0,y=0
    b.onpointerdown=e=>{
     if(e.button!==0||!this.beginThrow(e.pointerId))return
     x=e.clientX;y=e.clientY
     b.setPointerCapture(e.pointerId)
    }
    const drag=(e:PointerEvent)=>{
     if(e.pointerId!==this.aimPointer)return
     const unit=Math.max(320,Math.min(innerWidth,innerHeight))
     this.adjustAim((e.clientX-x)*5/unit,(y-e.clientY)*16/unit)
     x=e.clientX;y=e.clientY
    }
    b.onpointermove=drag
    b.onpointerup=e=>{drag(e);this.finishThrow(e.pointerId)}
    b.onlostpointercapture=b.onpointercancel=e=>{if(this.aimPointer===e.pointerId)this.cancelThrow()}
    b.onclick=e=>{if(!e.detail&&this.beginThrow())this.finishThrow()}
   }else b.onclick=()=>this.act('Key'+key)
   return b
  }))
 }
 // Called before local physics. The authoritative server ignores movement
 // from a passenger until release. Keep their own stream centred on the ride.
 follow(){
  const actor=this.self
  if(!actor||!this.riding)return false
  const e=actor.event
  const car=this.net.actor(e.id)
  const p=actor.flight?.((performance.now()-actor.at)/1000)??e.parked??(car?.visible?
   {x:car.position.x+this.land.origin.x,y:car.position.y,z:car.position.z+this.land.origin.z}:
   this.net.peers.find(c=>c.id===e.id)??e)
  const d=this.driver
  d.x=p.x;d.y=p.y??e.y;d.z=p.z;d.speed=d.side=0;d.swimming=false
  return true
 }
 draw(){
  this.aim()
  const origin=this.land.origin,d=this.driver
  for(const actor of this.links.values()){
   const {event:e,rig,body,npc}=actor
   const local=e.id===this.me,remote=this.net.actor(e.id)
   const tied=e.action==='tie'
   const t=(performance.now()-actor.at)/1000
   if(actor.motion){
    if('arms' in actor.motion)pose(actor.motion,'struggle',t,tied?.4:1)
    actor.motion.phase.value=t*12
    actor.motion.pace.value=tied?.37:1.26+.32*Math.sin(6*t)
   }
   if(actor.flight){
    rig.visible=true
    const elapsed=(performance.now()-actor.at)/1000,q=actor.flight(elapsed)
    const u=Math.min(1,elapsed/flightTime)
    rig.position.set(q.x-origin.x,q.y,q.z-origin.z)
    rig.rotation.set(0,-q.a,0)
    body.rotation.set(-Math.sin(u*Math.PI)*.72,0,-Math.PI*.5*(1-u))
    body.position.set(0,-1,0).applyQuaternion(body.quaternion)
    body.position.y+=u
    body.position.z-=.43*(1-u)
    if(u>=1){
     if(dist(q,d)<14)this.onAction?.('land')
     if(npc)npc.restore(q.x,q.y,q.z,local)
     if(e.target===this.me){d.place(q.x,q.z,q.a);d.y=q.y}
     this.remove(actor)
    }
    continue
   }
   if(actor.vehicle&&e.parked)setPose(actor.vehicle,e.parked,this.land)
   const car=local?this.car():actor.vehicle??remote
   rig.visible=local||!!actor.vehicle||!!remote?.visible
   if((tied||e.action==='seat')&&car){
    rig.position.copy(car.position);rig.quaternion.copy(car.quaternion)
   }else if(!local&&!e.parked&&remote){
    rig.position.copy(remote.position);rig.quaternion.copy(remote.quaternion)
   }else{
    const p=e.parked??(local?d:e)
    rig.position.set(p.x-origin.x,p.y,p.z-origin.z)
    rig.rotation.set(0,-p.a,0,'YXZ')
   }
   if(e.action==='seat'){
    const eye=car?.userData.eye??[.41,1.23,.3]
    body.position.set(-eye[0],Math.max(.018,eye[1]-1.01),eye[2]+.035)
    continue
   }
   const top=tied?(car?.userData.height??1.62)+.21:1.43+Math.sin(t*9)*.034
   rig.translateY(top)
   if(!tied)rig.translateZ(-.43)
   if(actor.dog){
    body.position.set(0,tied?-.21:-.31,0);body.rotation.set(0,tied?0:Math.PI/2,.05*Math.sin(t*9))
   }else{
    body.rotation.set(tied?Math.PI/2:.2*Math.sin(t*5),tied?0:.11*Math.cos(t*5),tied?0:-1.48+.16*Math.sin(t*7))
    body.position.set(0,-1,0).applyQuaternion(body.quaternion)
   }
  }
 }
}
