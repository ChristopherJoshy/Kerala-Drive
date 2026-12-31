import * as T from 'three/webgpu'
import {worldClock} from './clock'
import {makeSpirit} from './spirit'
import {finishes} from './materials'
import {contactShade} from './vehicleSurfaces'
import {walkingPerson} from './people'
import {pose} from './gestures'
import {sightDistance} from './shotEffects'
import type {Network} from './network'
import type {Scenery} from './scenery'
import type {Driver} from './drive'
import type {Sound} from './audio'
import type {StreetEffects} from './streetEffects'

export type SpiritEvent={
 action:'ritual'|'move'|'warp'|'hit'|'fade'|'banish'
 start:number,caster:string,name:string,seed:number,target:string,
 x:number,y:number,z:number,hp:number,strike:number
}
function seal(){
 const g=new T.Group()
 const line=new T.LineBasicMaterial({color:0xff982e,transparent:true,opacity:.87})
 for(const [count,step,r] of [[72,1,1.9],[72,1,1.75],[9,4,1.72],[72,1,.79]]){
  const points=Array.from({length:count},(_,i)=>{
   const angle=2*Math.PI*i*step/count
   return new T.Vector3(r*Math.sin(angle),.04,r*Math.cos(angle))
  })
  points.push(points[0])
  g.add(new T.Line(new T.BufferGeometry().setFromPoints(points),line))
 }
 return g
}

// A short, shared vignette uses the same rigs on a separate stage above
// the map. Viewers never travel to the caster or download a second district.
export class Haunting{
 private boss?:ReturnType<typeof makeSpirit>
 private altar?:{root:T.Group,casterShade:T.Mesh,caster:ReturnType<typeof walkingPerson>,victim:ReturnType<typeof walkingPerson>,seal:T.Group}
 private event?:SpiritEvent
 private position=new T.Vector3()
 private hurt=0
 private strike=0
 private erupted=false
 private intro=false
 private staged=false
 get watching(){return this.intro&&this.staged}
 private caption=document.createElement('div')
 private bar=document.createElement('meter')
 private title=document.createElement('strong')
 private seen=0
 constructor(private scene:T.Scene,private land:Scenery,private net:Network,private driver:Driver,private sound:Sound,private fx:StreetEffects,private reduce:MediaQueryList){
  this.caption.id='haunt'
  this.caption.hidden=true
  this.bar.max=100;this.bar.setAttribute('aria-label','Spirit health')
  this.caption.append(this.title,this.bar)
  document.body.append(this.caption)
  net.onSpirit=e=>this.receive(e)
 }
 private receive(e?:SpiritEvent){
  const ending=!e||e.action==='fade'||e.action==='banish'
  if(ending){
   if(e?.action==='banish'){
    this.sound.action('banish')
    this.fx.burst({x:e.x,y:e.y+1.6,z:e.z},'burst')
   }
   this.event=undefined;this.caption.hidden=true
   this.boss?.group.removeFromParent();this.altar?.root.removeFromParent()
   this.intro=false
   return
  }
  const first=this.event?.start!==e.start
  this.event=e;this.seen=performance.now()
  if(first){
   this.boss??=makeSpirit()
   this.boss.group.scale.setScalar(1)
   this.scene.add(this.boss.group)
   this.erupted=false;this.strike=0
   this.intro=e.action==='ritual'
   this.staged=this.intro&&Math.hypot(this.driver.speed,this.driver.side)<1.4&&!this.driver.swimming
   if(this.intro){
    if(this.altar&&this.altar.victim.body.userData.variant!==e.seed%14){
     const a=this.altar
     a.victim.body.removeFromParent()
     if(!Array.isArray(a.victim.body.material))a.victim.body.material.dispose()
     a.victim=walkingPerson(e.seed%14);a.root.add(a.victim.body)
    }
    if(!this.altar){
     const root=new T.Group(),caster=walkingPerson(0),victim=walkingPerson(e.seed%14),ring=seal()
     const dais=new T.Mesh(new T.CylinderGeometry(4.1,4.35,.42,48),
      new T.MeshStandardMaterial({color:0x301b2f,roughness:.82,...finishes.clay}))
     dais.position.y=-.21
     const casterShade=contactShade(.89,.74),shadow=contactShade(2.3,1.78)
     shadow.position.set(.56,.012,.12)
     casterShade.position.set(-1.34,.012,.42)
     root.add(dais,shadow,casterShade,caster.body,victim.body,ring);root.position.y=5200
     this.altar={root,casterShade,caster,victim,seal:ring}
    }
    this.scene.add(this.altar.root)
    this.sound.action('ritual')
   }
  }
  if(first||e.action==='warp')this.position.set(e.x,e.y,e.z)
  if(e.action==='hit')this.hurt=1
  if(e.action==='warp'&&e.target===this.net.playerID)this.sound.action('summon')
  this.bar.value=e.hp
  this.title.textContent=(e.target===this.net.playerID?'Hunting you':'Spirit')+'  ·  '+e.name
 }
 sight(from:T.Vector3,dir:T.Vector3){
  const e=this.event
  return e&&!this.intro?sightDistance(from,dir,e.x,e.y,e.z,3.6,.88):Infinity
 }
 draw(dt:number,cam:T.PerspectiveCamera,locked:boolean){
  const e=this.event,boss=this.boss
  if(!e||!boss)return
  const now=worldClock.now(),t=Math.max(0,(now-e.start)/1000)
  const {group}=boss
  if(t>185){this.receive();return}
  if(this.intro&&this.altar){
   const {root,caster,victim,seal}=this.altar
   const still=this.reduce.matches
   if(t<4&&!locked){
    this.caption.hidden=false;this.caption.className=this.staged?'ritual':''
    this.bar.hidden=true
    const line=e.name+(t<1.92?'   ·   The ritual':'   ·   The seal broke')
    if(this.title.textContent!==line)this.title.textContent=line
    const recoil=T.MathUtils.smoothstep(t,1.88,2.45)
    caster.body.position.set(-1.34-.84*recoil,0,.42)
    this.altar.casterShade.position.x=caster.body.position.x
    caster.body.rotation.set(0,-1.19,0)
    pose(caster,t<1.9?'stretch':'flinch',t<1.9?t:t-1.9)
    victim.body.position.set(.86,.4+Math.sin(t*2)*.12,.11)
    victim.body.rotation.set(.12,1.24,-1.18)
    pose(victim,'struggle',t)
    victim.body.visible=t<1.95
    seal.rotation.y=still?0:t*1.8
    const bloom=T.MathUtils.smoothstep(t,1.74,2.53)
    group.visible=bloom>0;group.scale.setScalar(Math.max(.01,bloom))
    boss.animate(t,Math.sin(Math.PI*bloom),0)
    group.position.set(.56,5200,.12);group.rotation.y=Math.PI+.39
    if(!this.erupted&&t>1.84){this.erupted=true;this.sound.action('summon')}
    // Keep a moving driver's road visible while the incident is announced.
    const onStage=this.staged
    root.visible=onStage;group.visible=group.visible&&onStage
    if(onStage){
     const zoom=still?0:Math.min(1,t/4)
     cam.up.set(0,1,0)
     cam.position.set(1.6-zoom*2.05,5202.38+zoom*.24,Math.max(4.35,3.45/cam.aspect)+.6*zoom)
     cam.lookAt(-.45,5201.08+bloom*.59,0)
    }
    return
   }
   this.intro=false;root.removeFromParent();group.scale.setScalar(1)
   this.title.textContent=(e.target===this.net.playerID?'Hunting you':'Spirit')+'  ·  '+e.name
  }
  const near=Math.hypot(this.driver.x-e.x,this.driver.z-e.z)<155&&performance.now()-this.seen<2500
  group.visible=near&&!locked
  this.caption.hidden=!group.visible;this.caption.className='';this.bar.hidden=false
  if(!group.visible)return
  const k=-Math.expm1(-dt*19),p=this.position
  p.x+=(e.x-p.x)*k;p.y+=(e.y-p.y)*k;p.z+=(e.z-p.z)*k
  const target=e.target===this.net.playerID?this.driver:this.net.peers.find(a=>a.id===e.target)
  if(target)group.rotation.y=Math.atan2(p.x-target.x,p.z-target.z)
  if(e.strike&&this.strike!==e.strike){this.strike=e.strike;this.sound.action('claw')}
  const phase=T.MathUtils.clamp((now-this.strike+600)/940,0,1)
  this.hurt*=Math.exp(-dt*7)
  boss.animate(t,Math.sin(phase*Math.PI)**3,this.hurt)
  group.position.set(p.x-this.land.origin.x,Math.max(p.y,this.land.atlas.surface(p.x,p.z,p.y))+.09+group.position.y,p.z-this.land.origin.z)
 }
}
