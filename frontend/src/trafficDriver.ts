import * as T from 'three/webgpu'
import {walkingPerson} from './people.ts'
import {pose} from './gestures.ts'
import {dist,type Point} from './map.ts'
import type {Scenery} from './scenery.ts'
import type {NPC} from './vehicles.ts'

export type Reaction='warning'|'chase'|'fight'|'cooldown'|'flee'
export type Confrontation='warning'|'chase'|'swing'|'hit'|'escape'|'flee'
export type FootPose=[x:number,y:number,z:number,a:number,phase:number,punch:number]

// Only active confrontations allocate a driver. Match the variant already
// seated in the near vehicle, keeping its shared geometry and clothes.
export class TrafficDriver{
 private actor:ReturnType<typeof walkingPerson>
 private seat?:T.Object3D
 private elapsed=0
 private recovering=0
 private blockedFor=0
 dead=false
 pose:FootPose
 constructor(scene:T.Scene,c:NPC,pose:FootPose){
  this.pose=pose
  this.seat=c.vehicle.getObjectByName('occupant')
  if(this.seat)this.seat.visible=false
  this.actor=walkingPerson(this.seat?.userData.variant??c.vehicle.userData.variant)
  scene.add(this.actor.body)
 }
 dispose(){
  if(this.seat)this.seat.visible=true
  this.actor.body.removeFromParent()
  this.actor.material.dispose()
 }
 die(){
  if(this.dead)return
  this.dead=true;this.elapsed=0;this.pose[5]=0
  this.actor.pace.value=0
  pose(this.actor,'death',2,1)
 }
 private static clear(land:Scenery,c:NPC,x:number,z:number,y:number){
  if(land.blocked(x,z,.31,y)||land.atlas.immersion(x,z,y)!==undefined)return false
  const sn=Math.sin(c.a),cs=Math.cos(c.a),dx=x-c.x,dz=z-c.z
  return Math.abs(dx*sn-dz*cs)>c.vehicle.userData.nose+.32||
   Math.abs(dx*cs+dz*sn)>c.vehicle.userData.width*.5+.31
 }
 static exit(land:Scenery,c:NPC){
  for(const side of [1,-1]){
   const offset=side*(c.vehicle.userData.width*.5+.61)
   const x=c.x+Math.cos(c.a)*offset,z=c.z+Math.sin(c.a)*offset,y=land.atlas.surface(x,z,c.y)
   if(Math.abs(y-(c.y??y))<.8&&TrafficDriver.clear(land,c,x,z,y))return {x,z,y}
  }
 }
 // Remote drivers are visual replicas. Only the simulator, which is also
 // the chased player, can resolve its own interruption on contact.
 draw(land:Scenery,dt:number,remote?:FootPose){
  if(this.dead){
   const [x,y,z,a]=this.pose
   this.actor.pace.value=0
   this.actor.body.position.set(x-land.origin.x,y-.035,z-land.origin.z)
   this.actor.body.rotation.set(-Math.PI/2,-a,0,'YXZ')
   return
  }
  const pose=this.pose
  if(remote){
   const t=1-Math.exp(-18*dt)
   for(let i=0;i<3;i++)pose[i]+=(remote[i]-pose[i])*t
   for(let i=3;i<5;i++)pose[i]+=Math.atan2(Math.sin(remote[i]-pose[i]),Math.cos(remote[i]-pose[i]))*t
   pose[5]+=(remote[5]-pose[5])*t
  }
  const [x,y,z,a,phase,attack]=pose
  const {body,pace}=this.actor
  body.position.set(x-land.origin.x,y-.035,z-land.origin.z)
  body.rotation.y=-a
  const speed=Math.abs(Math.atan2(Math.sin(phase-this.actor.phase.value),Math.cos(phase-this.actor.phase.value)))/Math.max(.001,dt)
  pace.value+=(Math.min(1.66,speed*.15)-pace.value)*(1-Math.exp(-13*dt))
  this.actor.phase.value=phase
  this.actor.attack.value=attack
 }
 step(land:Scenery,c:NPC,player:Point&{mode?:string,y?:number},dt:number,event:(kind:Confrontation)=>void){
  if(this.dead)return false
  const p=this.pose
  const returning=c.reaction!=='fight'||player.mode!=='walk'
  const goal=returning?TrafficDriver.exit(land,c):player
  if(!goal||c.velocity>1)return false
  const dx=goal.x-p[0],dz=goal.z-p[2],distance=Math.hypot(dx,dz)
  if(returning&&distance<.29)return false
  const yaw=Math.atan2(dx,-dz)
  p[3]+=Math.atan2(Math.sin(yaw-p[3]),Math.cos(yaw-p[3]))*(1-Math.exp(-dt*14))
  const reach=!returning&&distance<1.35&&Math.abs(p[1]-(goal.y??p[1]))<.7&&
   TrafficDriver.clear(land,c,p[0]+dx*.5,p[2]+dz*.5,p[1])
  this.recovering=Math.max(0,this.recovering-dt)
  if(reach&&!this.recovering&&!this.elapsed){event('swing');this.elapsed=.001}
  if(this.elapsed){
   const previous=this.elapsed
   this.elapsed+=dt
   // Visible wind-up, contact at max extension, recovery. Stepping away
   // during that wind-up evades the hit, including on a slow frame.
   p[5]=Math.sin(Math.min(1,this.elapsed/.62)*Math.PI)**2
   if(previous<.31&&this.elapsed>=.31&&reach)event('hit')
   if(this.elapsed>=.62){this.elapsed=p[5]=0;this.recovering=.87}
  }else if(!reach){
   const step=Math.min(distance,(returning?2.8:4.1)*dt)
   // Test both sides of parked cars and obstructions. Give up a blocked
   // approach instead of walking through buildings, walls or the canal.
   for(const offset of [0,.65,-.65,1.3,-1.3,1.82,-1.82]){
    const x=p[0]+Math.sin(yaw+offset)*step,z=p[2]-Math.cos(yaw+offset)*step
    if(!TrafficDriver.clear(land,c,x,z,p[1]))continue
    const y=land.atlas.surface(x,z,p[1])
    if(Math.abs(y-p[1])>.41)continue
    p[0]=x;p[1]=y;p[2]=z;p[4]=(p[4]+step*3.03)%(Math.PI*2)
    break
   }
   this.blockedFor=dist(goal,{x:p[0],z:p[2]})>=distance-step*.05?this.blockedFor+dt:0
   if(this.blockedFor>2.1)return false
  }
  this.draw(land,dt)
  return true
 }
}
