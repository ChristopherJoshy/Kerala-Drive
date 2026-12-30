import type {Vector3} from 'three/webgpu'
import type {Scenery} from './scenery.ts'

// Sweep the shoulder and boom together. Move in immediately on contact,
// ease out on clearance, and keep the centre ray independent of movement.
export class WalkCamera{
 private clearance=1
 private zoom=0
 reset(){this.clearance=1;this.zoom=0}
 update(dt:number,land:Scenery,pos:Vector3,forward:Vector3,eye:Vector3,target:Vector3,
   tilt:number,third:boolean,aim:boolean,throwing:boolean,swim:boolean){
  this.zoom+=((aim?1:0)-this.zoom)*(1-Math.exp(-16*dt))
  // Zoom along the sight line so a stationary crosshair stays on target.
  const pitch=throwing?.36:tilt+(third?.135:0)
  const reach=third?(throwing?3.9:3.65-1.87*this.zoom):0
  const offset=third?(throwing?.91:.61):0
  const height=swim?2.04:third?1.58:1.87
  const dx=-forward.x*reach*Math.cos(pitch)-forward.z*offset
  const dz=-forward.z*reach*Math.cos(pitch)+forward.x*offset
  const dy=reach*Math.sin(pitch)
  const count=Math.ceil(Math.hypot(reach,offset)/.32)
  let safe=1
  for(let i=1;i<=count;i++){
   const u=i/count,x=pos.x+land.origin.x+dx*u,z=pos.z+land.origin.z+dz*u,y=pos.y+height+dy*u
   const ground=swim?land.atlas.immersion(x,z,pos.y)??land.atlas.surface(x,z,pos.y):land.atlas.surface(x,z,pos.y)
   if(ground>y-.26||land.blocked(x,z,.21,y)){safe=(i-1)/count;break}
  }
  this.clearance=Math.min(safe,this.clearance+(safe-this.clearance)*(1-Math.exp(-8*dt)))
  eye.set(pos.x+dx*this.clearance,pos.y+height+dy*this.clearance,pos.z+dz*this.clearance)
  if(swim)eye.y=Math.max(eye.y,pos.y+1.87)
  target.copy(eye).addScaledVector(forward,Math.cos(pitch))
  target.y-=Math.sin(pitch)
  return reach*this.clearance>.66
 }
}
