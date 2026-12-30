import {Mesh,type Group,type BufferGeometry} from 'three/webgpu'

// Four crush zones surround a rigid passenger cell. Solve a short impulse
// against the frame and the adjacent beam only on impact. Each node retains
// the part of its peak displacement beyond yield. Units stored in mm.
export function crush(previous:readonly number[],speed:number,lateral:number,rear:boolean,low:boolean){
 const v=Math.max(0,Math.min(50,speed)-4)
 if(!v)return [...previous]
 const offset=rear?2:0,side=Math.min(1,Math.max(-1,lateral))
 const velocity=[v*(1-side)*.5,v*(1+side)*.5],x=[0,0],peak=[0,0]
 const steps=low?5:20,dt=.14/steps
 for(let i=0;i<steps;i++){
  const cross=(x[0]-x[1])*105
  for(let k=0;k<2;k++){
   const force=-390*x[k]-13*velocity[k]+(k===0?-cross:cross)
   velocity[k]+=dt*force
   x[k]+=dt*velocity[k]
   peak[k]=Math.max(peak[k],x[k])
  }
 }
 const out=[...previous]
 // Keep a small, visible permanent set for every real impact. The old
 // 35 mm model-space yield threshold discarded the low end of the game's
 // impact range entirely (the caller starts damage just above 4 m/s).
 for(let k=0;k<2;k++)out[offset+k]=Math.min(255,out[offset+k]+Math.round(Math.max(0,peak[k]-.012)*330))
 return out
}
const clean=[0,0,0,0]
export class BodyDamage{
 zones=clean
 private meshes:{mesh:Mesh,original:BufferGeometry}[]=[]
 private car?:Group
 private low=false
 attach(car:Group,low:boolean){
  this.restore()
  this.car=car;this.low=low
 }
 private restore(){
  for(const {mesh,original} of this.meshes){
   mesh.geometry.dispose();mesh.geometry=original
  }
  this.meshes=[];this.zones=clean
 }
 get severity(){return Math.min(1,(Math.max(...this.zones)*.6+this.zones.reduce((a,b)=>a+b)*.4)/255)}
 apply(values:readonly number[]=clean){
  const car=this.car
  if(!car||values.every((n,i)=>this.zones[i]===n))return
  if(!values.some(Boolean)){this.restore();return}
  this.zones=[...values]
  if(!this.meshes.length)car.traverse(mesh=>{
   if(!(mesh instanceof Mesh)||!['paint','trim','glass','white','lights_red','rubber'].includes(mesh.name))return
   const original=mesh.geometry
   this.meshes.push({mesh,original})
   mesh.geometry=original.clone()
  })
  const half=car.userData.length/car.userData.modelScale*.5,width=car.userData.width/car.userData.modelScale
  for(const {mesh,original} of this.meshes){
   const from=original.attributes.position,to=mesh.geometry.attributes.position
   for(let i=0;i<from.count;i++){
    const z=from.getZ(i),v=Math.min(1,Math.max(0,(Math.abs(z)/half-.53)/.47))
    if(!v)continue
    const x=from.getX(i),y=from.getY(i),t=Math.min(1,Math.max(0,x/width+.5))
    const k=z>0?2:0,mm=values[k]*(1-t)+values[k+1]*t
    const depth=mm*.001*v*v*(3-2*v)
    const crease=.26+.24*Math.sin(y*13+v*9)
    // Burnish torn paint along the crushed folds. Recompute from the
    // original vertex colours so repeated reports never compound a scar.
    if(mesh.name==='paint'&&from.count===original.attributes.color?.count){
     const base=original.attributes.color,c=mesh.geometry.attributes.color
     const wear=Math.min(.94,depth*15)*Math.max(0,Math.sin(80*y+7*x+3*z))
     const alloy=(Math.sin(26*x+60*y)>0?.56:.038)*wear
     c.setXYZ(i,base.getX(i)*(1-wear)+alloy,base.getY(i)*(1-wear)+alloy,base.getZ(i)*(1-wear)+alloy)
    }
    to.setXYZ(i,x*(1-depth*.19),y+depth*crease,z-Math.sign(z)*depth)
   }
   to.needsUpdate=true
   if(mesh.name==='paint'&&mesh.geometry.attributes.color)mesh.geometry.attributes.color.needsUpdate=true
   if(!this.low)mesh.geometry.computeVertexNormals()
  }
 }
}
