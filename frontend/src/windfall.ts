import * as T from 'three/webgpu'
import {Barriers,breakKmh,contactShape,impactSpeed,type MovingCar,type Obstacle} from './contact.ts'
import {clamp} from './map.ts'

type Fall={at:number,axis:T.Vector3,angle:number,duration:number}
type Trunk={mesh:T.InstancedMesh,index:number,x:number,z:number,y:number,kind:'palm'|'tree'|'lamp',post?:Obstacle}
type Moving=Trunk&{fall:Fall,upright:T.Matrix4}
const turn=new T.Matrix4()

// Rotate the original non-uniformly scaled instance about the surface,
// not the model origin (which is buried to hide joins on sloping ground).
function pose(tree:Moving,now:number){
 const {mesh,index,fall,upright,y}=tree
 const t=(now-fall.at)/fall.duration
 const u=clamp(t,0,1)
 const bounce=t>1&&t<1.24?.057*Math.sin((t-1)*Math.PI/.24):0
 turn.makeRotationAxis(fall.axis,fall.angle*(.32*u+.68*u*u)-bounce)
 const {matrices,indices}=mesh.userData.source
 const m:T.Matrix4=matrices[index]
 m.multiplyMatrices(turn,upright)
 const p=upright.elements,h=p[13]-y
 m.setPosition(p[12]+turn.elements[4]*h,y+turn.elements[5]*h,p[14]+turn.elements[6]*h)
 // Compaction can move this tree to another slot or hide it altogether.
 const slot=indices.indexOf(index)
 if(slot>=0)indices[slot]=0xffffffff
 return t<1.24
}

// Local environmental damage persists through floating-origin shifts,
// quality changes and streaming. Keep the history bounded on long drives.
export class Windfall{
 private history=new Map<string,Fall>()
 private moving=new Set<Moving>()
 private key(t:Trunk){return t.x+','+t.z}
 private topple(t:Trunk,fall:Fall,now:number){
  const {mesh,index}=t
  if(t.post)t.post.broken=true
  const upright=mesh.userData.source.matrices[index].clone()
  const tree={...t,fall,upright}
  if(pose(tree,now))this.moving.add(tree)
  // The original crown can now extend sideways. Keep the batch and its
  // individual tree discoverable through the entire rotation.
  if(!mesh.userData.expanded){
   if(!mesh.boundingSphere)mesh.computeBoundingSphere()
   mesh.boundingSphere!.radius+=36
   mesh.userData.expanded=true
  }
 }
 attach(g:T.Group,ox:number,oz:number,now:number){
  const trunks:Trunk[]=g.userData.trunks=[]
  const barriers:Barriers=g.userData.barriers=new Barriers()
  for(const mesh of g.children){
   if(!(mesh instanceof T.InstancedMesh))continue
   const kind=mesh.geometry.userData.kind
   if(kind!=='tree'&&kind!=='palm'&&kind!=='lamp')continue
   const radius=kind==='tree'?.31:kind==='lamp'?.165:.19
   const {matrices,roots}=mesh.userData.source
   for(let index=0;index<matrices.length;index++){
    const p=matrices[index].elements
    const x=ox+p[12],z=oz+p[14],y=kind==='lamp'?p[13]:roots[index]
    const t:Trunk={mesh,index,x,z,y,kind}
    trunks.push(t)
    const fall=this.history.size?this.history.get(this.key(t)):undefined
    if(fall)this.topple(t,fall,now)
    else if(!g.userData.detail)t.post=barriers.add(x,z,x,z,radius,y)
   }
  }
 }
 update(now:number){
  if(!this.moving.size)return false
  for(const t of this.moving)if(!pose(t,now))this.moving.delete(t)
  return true
 }
 strike(car:MovingCar,groups:Map<string,T.Group>,now:number,ground:(x:number,z:number)=>number){
  const speed=Math.hypot(car.speed,car.side)
  if(speed*3.6<breakKmh.palm)return 0
  const s=Math.sin(car.a),c=Math.cos(car.a)
  const vx=(s*car.speed+c*car.side)/speed,vz=(s*car.side-c*car.speed)/speed
  const {width,steps,reach,interval}=contactShape(car.mode)
  if(!steps)return 0
  const range=reach+width+.31
  let hit=false
  for(const g of groups.values()){
   const {x,z,detail,barriers,trunks}=g.userData
   if(detail||Math.abs(car.x-x-64)>64+range||Math.abs(car.z-z-64)>64+range)continue
   let overlaps=false
   for(let i=-steps;i<=steps;i++){
    if(barriers.hits(car.x+s*i*interval,car.z-c*i*interval,width,car.y)){overlaps=true;break}
   }
   if(!overlaps)continue
   for(const t of trunks as Trunk[]){
    const dx=t.x-car.x,dz=t.z-car.z
    if(!t.post||t.post.broken||Math.abs(t.y-car.y)>2.5||dx*dx+dz*dz>range*range)continue
    if(impactSpeed(car,t.x,t.z,t.post.radius)*3.6<breakKmh[t.kind])continue
    const length=t.kind==='lamp'?7.14:10*t.mesh.userData.source.matrices[t.index].elements[5]
    const rise=ground(t.x+vx*length,t.z+vz*length)-t.y
    const fall={at:now,axis:new T.Vector3(vz,0,-vx),duration:clamp(1.47-speed*.017,.66,1.37),
     angle:clamp(Math.atan2(length,rise+1.25),.76,2.12)}
    const key=this.key(t)
    this.history.set(key,fall)
    if(this.history.size>512)this.history.delete(this.history.keys().next().value!)
    for(const other of groups.values()){
     if(other.userData.x!==x||other.userData.z!==z)continue
     for(const item of other.userData.trunks as Trunk[])if(this.key(item)===key)this.topple(item,fall,now)
    }
    hit=true
   }
  }
  if(hit){car.speed*=.77;car.side*=.77}
  return hit?speed:0
 }
}
