import * as T from 'three/webgpu'
import {Assembly} from './vehicleSurfaces'
import type {Sound} from './audio'
import {el} from './hud'

export function makePistol(){
 const model=new Assembly(),gun=new T.Group()
 model.box('trim',0x222837,[0,0,0],[.041,.053,.215],.006)
 model.box('paint',0x139798,[0,.008,-.012],[.046,.025,.19],.004)
 model.box('rubber',0x263447,[0,-.068,.071],[.041,.108,.055],.008,-.24)
 model.box('paint',0xff8c31,[0,0,-.109],[.042,.039,.025],.004)
 model.box('trim',0x101725,[0,.033,.069],[.037,.013,.02],.004)
 model.box('paint',0x70ffc3,[0,.034,-.072],[.007,.009,.009])
 model.mount(gun,false)
 return gun
}

// A station's training simulator is entirely local. Targets are placed in
// camera space so no other driver can interrupt the round or take a hit.
export function practice(scene:T.Scene,camera:T.PerspectiveCamera,sound:Sound,show:(html:string)=>void){
 show(`<section id="practice" aria-label="Police target practice">
  <div><strong>Range</strong><span id="points">0</span><span id="rounds">8 / 8</span><span id="timer">25 s</span></div>
  <button id="beginRound">Start target practice</button>
  <small id="rangeNote">Tap a disc to fire · Centre hits score double</small>
 </section>`)
 const root=el('practice'),panel=el('panel') as HTMLDialogElement
 const gun=makePistol(),disc=new T.Group(),rig=new T.Group()
 const target=new Assembly()

 for(const [i,color] of [0x101a36,0xf7f1cd,0xff5947,0xffdc44].entries()){
  target.rod('paint',color,[0,0,i*.014],[0,0,i*.014+.015],1-i*.25,32)
 }
 target.mount(disc,false)
 rig.add(gun,disc);scene.add(rig)
 rig.traverse(obj=>obj.layers.set(1))
 let start=0,score=0,rounds=8,cool=0,kick=0,pattern=0,x=0,y=0,r=0
 let aimX=0,aimY=0
 const begin=el('beginRound'),note=el('rangeNote')
 const record='station-range'
 const move=(e:PointerEvent)=>{aimX=e.clientX/innerWidth-.5;aimY=.5-e.clientY/innerHeight}
 root.onpointermove=move
 root.onpointerdown=e=>{
  const now=performance.now()
  if(e.target===begin||!start||e.button!==0||now<cool||now>=start+25000)return
  move(e)
  const hit=Math.hypot(e.clientX-x,e.clientY-y)/r
  if(hit<=1){
   score+=hit<.5?20:10
   el('points').textContent=String(score)
   pattern+=2.46
  }
  sound.practiceShot(hit<=1)
  rounds--;kick=now;cool=now+(rounds?190:1220)
 }
 begin.onclick=()=>{
  score=pattern=0;start=performance.now();rounds=8;cool=kick=0
  el('points').textContent='0';begin.hidden=true;note.textContent='Tap the disc · 10 / 20 pts'
 }
 function tick(){
  if(!root.isConnected||!panel.open){
   rig.removeFromParent()
   rig.traverse(o=>{if(o instanceof T.Mesh)o.geometry.dispose()})
   return
  }
  const now=performance.now(),t=start?(now-start)/1000:0
  if(start&&t>=25){
   const best=Math.max(score,Number(localStorage.getItem(record))||0)
   localStorage.setItem(record,String(best))
   note.textContent='Score '+score+' · Personal best '+best
   begin.hidden=false;begin.textContent='Play again';start=0
  }
  if(!rounds&&now>=cool)rounds=8
  const ammo=rounds?rounds+' / 8':'Reloading'
  if(el('rounds').textContent!==ammo)el('rounds').textContent=ammo
  const remaining=Math.max(0,Math.ceil(25-t))+' s'
  if(el('timer').textContent!==remaining)el('timer').textContent=remaining
  rig.position.copy(camera.position);rig.quaternion.copy(camera.quaternion)
  const h=2*Math.tan(camera.fov*Math.PI/360),w=h*camera.aspect
  const u=Math.sin(pattern+1.55*t)*.31,v=.08+.16*Math.sin(.71*pattern+t*2.2)
  r=Math.max(29,Math.min(innerWidth,innerHeight)*.085)
  x=(.5+u)*innerWidth;y=(.5-v)*innerHeight
  disc.visible=!!start
  disc.position.set(u*w*1.6,v*h*1.6,-1.6)
  disc.scale.setScalar(r*h*1.6/innerHeight)
  const recoil=Math.max(0,1-(now-kick)/180)
  gun.position.set(Math.min(.13,w*.095),-h*.137,-.45+.035*recoil)
  gun.rotation.set(.12+aimY*.36+.24*recoil,.15-aimX*.65,rounds?-.06:-.73)
  requestAnimationFrame(tick)
 }
 tick()
}
