import * as T from 'three/webgpu'
import {dist,project,clamp,type Point} from './map.ts'
import {lifeLocations} from './life.ts'
import {sidewalk} from './pedestrianRoutes.ts'
import {localLife} from './districtLife.ts'
import {snackStand} from './snackStand.ts'
import {makePistol} from './practice.ts'
import {oneShot,pose,type Gesture} from './gestures.ts'
import {flightTime,launch} from './pedestrianContact.ts'
import {finishes} from './materials.ts'
import type {Scenery} from './scenery.ts'
import type {Pedestrians,walkingPerson} from './people.ts'
import type {Network} from './network.ts'
import type {Sound} from './audio.ts'
import type {Driver} from './drive.ts'
import type {StreetEffects} from './streetEffects.ts'

export function counterPosition(land:Scenery,p:Point){
 const map=land.atlas,{s}=map.road(p.x,p.z,-Infinity)
 if(!s||s.road[2]&12||s.length<3)return
 const near=project(s,p.x,p.z),preferred=(p.z-near.z)*s.dx-(p.x-near.x)*s.dz>0?1:-1
 for(const side of [preferred,-preferred])for(const delta of [0,3,-3,6,-6]){
  const foot=sidewalk(s,clamp(near.t+delta,1.4,s.length-1.4),side)
  const nx=s.dz*side,nz=-s.dx*side,x=foot.x-nx*1.09,z=foot.z-nz*1.09,y=map.surface(x,z,-Infinity)
  const safe=(u:number,v:number)=>{
   const X=x+s.dx*u+nx*v,Z=z+s.dz*u+nz*v
   return map.road(X,Z,-Infinity).edge>.32&&!map.water(X,Z)&&!land.blocked(X,Z,.49,y)&&Math.abs(map.surface(X,Z,y)-y)<.27
  }
  if(!safe(0,0)||!safe(-1,0)||!safe(1,0)||!safe(0,1)||!safe(1.57,.23))continue
  return {x,y,z,a:Math.atan2(nx,nz),vendor:{x:x+1.57*s.dx+.23*nx,z:z+1.57*s.dz+.23*nz}}
 }
}
type Stand=NonNullable<ReturnType<typeof counterPosition>>&ReturnType<typeof snackStand>&{seed:number,local:NonNullable<ReturnType<typeof localLife>>}
export class StreetPlay{
 private stand?:Stand
 private taken=new Map<number,number>()
 private next=0
 private nextAction=0
 private nextPop=0
 private action:Gesture='wave'
 private age=2
 private menu=document.createElement('div')
 private steal=document.createElement('button')
 private aim=document.createElement('button')
 private fire=document.createElement('button')
 private cross=document.createElement('div')
 private gun=makePistol()
 private shot=-Infinity
 private rounds=8
 private armed=false
 private charge=new T.Mesh(new T.SphereGeometry(.108,10,8),new T.MeshStandardMaterial({color:0xff2a80,...finishes.rubber}))
 private arc?:ReturnType<typeof launch>
 private agePop=0
 constructor(private scene:T.Scene,private land:Scenery,private net:Network,private people:Pedestrians,
  private actor:ReturnType<typeof walkingPerson>,private sound:Sound,private effects:StreetEffects,private d:Driver,
  private camera:T.PerspectiveCamera,private notify:(s:string)=>void,private canPlay:()=>boolean){
  this.menu.id='street';this.cross.id='sight';this.gun.visible=this.charge.visible=false
  this.menu.hidden=this.cross.hidden=true
  scene.add(this.gun,this.charge)
  const button=(b:HTMLButtonElement,key:string,label:string,symbol:string)=>{
   b.title=label+' · '+key;b.setAttribute('aria-label',b.title);b.textContent=symbol
   b.onclick=()=>this.act(key);this.menu.append(b)
  }
  button(this.steal,'K','Take snacks','Take · K')
  button(document.createElement('button'),'N','Wave','👋')
  button(document.createElement('button'),'P','Confetti popper','✺')
  button(this.aim,'I','Paint pistol','◎')
  button(this.fire,'L','Fire','8')
  document.getElementById('hud')!.append(this.menu,this.cross)
  net.onPop=id=>{
   const p=id===net.playerID?d:net.peers.find(v=>v.id===id)
   if(!p)return
   this.effects.burst({x:p.x,y:(p.y??d.y)+1.16,z:p.z},'pop')
   if(dist(p,d)<10)this.sound.action('pop')
   if(p===d)this.perform('flinch')
  }
 }
 perform(kind:Gesture){this.action=kind;this.age=0;this.armed=false}
 get showing(){return !this.armed&&this.age<1.35}
 get aiming(){return this.armed}
 private findCounter(){
  const {land,d}=this
  let old=this.stand
  if(old&&dist(old,d)<90)return
  if(old){
   old.group.removeFromParent()
   old.group.traverse(o=>{if(o instanceof T.Mesh&&o.geometry.type!=='PlaneGeometry')o.geometry.dispose()})
   this.stand=undefined
  }
  const candidates:Point[]=[]
  for(const p of lifeLocations)if(p.kind==='chai'&&dist(p,d)<85)candidates.push(p)
  for(const [x,z,,,kind] of land.atlas.nearSites(d.x,d.z,64)){
   if(['Cafe','Bakery','Grocery','Shop','Restaurant'].includes(kind))candidates.push({x,z})
  }
  candidates.sort((a,b)=>dist(a,d)-dist(b,d))
  for(const p of candidates.slice(0,10)){
   const at=counterPosition(land,p)
   if(!at||dist(at,d)>88)continue
   const local=localLife(land.atlas.district(at.x,at.z))??this.people.local
   if(!local)continue
   const seed=((Math.imul(Math.round(at.x),3917)^Math.round(at.z))>>>0)%200000000*14+4
   this.stand={...at,...snackStand(local),local,seed}
   this.stand.group.rotation.y=at.a;this.scene.add(this.stand.group)
   break
  }
 }
 private close(){
  const s=this.stand,d=this.d
  return s&&dist(d,s)<2.65&&Math.abs(s.y-d.y)<1.6&&(d.x-s.x)*Math.sin(s.a)+(d.z-s.z)*Math.cos(s.a)>.37?s:undefined
 }
 blocks(x:number,z:number,y:number){
  const s=this.stand
  if(!s||Math.abs(y-s.y)>2.5)return false
  const a=Math.sin(s.a),b=Math.cos(s.a),u=x-s.x,v=z-s.z
  return Math.abs(u*a+v*b)<.85&&Math.abs(u*b-v*a)<1.4
 }
 act(key:string){
  if(!this.canPlay())return
  const t=performance.now(),{d,people,net,sound}=this
  if(key==='I'){
   this.armed=!this.armed;this.age=2;sound.cue('select');return
  }
  if(key==='L'&&this.armed){
   if(t-this.shot<200||!this.rounds)return
   const q=this.camera.position.clone();q.x+=this.land.origin.x;q.z+=this.land.origin.z
   const dir=this.camera.getWorldDirection(new T.Vector3())
   const hit=people.tag(q,dir)
   this.shot=t;this.rounds--;sound.practiceShot(!!hit)
   if(hit)this.effects.burst(hit,'pop')
   this.cross.classList.toggle('hit',!!hit)
   return
  }
  if(t<this.nextAction)return
  if(key==='K'){
   const s=this.close();if(!s)return
   if(this.taken.has(s.seed)){
    this.taken.delete(s.seed);people.forgive(s.seed,d.x,d.z);sound.cue('ready')
   }else{
    this.taken.set(s.seed,t+24000);people.offend(d.x,d.z,8,d.y);sound.action('take')
    this.notify(s.local.protest)
    this.effects.burst({x:s.x,y:s.y+1.36,z:s.z},'take')
   }
   this.perform('grab');net.send({type:'gesture',action:'take'})
  }else if(key==='N'){
   this.perform('wave');people.greet(d.x,d.y,d.z);sound.action('wave')
   net.send({type:'gesture',action:'wave'})
  }else if(key==='P'){
   if(t<this.nextPop)return
   this.perform('grab');sound.action('throw');this.nextPop=t+4000
   const target=net.peers.find(p=>p.model==='walk'&&!net.muted.has(p.id)&&dist(d,p)<6&&Math.abs((p.y??d.y)-d.y)<2)
   if(target&&localStorage.chaos==='on')net.send({type:'gesture',action:'pop',target:target.id})
   this.agePop=0
   this.arc=launch(d,this.land.blocked,(x,z)=>this.land.atlas.surface(x,z,d.y),target?Math.min(5,dist(target,d)):4.5)
  }else return
  this.nextAction=t+800
 }
 tick(){
  const now=performance.now()
  if(now>this.next){
   this.next=now+1100
   for(const [id,t] of this.taken)if(now>t)this.taken.delete(id)
   this.findCounter()
  }
  const s=this.stand
  if(s){
   s.goods.visible=!this.taken.has(s.seed)
   this.people.vendor(s.seed,s.vendor.x,s.y,s.vendor.z)
  }
  this.menu.hidden=!this.canPlay()
  this.steal.hidden=!this.close()
  const title=s&&!s.goods.visible?'Return · K':'Take · K'
  if(this.steal.textContent!==title){this.steal.textContent=title;this.steal.setAttribute('aria-label',title)}
  this.fire.hidden=!this.armed
  this.aim.setAttribute('aria-pressed',String(this.armed))
  if(!this.rounds&&now-this.shot>=1220){this.rounds=8;this.sound.cue('ready')}
  this.fire.textContent=this.rounds?String(this.rounds):'…'
 }
 animate(dt:number,falling:boolean){
  this.age+=dt
  if(!this.canPlay())this.armed=false
  if(falling)pose(this.actor,'fall',Math.max(.2,-this.d.verticalSpeed*.1))
  else oneShot(this.actor,this.action,this.age)
 }
 draw(dt:number){
  const {origin}=this.land
  if(this.stand)this.stand.group.position.set(this.stand.x-origin.x,this.stand.y,this.stand.z-origin.z)
  this.gun.visible=this.armed;this.cross.hidden=!this.armed
  if(this.armed){
   const kick=Math.max(0,1-(performance.now()-this.shot)/180)
   this.gun.position.set(.124,-.165,-.43+.04*kick).applyQuaternion(this.camera.quaternion).add(this.camera.position)
   this.gun.quaternion.copy(this.camera.quaternion);this.gun.rotateY(.11);this.gun.rotateX(.09+.23*kick)
   if(!this.rounds)this.gun.rotateZ(-.68)
  }
  this.charge.visible=!!this.arc
  if(this.arc){
   this.agePop+=dt
   const p=this.arc(this.agePop)
   this.charge.position.set(p.x-origin.x,p.y+.1,p.z-origin.z)
   if(this.agePop>=flightTime){
    this.arc=undefined;this.charge.visible=false
    this.effects.burst({...p,y:p.y+.48},'pop');this.sound.action('pop')
    this.people.offend(p.x,p.z,4.6,p.y)
   }
  }
 }
}
