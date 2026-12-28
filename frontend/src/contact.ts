import {clamp, type Point} from './map.ts'

export type Pose=Point&{a:number,y?:number}
type Obstacle={x:number,z:number,dx:number,dz:number,inverse:number,radius:number,y?:number,endY?:number,ceiling:number}
type Car=Pose&{id:string}
export type TrafficBody=Car&{velocity:number,slideX?:number,slideZ?:number}
const bin=(v:number)=>Math.floor(v/12)

const halfLength=(id:string)=>id==='bus'?6.1:id==='truck'?2.45:id==='auto'?1.47:2.1
const halfWidth=(id:string)=>id==='bus'?1.35:id==='auto'?.67:1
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
 if(x*x+z*z>100)return 0
 const sx=Math.sin(p.a),cx=Math.cos(p.a),sy=Math.sin(c.a),cy=Math.cos(c.a)
 const a=p.mode==='coast'?2.55:2.2,b=.97,l=halfLength(c.id),w=halfWidth(c.id)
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
 const mass=p.mode==='coast'?2350:1480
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
 }
 hits(x:number,z:number,r:number,y?:number){
  const bucket=this.bins.get(bin(x)*100000+bin(z))
  if(!bucket)return false
  for(const b of bucket){
   const t=clamp(((x-b.x)*b.dx+(z-b.z)*b.dz)*b.inverse,0,1)
   if(y!==undefined&&y>=b.ceiling)continue
   if(y!==undefined&&b.y!==undefined&&Math.abs(y-(b.y+(b.endY!-b.y)*t))>2.5)continue
   if((x-b.x-t*b.dx)**2+(z-b.z-t*b.dz)**2<(r+b.radius)**2)return true
  }
  return false
 }
}

export function contact(p:Pose,walk:boolean,blocked:(x:number,z:number,r:number,y?:number)=>boolean,cars:Car[]){
 const reach=walk?0:1.28,width=walk?.26:.94,s=Math.sin(p.a),c=Math.cos(p.a)
 for(let i=walk?0:-1;i<=1;i++){
  const x=p.x+s*reach*i,z=p.z-c*reach*i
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
