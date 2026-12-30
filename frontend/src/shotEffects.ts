import * as T from 'three/webgpu'
import type {Scenery} from './scenery.ts'
import {finishes} from './materials.ts'

// Trace the crosshair first, then the gun to that point. A shoulder camera
// can see over a parapet while the muzzle is still behind it.
export function obstructed(land:Scenery,from:T.Vector3,dir:T.Vector3,range:number){
 const blocked=(t:number)=>{
  const x=from.x+dir.x*t,y=from.y+dir.y*t,z=from.z+dir.z*t
  return land.blocked(x,z,.015,y)||land.atlas.surface(x,z,y)>y
 }
 for(let t=.16;t<range+.23;t+=.23){
  if(!blocked(Math.min(t,range)))continue
  // Keep the impact on the visible side even at a shallow angle.
  let lo=Math.max(0,t-.23),hi=Math.min(t,range)
  for(let i=0;i<6;i++){
   const mid=(lo+hi)*.5
   if(blocked(mid))hi=mid
   else lo=mid
  }
  return lo
 }
 return range
}

// Distance along the camera ray at the centre plane of an upright target.
export function sightDistance(from:T.Vector3,dir:T.Vector3,x:number,y:number,z:number,height:number,radius:number){
 const flat=dir.x**2+dir.z**2
 if(flat<.0001)return Infinity
 const dx=x-from.x,dz=z-from.z,t=(dx*dir.x+dz*dir.z)/flat
 if(t<=0||Math.hypot(dx-dir.x*t,dz-dir.z*t)>radius)return Infinity
 const h=from.y+t*dir.y-y
 return h>=0&&h<=height?t:Infinity
}

export class ShotEffects{
 private tracks=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({color:0xffdf89,transparent:true,depthWrite:false}))
 private marks=new T.InstancedMesh(new T.IcosahedronGeometry(.052,0),
  new T.MeshStandardMaterial({color:0x261f22,roughnessMap:finishes.rubber.roughnessMap,roughness:.9}),24)
 private rays=Array.from({length:12},()=>({from:new T.Vector3(),end:new T.Vector3(),life:0}))
 private holes=Array.from({length:24},()=>({point:new T.Vector3(),rotation:new T.Quaternion(),life:0}))
 private nextRay=0
 private nextHole=0
 private matrix=new T.Matrix4()
 private depth=new T.Vector3(1,1,.38)
 constructor(scene:T.Scene){
  this.tracks.geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(this.rays.length*6),3))
  this.tracks.frustumCulled=this.marks.frustumCulled=false
  this.tracks.visible=this.marks.visible=false
  scene.add(this.tracks,this.marks)
 }
 trace(from:T.Vector3,to:T.Vector3,wall=false){
  const ray=this.rays[this.nextRay++%this.rays.length]
  ray.from.copy(from);ray.end.copy(to);ray.life=.11
  if(wall){
   const hole=this.holes[this.nextHole++%this.holes.length]
   hole.point.copy(to);hole.life=18
   hole.rotation.setFromUnitVectors(new T.Vector3(0,0,1),new T.Vector3().subVectors(from,to).normalize())
  }
 }
 update(dt:number,origin:{x:number,z:number}){
  if(!this.nextRay)return
  let n=0
  const attr=this.tracks.geometry.getAttribute('position')
  for(const ray of this.rays){
   if(ray.life<=0)continue
   const {from,end}=ray
   const t=1-ray.life/.11
   attr.setXYZ(n++,from.x+(end.x-from.x)*t-origin.x,from.y+(end.y-from.y)*t,from.z+(end.z-from.z)*t-origin.z)
   attr.setXYZ(n++,end.x-origin.x,end.y,end.z-origin.z)
   ray.life-=dt
  }
  this.tracks.visible=n>0
  if(n){this.tracks.geometry.setDrawRange(0,n);attr.needsUpdate=true}
  n=0
  for(const hole of this.holes){
   if(hole.life<=0)continue
   hole.life-=dt
   const p=hole.point
   this.matrix.makeRotationFromQuaternion(hole.rotation).scale(this.depth)
   this.marks.setMatrixAt(n++,this.matrix.setPosition(p.x-origin.x,p.y,p.z-origin.z))
  }
  this.marks.visible=n>0
  if(n){this.marks.count=n;this.marks.instanceMatrix.needsUpdate=true}
 }
}
