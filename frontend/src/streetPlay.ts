import * as T from 'three/webgpu'
import {dist,project,clamp,type Point} from './map.ts'
import {lifeLocations} from './life.ts'
import {sidewalk} from './pedestrianRoutes.ts'
import {localLife} from './districtLife.ts'
import {snackStand} from './snackStand.ts'
import {emoteMenu} from './emotes.ts'
import type {Haunting} from './haunting.ts'
import type {Traffic} from './vehicles.ts'
import {ShotEffects,obstructed,sightDistance} from './shotEffects.ts'
import {makePistol} from './practice.ts'
import {oneShot,pose,type Gesture} from './gestures.ts'
import {launch} from './pedestrianContact.ts'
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
 private fist=document.createElement('button')
 private fire=document.createElement('button')
 private cross=document.createElement('div')
 private gun=makePistol()
 private shot=-Infinity
 private rounds=8
 private armed=false
 private zoom=false
 private loadingUntil=0
 private hp=100
 private shots:ShotEffects
 private vitals=document.createElement('div')
 private magazine=document.createElement('button')
 private targetMeter=document.createElement('div')
 private lastHit=-Infinity
 private lastHurt=-Infinity
 private trigger=false
 private lastPunch=-Infinity
 beforeEmote?:()=>void
 afterEmote?:()=>void
 private gestures=emoteMenu(kind=>{
  if(!this.canPlay())return
  this.perform(kind);this.net.send({type:'gesture',action:kind})
  this.sound.action(kind==='clap'?'pop':'wave')
 },()=>this.afterEmote?.())
 emotes(){
  if(!this.canPlay())return
  this.beforeEmote?.();this.gestures()
 }
 private look=new T.Vector3()
 onDown?:()=>void
 private charge=new T.Mesh(new T.SphereGeometry(.108,10,8),new T.MeshStandardMaterial({color:0xff2a80,...finishes.rubber}))
 private arc?:ReturnType<typeof launch>
 private agePop=0
 constructor(private scene:T.Scene,private land:Scenery,private net:Network,private people:Pedestrians,private traffic:Traffic,private haunting:Haunting,
  private actor:ReturnType<typeof walkingPerson>,private sound:Sound,private effects:StreetEffects,private d:Driver,
  private camera:T.PerspectiveCamera,private notify:(s:string)=>void,private canPlay:()=>boolean){
  this.shots=new ShotEffects(scene)
  this.vitals.id='vitals';this.vitals.hidden=true
  this.vitals.innerHTML='<span>+</span><meter min="0" max="100" value="100" aria-label="Health"></meter><b>100</b>'
  this.targetMeter.id='targetHealth';this.targetMeter.hidden=true
  this.targetMeter.innerHTML='<meter min="0" max="100" aria-label="Target health"></meter>'
  this.menu.id='street';this.cross.id='sight';this.gun.visible=this.charge.visible=false
  this.menu.hidden=this.cross.hidden=true
  scene.add(this.gun,this.charge)
  const button=(b:HTMLButtonElement,key:string,label:string,symbol:string)=>{
   b.title=label+' · '+key;b.setAttribute('aria-label',b.title);b.textContent=symbol
   if(b!==this.steal)b.dataset.hint=key==='I'?'1':key
   b.onclick=()=>this.act(key);this.menu.append(b)
  }
  button(this.steal,'K','Take snacks','Take · K')
  button(document.createElement('button'),'H','Emotes','☺')
  button(this.fist,'L','Punch','✊')
  button(document.createElement('button'),'P','Confetti popper','✺')
  button(this.aim,'I','Pistol','◎')
  button(this.fire,'L','Fire','8')
  button(this.magazine,'R','Reload','↻')
  this.fire.id='fire';this.fire.hidden=this.magazine.hidden=true
  this.fire.onclick=e=>{if(e.detail===0)this.act('L')}
  this.fire.onpointerdown=e=>{
   if(e.button!==0)return
   this.fire.setPointerCapture(e.pointerId)
   this.trigger=true;this.focus(true);this.act('L')
   let x=e.clientX,y=e.clientY
   this.fire.onpointermove=move=>{
    if(move.pointerId!==e.pointerId)return
    const gain=2.1/Math.max(375,Math.min(innerWidth,innerHeight))
    this.onLook?.((move.clientX-x)*gain,(move.clientY-y)*gain)
    x=move.clientX;y=move.clientY
   }
  }
  this.fire.onlostpointercapture=()=>{this.trigger=false;this.focus(false);this.fire.onpointermove=null}
  this.magazine.onclick=()=>this.reload()
  document.getElementById('hud')!.append(this.menu,this.cross,this.vitals,this.targetMeter)
  net.onCombat=e=>{
   if(e.action==='punch'&&e.id===net.playerID&&e.target)this.confirm(e.health??0)
   if(e.action==='fire'&&e.start&&e.end){
    if(e.target&&e.target!=='spirit')this.effects.burst(new T.Vector3(...e.end),'blood')
    if(e.id!==net.playerID){
     this.shots.trace(new T.Vector3(...e.start),new T.Vector3(...e.end))
     if(Math.hypot(d.x-e.start[0],d.z-e.start[2])<22)sound.practiceShot(false)
    }else if(e.target)this.confirm(e.health??0)
   }
   if(e.target===net.playerID&&e.health!==undefined){
    if(e.health<this.hp){this.lastHurt=performance.now();sound.action('wound');this.effects.burst({x:d.x,y:d.y+1.16,z:d.z},'blood')}
    this.hp=e.health
    if(!this.hp)this.onDown?.()
   }
  }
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
 get focused(){return this.armed&&this.zoom}
 onLook?:(dx:number,dy:number)=>void
 focus(active:boolean){
  if(active&&!this.canPlay())return
  if(active)this.armed=true
  this.zoom=active
 }
 reload(){
  if(!this.armed||!this.canPlay()||this.rounds===8||this.loadingUntil)return
  this.loadingUntil=performance.now()+1250
  this.sound.action('reload')
  this.net.send({type:'combat',action:'reload'})
 }
 restore(){this.hp=100;this.rounds=8;this.loadingUntil=0;this.trigger=this.zoom=this.armed=false;this.lastHurt=-Infinity}
 private confirm(health:number){
  this.lastHit=performance.now()
  this.targetMeter.querySelector('meter')!.value=health
 }
 private shoot(t:number){
  if(t-this.shot<220||!this.rounds||this.loadingUntil)return
  const {camera,d,land}=this
  const dir=camera.getWorldDirection(new T.Vector3())
  const from=camera.position.clone()
  from.x+=land.origin.x;from.z+=land.origin.z
  const view=obstructed(land,from,dir,50)
  // Converge the muzzle ray on what is under the crosshair. Using the
  // far plane for close targets would miss by the full shoulder offset.
  let aim=this.people.sight(from,dir,view)?.distance??view
  aim=Math.min(aim,this.traffic.sight(from,dir,aim)??aim,this.haunting.sight(from,dir))
  if(localStorage.duels!=='off')for(const p of this.net.peers){
   if(p.y===undefined||this.net.muted.has(p.id))continue
   const seated=p.model!=='walk',side=seated?.42:0
   aim=Math.min(aim,sightDistance(from,dir,p.x+side*Math.cos(p.a),p.y+(seated?.49:0),p.z+side*Math.sin(p.a),p.model==='bus'?2.8:seated?1.32:2.06,seated?.52:.46))
  }
  const end=from.addScaledVector(dir,aim)
  const start=new T.Vector3(d.x,d.y+1.55,d.z)
  dir.subVectors(end,start)
  const length=dir.length()
  if(length<.08||dir.dot(camera.getWorldDirection(this.look))<=0)return
  dir.normalize()
  // Give moving targets a little depth past their centre plane, but
  // never extend a shot through cover or past the server's range check.
  const solid=obstructed(land,start,dir,Math.min(51,aim<view?length+1:length))
  const foot=this.people.sight(start,dir,solid)
  const hit=this.traffic.tag(start,dir,foot?.distance??solid)??(foot&&this.people.tag(start,dir,solid))
  end.copy(start).addScaledVector(dir,hit?.distance??solid)
  const wall=!hit&&(solid<length||aim===view&&view<50)
  if(hit){this.confirm(hit.health);this.sound.action('wound')}
  if(hit||wall)this.effects.burst(end,hit?'blood':'spark')
  this.shots.trace(start.addScaledVector(dir,Math.min(.84,solid*.5)),end,wall)
  this.net.shoot(end)
  this.shot=t;this.rounds--;this.sound.practiceShot(!!hit)
  if(!this.rounds)this.loadingUntil=t+1250
 }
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
  if(key==='H'){this.emotes();return}
  if(key==='L'&&!this.armed){
   if(t-this.lastPunch<510)return
   this.lastPunch=t;this.perform('punch')
   const start=new T.Vector3(d.x,d.y+1.25,d.z),dir=new T.Vector3(Math.sin(d.a),0,-Math.cos(d.a))
   const reach=obstructed(this.land,start,dir,2.15),hit=people.tag(start,dir,reach,18)
   if(hit){this.confirm(hit.health);this.effects.burst(start.addScaledVector(dir,hit.distance),'hit')}
   sound.action(hit?'hit':'throw');net.punch(hit?.distance??reach);return
  }
  if(key==='I'){
   this.zoom=false;this.armed=!this.armed;this.age=2;sound.action('equip');return
  }
  if(key==='L'&&this.armed){
   this.shoot(t)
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
   if(target&&localStorage.chaos!=='off')net.send({type:'gesture',action:'pop',target:target.id})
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
  this.fire.hidden=this.magazine.hidden=!this.armed
  this.fist.hidden=this.armed
  this.vitals.hidden=this.d.mode!=='walk'&&this.hp===100
  const hp=this.vitals.querySelector('meter')!
  if(hp.value!==this.hp){hp.value=this.hp;this.vitals.querySelector('b')!.textContent=String(this.hp)}
  this.aim.setAttribute('aria-pressed',String(this.armed))
  if(this.loadingUntil&&now>=this.loadingUntil){this.loadingUntil=0;this.rounds=8;this.sound.cue('ready')}
  const ammo=this.loadingUntil?'…':String(this.rounds)
  if(this.fire.textContent!==ammo)this.fire.textContent=ammo
 }
 animate(dt:number,falling:boolean){
  this.age+=dt
  if(!this.canPlay())this.armed=this.zoom=false
  if(this.trigger&&this.armed)this.shoot(performance.now())
  if(this.armed){
   pose(this.actor,'shoot',1)
   const pitch=Math.asin(this.camera.getWorldDirection(this.look).y)
   const raise=(this.loadingUntil?-.85:pitch)+.16*Math.max(0,1-(performance.now()-this.shot)/145)
   this.actor.arms.value.x+=raise;this.actor.arms.value.y+=raise
   if(falling)this.actor.posture.value.z=.7
  }else if(falling&&this.d.verticalSpeed>-4.8)pose(this.actor,'jump',.2,Math.min(1,(4.8+this.d.verticalSpeed)*.8))
  else if(falling)pose(this.actor,'fall',Math.max(.2,-this.d.verticalSpeed*.1))
  else oneShot(this.actor,this.action,this.age)
 }
 draw(dt:number){
  const {origin}=this.land
  if(this.stand)this.stand.group.position.set(this.stand.x-origin.x,this.stand.y,this.stand.z-origin.z)
  this.shots.update(dt,origin)
  const now=performance.now()
  this.vitals.classList.toggle('hurt',now-this.lastHurt<360)
  this.gun.visible=this.armed;this.cross.hidden=!this.armed
  this.targetMeter.hidden=now-this.lastHit>1400
  if(this.armed){
   const kick=Math.max(0,1-(now-this.shot)/145)
   this.cross.classList.toggle('hit',now-this.lastHit<220)
   this.cross.classList.toggle('kick',kick>.45)
   const {x,y,z,a}=this.d
   this.gun.quaternion.copy(this.camera.quaternion)
   if(this.loadingUntil)this.gun.rotation.set(-.85,-a,-.4,'YXZ')
   else this.gun.rotateX(.16*kick)
   this.gun.position.set(0,.063,-.696).applyQuaternion(this.gun.quaternion)
   this.gun.position.x+=x-origin.x+.042*Math.cos(a)
   this.gun.position.z+=z-origin.z+.042*Math.sin(a)
   this.gun.position.y+=y+1.54
  }
  this.charge.visible=!!this.arc
  if(this.arc){
   this.agePop+=dt
   const p=this.arc(this.agePop)
   this.charge.position.set(p.x-origin.x,p.y+.1,p.z-origin.z)
   if(this.agePop>=this.arc.duration){
    this.arc=undefined;this.charge.visible=false
    this.effects.burst({...p,y:p.y+.48},'pop');this.sound.action('pop')
    this.people.offend(p.x,p.z,4.6,p.y)
   }
  }
 }
}
