import * as T from 'three/webgpu'
import type {Scenery} from './scenery.ts'
import type {Sound} from './audio.ts'
import type {Driver} from './drive.ts'
import {walkingPerson,footContact} from './people.ts'
import {pose} from './gestures.ts'
import {finishes} from './materials.ts'

type Point={x:number,y:number,z:number}
type Surface='asphalt'|'earth'|'grass'|'gravel'
type Burst='blood'|'magic'|'pop'|'hit'|'take'|'burst'|'spark'
const colours={blood:[0x9c0823,0x630b1e,0xb51e2c],magic:[0xff691c,0xf9cf69,0xa34aff],pop:[0xffc927,0xff4285,0x66ffe6],hit:[0xff5620,0xffe896],take:[0xffdc5a,0xff8741],burst:[0xff8c09,0xff5222,0xffed8a],spark:[0xffeca4,0xff7e1f]}
export function dustColour(surface:Surface,wet:number,speed:number,sand:boolean){
 if(speed<.8||wet>.33||surface==='asphalt')return
 return surface==='gravel'?0xaaa29b:sand?0xf0cd90:surface==='earth'?0xc67646:0xb5a567
}
function wisps(){
 const pixels=new Uint8Array(32*32*4)
 for(let i=0;i<1024;i++){
  const r=Math.hypot(i%32-15.5,(i>>5)-15.5)/16
  pixels.set([255,255,255,Math.round(255*Math.max(0,1-r*r)**2)],i*4)
 }
 const map=new T.DataTexture(pixels,32,32);map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
 map.generateMipmaps=true;map.needsUpdate=true
 return map
}
// One draw for short-lived particles, including dirt kicked up at shoe and tyre contacts.
export class StreetEffects{
 private pool=Array.from({length:64},()=>({x:0,y:0,z:0,vx:0,vy:0,vz:0,size:0,life:0,age:0,dust:false,color:0}))
 private mesh=new T.InstancedMesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({map:wisps(),transparent:true,depthWrite:false}),this.pool.length)
 private cursor=0
 private next=0
 private side=1
 private matrix=new T.Matrix4()
 private point=new T.Vector3()
 private scale=new T.Vector3()
 private tint=new T.Color()
 constructor(scene:T.Scene){
  this.mesh.frustumCulled=false;this.mesh.visible=false;this.mesh.name='Street particles';scene.add(this.mesh)
 }
 burst(p:Point,kind:Burst){
  const big=kind==='burst',palette=colours[kind]
  for(let i=0;i<(big?46:kind==='pop'?26:10);i++){
   const q=this.pool[this.cursor++%this.pool.length],a=i*2.4,v=(big?5:2)*(.3+Math.random())
   Object.assign(q,p,{vx:Math.sin(a)*v,vz:Math.cos(a)*v,vy:Math.random()*(big?9:3),age:0,life:(big?.67:.32)+Math.random()*.27,
    size:big?.44+Math.random()*.87:kind==='pop'?.23:kind==='blood'?.095+Math.random()*.14:.13,dust:false,color:palette[i%palette.length]})
  }
 }
 trail(d:Driver,surface:Surface,wet:number,dt:number,coast:()=>number){
  this.next-=dt
  if(this.next>0||!d.grounded||d.swimming||surface==='asphalt'||wet>.33)return
  const speed=Math.hypot(d.speed,d.side),walk=d.mode==='walk'
  if(speed<.8)return
  const color=dustColour(surface,wet,speed,d.y<20&&Math.abs(coast())<90)
  if(!color)return
  this.next=walk?Math.max(.15,.81/speed):Math.max(.038,.42/speed)
  const q=this.pool[this.cursor++%this.pool.length],side=(this.side*=-1)*(walk?.15:.85),back=walk?.08:1.46
  const s=Math.sin(d.a),c=Math.cos(d.a)
  Object.assign(q,{x:d.x+side*c-s*back,y:d.y+.09,z:d.z+side*s+c*back,vx:.22*side,vy:.38+Math.random()*.4,vz:.1,
   size:walk?.31:Math.min(1.4,.42+speed*.046),life:walk?.47:.77,dust:true,age:0,color})
 }
 draw(dt:number,camera:T.Camera,land:Scenery){
  const mesh=this.mesh
  let n=0
  for(const q of this.pool){
   if(q.age>=q.life)continue
   q.age+=dt
   const k=1-q.age/q.life
   if(k<=0)continue
   if(!q.dust)q.vy-=9.81*dt
   q.x+=q.vx*dt;q.y+=q.vy*dt;q.z+=q.vz*dt
   const size=q.size*(q.dust?Math.sqrt(k)*(1.95-1.42*k):k)
   this.point.set(q.x-land.origin.x,q.y,q.z-land.origin.z)
   this.scale.set(size,size*(q.dust?.77:1),1)
   mesh.setMatrixAt(n,this.matrix.compose(this.point,camera.quaternion,this.scale))
   mesh.setColorAt(n++,this.tint.setHex(q.color).multiplyScalar(q.dust?.65:2))
  }
  mesh.visible=n>0;mesh.count=n
  if(n){mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor!.needsUpdate=true}
 }
}

function detention(){
 const group=new T.Group(),officer=walkingPerson(10,true),suspect=walkingPerson(0)
 // Khaki uniform and cap, separate geometry so civilian templates stay intact.
 const cap=new T.MeshStandardMaterial({color:0x947349,...finishes.fabric})
 const hat=new T.Mesh(new T.CylinderGeometry(.13,.145,.091,14),cap)
 hat.position.y=1.696
 const brim=new T.Mesh(new T.BoxGeometry(.22,.014,.13),cap);brim.position.set(0,1.66,-.113)
 officer.body.add(hat,brim)
 const cuffs=new T.Group(),steel=new T.MeshStandardMaterial({color:0xbdd5e9,roughness:.32,metalness:.79,...finishes.metal})
 for(const k of [-1,1]){
  const ring=new T.Mesh(new T.TorusGeometry(.053,.013,7,18),steel)
  ring.position.x=k*.08;ring.rotation.x=Math.PI/2;cuffs.add(ring)
 }
 cuffs.add(new T.Mesh(new T.BoxGeometry(.09,.016,.019),steel))
 cuffs.position.set(0,1.057,.196)
 group.add(suspect.body,officer.body,cuffs,footContact())
 return {group,officer,suspect,cuffs}
}
export class Cutscenes{
 private panel=document.createElement('div')
 private arrest?:ReturnType<typeof detention>
 private elapsed=0
 private focus=new T.Vector3()
 private at=new T.Vector3()
 private finish?:()=>void
 private cue=false
 mode?:'arrest'|'grab'|'burst'
 get locked(){return this.mode==='burst'||this.mode==='arrest'}
 private scene:T.Scene
 private sound:Sound
 private effects:StreetEffects
 private reduce:MediaQueryList
 constructor(scene:T.Scene,sound:Sound,effects:StreetEffects,reduce:MediaQueryList){
  this.scene=scene;this.sound=sound;this.effects=effects;this.reduce=reduce
  this.panel.id='sceneCue';this.panel.setAttribute('role','status');this.panel.hidden=true
  document.body.append(this.panel)
 }
 start(mode:'arrest'|'grab'|'burst',d:Driver,done?:()=>void){
  if(this.locked)return
  this.elapsed=0;this.finish=done;this.cue=false;this.mode=mode
  this.panel.hidden=false;this.panel.dataset.kind=mode
  this.panel.textContent=mode==='grab'?'You’ve been kidnapped':mode==='burst'?'Wiped out':''
  if(mode==='burst'){
   this.panel.innerHTML='<div class="defeat"><svg viewBox="0 0 96 28" aria-hidden="true"><path d="M0 15H32L38 7L45 23L52 2L58 15H96"/></svg><strong>You died</strong><span>Returning to hospital</span><i></i></div>'
  }
  if(mode==='arrest'){
   this.arrest??=detention()
   this.scene.add(this.arrest.group)
  }else{
   this.sound.action(mode==='burst'?'down':mode)
   if(mode==='burst')this.effects.burst({x:d.x,y:d.y+.6,z:d.z},'blood')
  }
 }
 update(dt:number,held:boolean){
  if(!this.mode)return
  this.elapsed+=dt
  if(this.mode==='arrest'&&this.elapsed>=1.12&&!this.cue){this.cue=true;this.sound.action('cuff')}
  if(this.elapsed<(this.mode==='arrest'?2.12:this.mode==='burst'?2.85:1.4)&&(this.mode!=='grab'||held))return
  this.arrest?.group.removeFromParent();this.panel.hidden=true
  const done=this.finish;this.finish=undefined;this.mode=undefined;done?.()
 }
 camera(camera:T.PerspectiveCamera,d:Point&{a:number,mode:string},land:Scenery){
  if(!this.mode)return
  const t=this.elapsed,still=this.reduce.matches
  const x=d.x-land.origin.x,z=d.z-land.origin.z
  if(this.mode==='arrest'){
   const {group,officer,suspect,cuffs}=this.arrest!
   const offset=d.mode==='walk'?0:1.98
   const side=land.blocked(d.x+offset*Math.cos(d.a),d.z+offset*Math.sin(d.a),.4,d.y)?-offset:offset
   const sx=x+side*Math.cos(d.a),sz=z+side*Math.sin(d.a)
   group.position.set(sx,land.atlas.surface(sx+land.origin.x,sz+land.origin.z,d.y),sz)
   group.rotation.y=-d.a
   const approach=Math.min(1,t/.79),reach=Math.max(0,Math.min(1,(t-.73)/.33))
   officer.body.position.set(.29-.26*reach,0,1.63-.95*approach)
   officer.pace.value=approach<1?.85:0;officer.phase.value=t*10
   pose(officer,'arrest',t,reach);pose(suspect,'cuff',t,Math.min(1,t/.82))
   cuffs.visible=this.cue
   const close=t>.95&&!still
   this.focus.set(0,close?1.17:1.38,.32)
   this.at.set((side>=0?1:-1)*(close?1.64:2.9),close?1.24:1.97,close?.84:1.72)
   group.localToWorld(this.focus);group.localToWorld(this.at)
  }else{
   if(still)return
   const fall=this.mode==='burst',a=d.a+.88+.56*t,range=fall?3+t:3.5
   this.focus.set(x,d.y+(fall?.67:1.37),z)
   this.at.set(x-range*Math.sin(a),d.y+(fall?2.5+t*2:2.12),z+range*Math.cos(a))
  }
  for(let i=1;i<=8;i++){
   const u=i/8,x=this.focus.x+(this.at.x-this.focus.x)*u+land.origin.x,z=this.focus.z+(this.at.z-this.focus.z)*u+land.origin.z
   const y=this.focus.y+(this.at.y-this.focus.y)*u
   if(land.blocked(x,z,.16,y)||land.atlas.surface(x,z,d.y)>y-.2){
    if(i<4)return
    this.at.lerp(this.focus,1-(i-1)/8);break
   }
  }
  camera.position.copy(this.at);camera.lookAt(this.focus)
 }
}
