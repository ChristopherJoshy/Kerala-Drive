import * as T from 'three/webgpu'

type Wall={x:number,z:number,ux:number,uz:number,width:number,lo:number,hi:number}
type Wedge={score:number,ux:number,uz:number,nx:number,nz:number,d:number,
 left:number,right:number,bottom:number,top:number,L:number,R:number,B:number,T:number}

// Use only solid rectangular faces from the actual street mesh. A mapped
// footprint can contain a courtyard, arcade or an opening under a building.
export function* wallFaces(geometry:T.BufferGeometry,output:Wall[]){
 const idx=geometry.index?.array,p=geometry.getAttribute('position')
 if(!idx||!p)return
 for(let k=0;k+5<idx.length;k+=3){
  if(k&&k%49152===0)yield
  const a=idx[k],b=idx[k+1],c=idx[k+2],d=idx[k+5]
  if(idx[k+3]!==a||idx[k+4]!==c||p.getY(a)!==p.getY(b)||p.getY(c)!==p.getY(d))continue
  if(p.getX(a)!==p.getX(d)||p.getZ(a)!==p.getZ(d)||p.getX(b)!==p.getX(c)||p.getZ(b)!==p.getZ(c))continue
  const lo=Math.min(p.getY(a),p.getY(c)),hi=Math.max(p.getY(a),p.getY(c))
  if(hi-lo<3.4)continue
  const x=p.getX(a),z=p.getZ(a),dx=p.getX(b)-x,dz=p.getZ(b)-z,width=Math.hypot(dx,dz)
  if(width<5)continue
  output.push({x:(x+p.getX(b))*.5,z:(z+p.getZ(b))*.5,ux:dx/width,uz:dz/width,width,lo,hi})
  k+=3
 }
}

// Five half spaces bound the shadow of a wall as seen from the eye. Cull
// only spheres entirely inside all five, never just an object's centre.
export class WallCuller{
 private eye=new T.Vector3()
 private wedges:Wedge[]=[]
 begin(eye:T.Vector3){
  this.eye.copy(eye)
  this.wedges.length=0
 }
 add(walls:Wall[],offset:T.Vector3){
  for(const wall of walls){
   const {ux,uz,width}=wall
   const x=wall.x+offset.x-this.eye.x,z=wall.z+offset.z-this.eye.z
   if(x*x+z*z>(60+width*.5)**2)continue
   const depth=uz*x-ux*z,d=Math.abs(depth)
   if(d<2||d>60)continue
   const s=Math.sign(depth),u=x*ux+z*uz
   const score=width*(wall.hi-wall.lo)/(x*x+z*z)
   if(score<.05||this.wedges.length===6&&score<=this.wedges[5].score)continue
   // The inset covers eye movement between view updates.
   const left=(u-width*.5+.55)/d,right=(u+width*.5-.55)/d
   const bottom=(wall.lo+offset.y-this.eye.y+.55)/d,top=(wall.hi+offset.y-this.eye.y-.55)/d
   this.wedges.push({score,ux,uz,nx:uz*s,nz:-ux*s,d,left,right,bottom,top,
    L:Math.hypot(1,left),R:Math.hypot(1,right),B:Math.hypot(1,bottom),T:Math.hypot(1,top)})
   this.wedges.sort((a,b)=>b.score-a.score)
   if(this.wedges.length>6)this.wedges.pop()
  }
 }
 get active(){return this.wedges.length>0}
 hidden(sphere:T.Sphere){
  const {center,radius}=sphere
  const x=center.x-this.eye.x,y=center.y-this.eye.y,z=center.z-this.eye.z
  for(const w of this.wedges){
   const depth=x*w.nx+z*w.nz
   // Inflate by the eye's update tolerance projected past the wall.
   if(depth-radius<=w.d)continue
   const r=radius+.4*(depth/w.d-1)
   const u=x*w.ux+z*w.uz
   if(u-depth*w.left>r*w.L&&depth*w.right-u>r*w.R&&
      y-depth*w.bottom>r*w.B&&depth*w.top-y>r*w.T)return true
  }
  return false
 }
}
