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
type ArcadeTelemetry=Partial<{
 speedKmh:number
 slipAngle:number
 driftRatio:number
 driftKind:string
 ebrakeTap:number
 trailBrake:number
 nitro:number
 boosting:boolean
 exitTurbo:number
 airborne:boolean
 airTime:number
 landingImpact:number
 nearMiss:number
}>
const colours={blood:[0x9c0823,0x630b1e,0xb51e2c],magic:[0xff691c,0xf9cf69,0xa34aff],pop:[0xffc927,0xff4285,0x66ffe6],hit:[0xff5620,0xffe896],take:[0xffdc5a,0xff8741],burst:[0xff8c09,0xff5222,0xffed8a],spark:[0xffeca4,0xff7e1f]}
export function dustColour(surface:Surface,wet:number,speed:number,sand:boolean){
 if(speed<.8||wet>.33||surface==='asphalt')return
 return surface==='gravel'?0xaaa29b:sand?0xf0cd90:surface==='earth'?0xc67646:0xb5a567
}
function wisps(){
 const size=64,pixels=new Uint8Array(size*size*4)
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=(x-31.5)/32,v=(y-31.5)/32,r=Math.hypot(u,v)
  // Soft multi-lobe billowing alpha instead of a flat radial circle.
  const lobe=1+.18*Math.sin(Math.atan2(v,u)*3+.8)+.1*Math.cos(Math.atan2(v,u)*5-.4)
  const falloff=Math.max(0,1-(r/lobe)**2)
  const soft=falloff*falloff*(1.08-.18*falloff)
  pixels.set([255,255,255,Math.round(255*Math.min(1,soft))],(y*size+x)*4)
 }
 const map=new T.DataTexture(pixels,size,size);map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
 map.generateMipmaps=true;map.needsUpdate=true
 return map
}
function skidAlpha(){
 const w=32,h=16,pixels=new Uint8Array(w*h*4)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const u=(x+.5)/w,v=(y+.5)/h
  // Twin tread groove edges with soft lengthwise fade.
  const groove=.72+.28*Math.cos((u-.5)*Math.PI*6)**2
  const edge=Math.sin(Math.min(1,Math.max(0,u))*Math.PI)**.55
  const ends=Math.sin(Math.min(1,Math.max(0,v))*Math.PI)**.28
  pixels.set([255,255,255,Math.round(255*groove*edge*ends)],(y*w+x)*4)
 }
 const map=new T.DataTexture(pixels,w,h);map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
 map.generateMipmaps=true;map.needsUpdate=true
 return map
}
function flameAlpha(){
 const w=32,h=64,pixels=new Uint8Array(w*h*4)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const u=(x+.5)/w,v=(y+.5)/h
  // On ConeGeometry.rotateX(PI/2), v=0 is the wide nozzle base (-Z) and
  // v=1 is the trailing apex tip (+Z). Keep u periodic so no seam appears.
  const tipFade=Math.pow(Math.max(0,1-v),1.65)
  const baseSoft=Math.min(1,v/.12)
  const wisp=.76+.24*(.5+.5*Math.sin(u*Math.PI*2*3+v*11))
  const alpha=Math.min(1,tipFade*baseSoft*wisp)
  pixels.set([255,255,255,Math.round(255*alpha)],(y*w+x)*4)
 }
 const map=new T.DataTexture(pixels,w,h);map.wrapS=T.RepeatWrapping
 map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
 map.generateMipmaps=true;map.needsUpdate=true
 return map
}
function streakAlpha(){
 const w=8,h=32,pixels=new Uint8Array(w*h*4)
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const u=Math.abs((x+.5)/w*2-1),v=(y+.5)/h
  const fade=Math.max(0,1-u*u)*Math.sin(v*Math.PI)**1.2
  pixels.set([255,255,255,Math.round(255*fade)],(y*w+x)*4)
 }
 const map=new T.DataTexture(pixels,w,h);map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
 map.generateMipmaps=true;map.needsUpdate=true
 return map
}
// Bounded-pool instanced VFX: dust/smoke/rain spray, glowing drift skid ribbons,
// rim sparks, pulsing nitro exhaust flames, and high-speed wind streaks.
export class StreetEffects{
 private pool=Array.from({length:128},()=>({x:0,y:0,z:0,vx:0,vy:0,vz:0,size:0,life:0,age:0,kind:0,color:0}))
 // kind: 0 = gravity spark/debris, 1 = billowing dust/smoke, 2 = fast spark streak
 private mesh=new T.InstancedMesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({map:wisps(),transparent:true,opacity:.68,depthWrite:false}),this.pool.length)
 private mistPool=Array.from({length:36},()=>({x:0,y:0,z:0,vx:0,vy:0,vz:0,size:0,life:0,age:0,color:0xc8dae8}))
 private mistMesh=new T.InstancedMesh(new T.PlaneGeometry(),new T.MeshBasicMaterial({map:wisps(),transparent:true,opacity:.24,depthWrite:false}),36)
 private skids=Array.from({length:180},()=>({x:0,y:0,z:0,a:0,len:0,width:0,life:0,age:0,color:0x111214,opacity:0}))
 private skidMesh=new T.InstancedMesh(
  new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),
  new T.MeshBasicMaterial({map:skidAlpha(),transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2}),
  this.skids.length
 )
 private flames=new T.InstancedMesh(
  new T.ConeGeometry(.14,1.35,10,1,true).rotateX(Math.PI/2),
  new T.MeshBasicMaterial({map:flameAlpha(),color:0xffffff,transparent:true,opacity:.88,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide}),
  6
 )
 private streaks=Array.from({length:28},()=>({x:0,y:0,z:0,vx:0,vy:0,vz:0,a:0,len:0,life:0,age:0,color:0xffffff}))
 private streakMesh=new T.InstancedMesh(
  new T.PlaneGeometry(.055,1).rotateX(Math.PI/2),
  new T.MeshBasicMaterial({map:streakAlpha(),transparent:true,opacity:.55,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide}),
  this.streaks.length
 )
 private cursor=0
 private mistCursor=0
 private skidCursor=0
 private streakCursor=0
 private next=0
 private nextSmoke=0
 private nextSpray=0
 private nextSkid=0
 private nextStreak=0
 private side=1
 private boostState=0
 private turboState=0
 private flameTime=0
 private lastSkid:[{x:number,y:number,z:number}|null,{x:number,y:number,z:number}|null]=[null,null]
 private exhaustPos=new T.Vector3()
 private exhaustQuat=new T.Quaternion()
 private exhaustYaw=new T.Quaternion()
 private matrix=new T.Matrix4()
 private point=new T.Vector3()
 private scale=new T.Vector3()
 private quat=new T.Quaternion()
 private euler=new T.Euler(0,0,0,'YXZ')
 private tint=new T.Color()
 private lastCar?:T.Group
 private lastDriver?:Driver
 constructor(scene:T.Scene){
  this.mesh.frustumCulled=false;this.mesh.visible=false;this.mesh.name='Street particles'
  this.mistMesh.frustumCulled=false;this.mistMesh.visible=false;this.mistMesh.name='Rain spray mist'
  this.skidMesh.frustumCulled=false;this.skidMesh.visible=false;this.skidMesh.name='Drift tyre marks'
  this.flames.frustumCulled=false;this.flames.visible=false;this.flames.name='Nitro exhaust flames'
  this.streakMesh.frustumCulled=false;this.streakMesh.visible=false;this.streakMesh.name='Speed wind streaks'
  scene.add(this.skidMesh,this.mistMesh,this.mesh,this.flames,this.streakMesh)
 }
 burst(p:Point,kind:Burst){
  const big=kind==='burst',palette=colours[kind]
  for(let i=0;i<(big?46:kind==='pop'?26:10);i++){
   const q=this.pool[this.cursor++%this.pool.length],a=i*2.4,v=(big?5:2)*(.3+Math.random())
   Object.assign(q,p,{vx:Math.sin(a)*v,vz:Math.cos(a)*v,vy:Math.random()*(big?9:3),age:0,life:(big?.67:.32)+Math.random()*.27,
    size:big?.44+Math.random()*.87:kind==='pop'?.23:kind==='blood'?.095+Math.random()*.14:.13,kind:0,color:palette[i%palette.length]})
  }
 }
 private emitParticle(x:number,y:number,z:number,vx:number,vy:number,vz:number,size:number,life:number,kind:number,color:number){
  const q=this.pool[this.cursor++%this.pool.length]
  q.x=x;q.y=y;q.z=z;q.vx=vx;q.vy=vy;q.vz=vz;q.size=size;q.life=life;q.age=0;q.kind=kind;q.color=color
 }
 private emitSkid(idx:number,x:number,y:number,z:number,heading:number,width:number,color:number,opacity:number){
  const prev=this.lastSkid[idx]
  if(prev){
   const dx=x-prev.x,dz=z-prev.z,len=Math.hypot(dx,dz)
   if(len<.35)return
   if(len<4.2){
    const s=this.skids[this.skidCursor++%this.skids.length]
    s.x=(x+prev.x)*.5;s.y=(y+prev.y)*.5+.024;s.z=(z+prev.z)*.5
    s.a=Math.atan2(dx,-dz);s.len=len+.08;s.width=width;s.life=7.5;s.age=0;s.color=color;s.opacity=opacity
   }
  }
  this.lastSkid[idx]={x,y,z}
 }
 trail(d:Driver,surface:Surface,wet:number,dt:number,coast:()=>number,car?:T.Group){
  const tel=d as Driver&ArcadeTelemetry
  this.lastDriver=d;this.lastCar=car
  const walk=d.mode==='walk'
  const speed=Math.hypot(d.speed,d.side)
  const drift=walk?0:Math.min(1,Math.max(tel.driftRatio??0,Math.abs(d.side)>3.8&&speed>7?Math.min(1,(Math.abs(d.side)-3.4)/8):0))
  const ebrake=walk?0:tel.ebrakeTap??0
  const boosting=!walk&&!!tel.boosting
  const exitTurbo=walk?0:Math.max(0,Math.min(1,tel.exitTurbo??0))
  this.boostState+=(Number(boosting)-this.boostState)*Math.min(1,dt*14)
  this.turboState+=(exitTurbo-this.turboState)*Math.min(1,dt*14)
  const kmh=tel.speedKmh??speed*3.6
  const s=Math.sin(d.a),c=Math.cos(d.a)
  const rearDist=car?.userData.length?car.userData.length*.34:1.46
  const halfTrack=car?.userData.track?car.userData.track:.84
  // Regular dirt/sand/gravel dust trail (original behavior).
  this.next-=dt
  if(this.next<=0&&d.grounded&&!d.swimming&&surface!=='asphalt'&&wet<=.33&&speed>=.8){
   const color=dustColour(surface,wet,speed,d.y<20&&Math.abs(coast())<90)
   if(color){
    this.next=walk?Math.max(.15,.81/speed):Math.max(.038,.42/speed)
    const side=(this.side*=-1)*(walk?.15:.85),back=walk?.08:rearDist
    this.emitParticle(d.x+side*c-s*back,d.y+.09,d.z+side*s+c*back,.22*side,.38+Math.random()*.4,.1,
     walk?.31:Math.min(1.4,.42+speed*.046),walk?.47:.77,1,color)
   }
  }
  if(walk||!d.grounded||d.swimming){
   this.lastSkid[0]=this.lastSkid[1]=null
   return
  }
  // Arcade drift tire smoke puffs + glowing heat sparks + skid mark ribbons.
  const sliding=drift>.14||ebrake>.22
  if(sliding&&speed>4.5){
   this.nextSmoke-=dt
   if(this.nextSmoke<=0){
    const intensity=Math.max(drift,ebrake*.9)
    this.nextSmoke=Math.max(.022,.068-intensity*.042)
    const smokeCol=surface==='asphalt'?(wet>.22?0xcad6e2:0xeee8df):surface==='gravel'?0xb6a99c:0xc98153
    for(const sideSign of [-1,1]){
     const wx=d.x+sideSign*halfTrack*c-s*rearDist,wz=d.z+sideSign*halfTrack*s+c*rearDist
     const jitter=(Math.random()-.5)*.28
     this.emitParticle(
      wx+jitter,d.y+.14+Math.random()*.1,wz+jitter,
      -d.speed*s*.08+(Math.random()-.5)*.9,.65+intensity*.95+Math.random()*.45,d.speed*c*.08+(Math.random()-.5)*.9,
      (.58+intensity*.88)*(wet>.22?.9:1.12),.48+intensity*.42+Math.random()*.18,1,smokeCol
     )
    }
    // Hard dry drift kicks tiny amber rim/tread sparks behind the rear tires!
    if(surface==='asphalt'&&wet<.3&&drift>.56&&Math.random()<drift){
     const sideSign=Math.random()<.5?-1:1
     const wx=d.x+sideSign*halfTrack*c-s*rearDist,wz=d.z+sideSign*halfTrack*s+c*rearDist
     this.emitParticle(wx,d.y+.1,wz,-s*speed*.22+(Math.random()-.5)*2.4,1.2+Math.random()*2.1,c*speed*.22+(Math.random()-.5)*2.4,.14,.22+Math.random()*.14,2,Math.random()<.45?0xffe8a0:0xff7b24)
    }
   }
   this.nextSkid-=dt
   if(this.nextSkid<=0){
    this.nextSkid=.032
    const hot=surface==='asphalt'&&wet<.25&&drift>.72
    const skidCol=hot?0x5c2614:wet>.25?0x0e141c:0x151618
    const skidOp=Math.min(.78,.28+Math.max(drift,ebrake)*.48)*(wet>.25?.62:1)
    for(let i=0;i<2;i++){
     const sideSign=i?1:-1
     const wx=d.x+sideSign*halfTrack*c-s*rearDist,wz=d.z+sideSign*halfTrack*s+c*rearDist
     this.emitSkid(i,wx,d.y,wz,d.a,.26+drift*.08,skidCol,skidOp)
    }
   }
  }else{
   this.lastSkid[0]=this.lastSkid[1]=null
  }
  // Heavy jump landing sparks & dust puff.
  if((tel.landingImpact??0)>.38&&speed>5){
   const imp=tel.landingImpact!
   for(let i=0;i<4;i++){
    const sideSign=i&1?1:-1
    this.emitParticle(d.x+sideSign*halfTrack*c-s*rearDist,d.y+.12,d.z+sideSign*halfTrack*s+c*rearDist,(Math.random()-.5)*2.2,1.1+imp*1.6,(Math.random()-.5)*2.2,.25+imp*.25,.28,2,0xffb454)
   }
  }
  // Sheer translucent monsoon rain spray mist kicked up behind moving tires.
  if(wet>.24&&speed>8.5){
   this.nextSpray-=dt
   if(this.nextSpray<=0){
    this.nextSpray=Math.max(.05,.12-Math.min(.055,speed*.0018))
    for(const sideSign of [-1,1]){
     const m=this.mistPool[this.mistCursor++%this.mistPool.length]
     const wx=d.x+sideSign*halfTrack*c-s*rearDist,wz=d.z+sideSign*halfTrack*s+c*rearDist
     m.x=wx;m.y=d.y+.17;m.z=wz
     m.vx=-s*speed*.16+(Math.random()-.5)*.9;m.vy=.32+speed*.02+Math.random()*.22;m.vz=c*speed*.16+(Math.random()-.5)*.9
     m.size=Math.min(1.05,.38+speed*.022)*(.75+.35*wet)
     m.life=.26+Math.random()*.14;m.age=0;m.color=0xcadbe8
    }
   }
  }
  // High-speed & nitro boost air-stream wind streaks flanking the car.
  if(boosting||kmh>118){
   this.nextStreak-=dt
   if(this.nextStreak<=0){
    this.nextStreak=boosting?.024:.058
    const st=this.streaks[this.streakCursor++%this.streaks.length]
    const sideSign=Math.random()<.5?-1:1
    const spread=1.35+Math.random()*2.8,ahead=3.5+Math.random()*6.5,h=.55+Math.random()*1.85
    st.x=d.x+sideSign*spread*c+s*ahead;st.y=d.y+h;st.z=d.z+sideSign*spread*s-c*ahead
    const v=speed*1.35+14
    st.vx=-s*v;st.vy=0;st.vz=c*v;st.a=d.a;st.len=boosting?2.8+Math.random()*2.4:1.6+Math.random()*1.4
    st.life=.18+Math.random()*.1;st.age=0;st.color=boosting?0x7ee0ff:0xeaf6ff
   }
  }
 }
 draw(dt:number,camera:T.Camera,land:Scenery){
  const mesh=this.mesh
  let n=0
  for(const q of this.pool){
   if(q.age>=q.life)continue
   q.age+=dt
   const k=1-q.age/q.life
   if(k<=0)continue
   if(q.kind===0||q.kind===2)q.vy-=9.81*dt
   else{q.vx*=.95;q.vz*=.95;q.vy*=.98}
   q.x+=q.vx*dt;q.y+=q.vy*dt;q.z+=q.vz*dt
   const size=q.kind===1?q.size*(.58+(1-k)*1.28)*Math.min(1,k*1.6):q.size*k
   this.point.set(q.x-land.origin.x,q.y,q.z-land.origin.z)
   this.scale.set(size,size*(q.kind===1?.82:q.kind===2?2.4:1),1)
   mesh.setMatrixAt(n,this.matrix.compose(this.point,camera.quaternion,this.scale))
   const brightness=q.kind===1?.62*Math.min(1,k*1.8):q.kind===2?3.4:2
   mesh.setColorAt(n++,this.tint.setHex(q.color).multiplyScalar(brightness))
  }
  mesh.visible=n>0;mesh.count=n
  if(n){mesh.instanceMatrix.needsUpdate=true;mesh.instanceColor!.needsUpdate=true}
  // Update sheer translucent rain spray mist separately from opaque smoke/sparks.
  let mn=0
  for(const m of this.mistPool){
   if(m.age>=m.life)continue
   m.age+=dt
   const k=1-m.age/m.life
   if(k<=0)continue
   m.vx*=.94;m.vz*=.94;m.vy*=.96
   m.x+=m.vx*dt;m.y+=m.vy*dt;m.z+=m.vz*dt
   const size=m.size*(.7+(1-k)*1.05)
   this.point.set(m.x-land.origin.x,m.y,m.z-land.origin.z)
   this.scale.set(size,size*.66,1)
   this.mistMesh.setMatrixAt(mn,this.matrix.compose(this.point,camera.quaternion,this.scale))
   this.mistMesh.setColorAt(mn++,this.tint.setHex(m.color).multiplyScalar(.82*Math.min(1,k*1.7)))
  }
  this.mistMesh.visible=mn>0;this.mistMesh.count=mn
  if(mn){this.mistMesh.instanceMatrix.needsUpdate=true;this.mistMesh.instanceColor!.needsUpdate=true}
  // Update fading drift tire-mark ribbons flush on asphalt.
  let sn=0
  for(const s of this.skids){
   if(s.age>=s.life)continue
   s.age+=dt
   const fade=Math.max(0,1-s.age/s.life)
   if(fade<=0)continue
   this.point.set(s.x-land.origin.x,s.y,s.z-land.origin.z)
   this.euler.set(0,-s.a,0,'YXZ')
   this.quat.setFromEuler(this.euler)
   this.scale.set(s.width,1,s.len)
   this.skidMesh.setMatrixAt(sn,this.matrix.compose(this.point,this.quat,this.scale))
   this.skidMesh.setColorAt(sn++,this.tint.setHex(s.color).multiplyScalar(s.opacity*fade+.12))
  }
  this.skidMesh.visible=sn>0;this.skidMesh.count=sn
  if(sn){this.skidMesh.instanceMatrix.needsUpdate=true;this.skidMesh.instanceColor!.needsUpdate=true}
  // Update pulsing twin nitro / drift-exit turbo exhaust flame cones.
  const power=Math.max(this.boostState,this.turboState*.82)
  const car=this.lastCar,d=this.lastDriver
  if(power>.05&&car&&d&&d.mode!=='walk'){
   this.flameTime+=dt*38
   const isNitro=this.boostState>=this.turboState*.82
   const halfLen=(car.userData.length??4.2)*.48
   const exhausts=d.mode==='bus'?[-.75]:[-.42,.42]
   let fn=0
   for(const ex of exhausts){
    const pulse=.84+.28*Math.sin(this.flameTime+ex*9)+.14*Math.cos(this.flameTime*2.3)
    const lenScale=power*pulse*(isNitro?1.35:.95)
    // Soft outer glowing plasma plume (base at tailpipe, feathered tongue to tip).
    this.exhaustPos.set(ex,.34,halfLen+lenScale*.55).applyQuaternion(car.quaternion).add(car.position)
    this.flames.setMatrixAt(fn,this.matrix.compose(this.exhaustPos,car.quaternion,this.scale.set(power*1.12,power*.92,lenScale)))
    this.flames.setColorAt(fn++,this.tint.setHex(isNitro?0x1daeff:0xff7414).multiplyScalar(1.9))
    // Mid electric-cyan / orange body flame.
    this.exhaustPos.set(ex,.34,halfLen+lenScale*.40).applyQuaternion(car.quaternion).add(car.position)
    this.flames.setMatrixAt(fn,this.matrix.compose(this.exhaustPos,car.quaternion,this.scale.set(power*.72,power*.64,lenScale*.72)))
    this.flames.setColorAt(fn++,this.tint.setHex(isNitro?0x66dcff:0xffb038).multiplyScalar(2.2))
    // Tight bright inner nozzle core.
    this.exhaustPos.set(ex,.34,halfLen+lenScale*.22).applyQuaternion(car.quaternion).add(car.position)
    this.flames.setMatrixAt(fn,this.matrix.compose(this.exhaustPos,car.quaternion,this.scale.set(power*.42,power*.4,lenScale*.42)))
    this.flames.setColorAt(fn++,this.tint.setHex(isNitro?0xdcf8ff:0xfff0ba).multiplyScalar(2.8))
   }
   this.flames.visible=true;this.flames.count=fn
   this.flames.instanceMatrix.needsUpdate=true;this.flames.instanceColor!.needsUpdate=true
  }else{
   this.flames.visible=false;this.flames.count=0
  }
  // Update high-speed wind streaks.
  let wn=0
  for(const st of this.streaks){
   if(st.age>=st.life)continue
   st.age+=dt
   const k=1-st.age/st.life
   if(k<=0)continue
   st.x+=st.vx*dt;st.y+=st.vy*dt;st.z+=st.vz*dt
   this.point.set(st.x-land.origin.x,st.y,st.z-land.origin.z)
   this.euler.set(0,-st.a,0,'YXZ')
   this.exhaustYaw.setFromEuler(this.euler)
   this.scale.set(1,1,st.len*(.7+.4*k))
   this.streakMesh.setMatrixAt(wn,this.matrix.compose(this.point,this.exhaustYaw,this.scale))
   this.streakMesh.setColorAt(wn++,this.tint.setHex(st.color).multiplyScalar(k*1.6))
  }
  this.streakMesh.visible=wn>0;this.streakMesh.count=wn
  if(wn){this.streakMesh.instanceMatrix.needsUpdate=true;this.streakMesh.instanceColor!.needsUpdate=true}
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
