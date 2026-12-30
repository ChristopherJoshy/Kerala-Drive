import {pedestrianContact} from './pedestrianContact.ts'
import {vehicleScale,regional} from './vehicleCatalog.ts'
import {clamp, type Point} from './map.ts'

export type Pose=Point&{a:number,y?:number}
export type Obstacle={x:number,z:number,dx:number,dz:number,inverse:number,radius:number,y?:number,endY?:number,ceiling:number,broken?:boolean}
type Car=Pose&{id:string}
export type TrafficBody=Car&{velocity:number,slideX?:number,slideZ?:number}
const bin=(v:number)=>Math.floor(v/12)

const dimensions=new Map<string,(typeof regional)[number]>(regional.map(v=>[v.id,v]))
const halfLength=(id:string)=>vehicleScale*(id==='bus'?5.9:id==='truck'?2.45:id==='auto'?1.47:id==='coast'||id==='coconut'?2.55:(dimensions.get(id)?.length??4.2)*.5)
const halfWidth=(id:string)=>vehicleScale*(id==='bus'?1.29:id==='auto'?.67:(dimensions.get(id)?.width??2)*.5)
// A passing bus can catch a player stepping out at the last moment.
// Sweep the displacement in small steps so a hit cannot cross a guard rail.
export function walkingImpact(p:Pose&{y:number},c:TrafficBody,dt:number,blocked:(x:number,z:number,r:number,y:number)=>boolean){
 if(c.y===undefined||Math.abs(p.x-c.x)>9||Math.abs(p.z-c.z)>9)return 0
 const hit=pedestrianContact({x:c.x,y:c.y,z:c.z,a:c.a,speed:c.velocity,length:2*halfLength(c.id),width:2*halfWidth(c.id)},p,dt)
 if(!hit)return 0
 const width=walkShape.width
 const separation=halfWidth(c.id)+width+.04-Math.abs((p.x-c.x)*Math.cos(c.a)+(p.z-c.z)*Math.sin(c.a))
 const scale=Math.max(1,separation/Math.abs(hit.x*Math.cos(c.a)+hit.z*Math.sin(c.a)))
 const steps=Math.ceil(Math.hypot(hit.x,hit.z)*scale/.18)
 for(let i=0;i<steps;i++){
  const x=p.x+hit.x*scale/steps,z=p.z+hit.z*scale/steps
  if(blocked(x,z,width,p.y))break
  p.x=x;p.z=z
 }
 return hit.speed
}

export function vehicleDistance(x:number,z:number,other:Car){
 const dx=x-other.x,dz=z-other.z
 const s=Math.sin(other.a),c=Math.cos(other.a)
 const half=halfLength(other.id),width=halfWidth(other.id)
 return Math.hypot(Math.max(0,Math.abs(dx*s-dz*c)-half),Math.max(0,Math.abs(dx*c+dz*s)-width))
}

// Resolve two oriented footprints along their shallowest separating axis.
// Tangential velocity survives a scrape. Only an approaching pair exchanges
// an impulse, weighted by inverse mass, even during persistent contact.
export function strike(p:Pose&{mode:string,speed:number,side:number},c:TrafficBody){
 if(p.y!==undefined&&c.y!==undefined&&Math.abs(c.y-p.y)>2.8)return 0
 const x=c.x-p.x,z=c.z-p.z
 if(x*x+z*z>(p.mode==='bus'?256:121))return 0
 const sx=Math.sin(p.a),cx=Math.cos(p.a),sy=Math.sin(c.a),cy=Math.cos(c.a)
 const a=halfLength(p.mode),b=halfWidth(p.mode),l=halfLength(c.id),w=halfWidth(c.id)
 let depth=Infinity,nx=0,nz=0
 for(const [u,v] of [[sx,-cx],[cx,sx],[sy,-cy],[cy,sy]]){
  const d=x*u+z*v
  const overlap=a*Math.abs(u*sx-v*cx)+b*Math.abs(u*cx+v*sx)
    +l*Math.abs(u*sy-v*cy)+w*Math.abs(u*cy+v*sy)-Math.abs(d)
  if(overlap<=0)return 0
  if(overlap<depth){
   depth=overlap
   const sign=d>=0?1:-1
   nx=u*sign;nz=v*sign
  }
 }
 const mass=p.mode==='bus'?11200:p.mode==='coast'||p.mode==='coconut'?2350:1480
 const other=c.id==='bus'?11200:c.id==='truck'?4300:c.id==='auto'?600:c.id==='van'?2100:1500
 const share=other/(mass+other)
 const correction=depth+.001
 p.x-=nx*correction*share;p.z-=nz*correction*share
 c.x+=nx*correction*(1-share);c.z+=nz*correction*(1-share)
 const forward=nx*sx-nz*cx,right=nx*cx+nz*sx,along=nx*sy-nz*cy
 const closing=p.speed*forward+p.side*right-c.velocity*along-(c.slideX??0)*nx-(c.slideZ??0)*nz
 if(closing<=0)return 0
 const impulse=closing*1.12
 p.speed-=impulse*share*forward
 p.side-=impulse*share*right
 const transferred=impulse*(1-share)
 const drive=Math.max(-c.velocity,along*transferred)
 c.velocity+=drive
 c.slideX=(c.slideX??0)+nx*transferred-drive*sy
 c.slideZ=(c.slideZ??0)+nz*transferred+drive*cy
 return closing
}

export function driftAfterImpact(c:TrafficBody,dt:number){
 const fade=Math.exp(-3.6*dt)
 c.x+=(c.slideX??0)*(1-fade)/3.6
 c.z+=(c.slideZ??0)*(1-fade)/3.6
 c.slideX=(c.slideX??0)*fade;c.slideZ=(c.slideZ??0)*fade
}

// The collision segments come directly from generated guard rails and posts.
// Keep a separate lifetime for each streamed mesh to avoid phantom obstacles.
export class Barriers {
 static readonly stride=8
 private bins=new Map<number,Obstacle[]>()
 constructor(data?:number[]){
  if(!data)return
  for(let i=0;i<data.length;i+=Barriers.stride)
   this.add(data[i],data[i+1],data[i+2],data[i+3],data[i+4],data[i+5],data[i+6],data[i+7])
 }
 add(x:number,z:number,X=x,Z=z,radius=.13,y?:number,endY=y,ceiling=Infinity){
  const dx=X-x,dz=Z-z
  const e={x,z,dx,dz,inverse:1/(dx*dx+dz*dz||1),radius,y,endY,ceiling}
  for(let i=bin(Math.min(x,X)-2);i<=bin(Math.max(x,X)+2);i++)
   for(let j=bin(Math.min(z,Z)-2);j<=bin(Math.max(z,Z)+2);j++){
    const key=i*100000+j
    let bucket=this.bins.get(key)
    if(!bucket){bucket=[];this.bins.set(key,bucket)}
    bucket.push(e)
   }
  return e
 }
 hits(x:number,z:number,r:number,y?:number,crossing=false){
  const bucket=this.bins.get(bin(x)*100000+bin(z))
  if(!bucket)return false
  for(const b of bucket){
   // 4096 is the reserved ceiling of the encoded rail segments.
   if(b.broken||crossing&&b.ceiling===4096)continue
   const t=clamp(((x-b.x)*b.dx+(z-b.z)*b.dz)*b.inverse,0,1)
   if(y!==undefined&&y>=b.ceiling)continue
   if(y!==undefined&&b.y!==undefined&&Math.abs(y-(b.y+(b.endY!-b.y)*t))>2.5)continue
   if((x-b.x-t*b.dx)**2+(z-b.z-t*b.dz)**2<(r+b.radius)**2)return true
  }
  return false
 }
}

// Contact and breakable scenery use the same overlapping discs, including
// the leading corners of long vehicles and the pedestrian's single disc.
function footprint(mode:string){
 const width=mode==='walk'?.31:halfWidth(mode)*.94
 const steps=mode==='walk'?0:mode==='bus'?4:1
 const reach=steps?halfLength(mode)-width:0
 return {width,steps,reach,interval:steps?reach/steps:0}
}
const carShape=footprint('car'),busShape=footprint('bus'),walkShape=footprint('walk')
const regionalShapes=new Map<string,typeof carShape>(regional.map(v=>[v.id,footprint(v.id)]))
const camperShape=footprint('coconut'),truckShape=footprint('truck'),autoShape=footprint('auto')
export const breakKmh={sign:15,palm:25,barricade:30,lamp:40,tree:45}
export type MovingCar=Pose&{y:number,speed:number,side:number,mode?:string}
// Project the approaching velocity onto the contact normal. A glancing
// scrape cannot knock over a post just because the speedometer reads high.
export function impactSpeed(car:MovingCar,x:number,z:number,radius:number,dx=0,dz=0){
 const {width,steps,interval}=contactShape(car.mode)
 if(!steps)return 0
 const sn=Math.sin(car.a),cs=Math.cos(car.a)
 const inverse=1/(dx*dx+dz*dz||1)
 let nearest=(width+radius)**2,closing=0
 for(let i=-steps;i<=steps;i++){
  const X=x-car.x-sn*i*interval,Z=z-car.z+cs*i*interval
  const t=clamp(-(X*dx+Z*dz)*inverse,0,1)
  const u=X+t*dx,v=Z+t*dz,d2=u*u+v*v
  if(d2>=nearest)continue
  nearest=d2
  const r=Math.sqrt(d2)||1
  closing=car.speed*((sn*u-cs*v)/r)+car.side*((cs*u+sn*v)/r)
 }
 return Math.max(0,closing)
}
export function contactShape(mode?:string){
 switch(mode){
  case 'walk':return walkShape
  case 'bus':return busShape
  case 'coconut':case 'coast':return camperShape
  case 'truck':return truckShape
  case 'auto':return autoShape
  default:return mode&&regionalShapes.get(mode)||carShape
 }
}

export function contact(p:Pose&{mode?:string},walk:boolean,blocked:(x:number,z:number,r:number,y?:number)=>boolean,cars:Car[]){
 const {width,steps,interval}=contactShape(walk?'walk':p.mode)
 const s=Math.sin(p.a),c=Math.cos(p.a)
 for(let i=-steps;i<=steps;i++){
  const t=interval*i,x=p.x+s*t,z=p.z-c*t
  if(blocked(x,z,width,p.y))return true
  for(const other of cars){
   if(p.y!==undefined&&other.y!==undefined&&Math.abs(p.y-other.y)>2.5)continue
   if(Math.abs(x-other.x)>8||Math.abs(z-other.z)>8)continue
   if(vehicleDistance(x,z,other)<width)return true
  }
  if(walk)break
 }
 return false
}
