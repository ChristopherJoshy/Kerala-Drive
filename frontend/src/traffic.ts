import {clamp, project, roadWidth, type Atlas, type Road, type Segment, type Point} from './map.ts'

export type Exit={track:Road,at:number,dir:number,turn:number}
// Score outgoing lanes at the actual junction. Ignore the incoming edge and
// never turn onto a closed or wrong-way segment to get around a queue.
export function chooseExit(roads:Segment[],x:number,z:number,tx:number,tz:number,heavy:boolean,obstacles:Point[]){
 let best=Infinity,exit:Exit|undefined
 for(const s of roads){
  const road=s.road
  if(road[2]&40||road[1]<(heavy?5:3))continue
  for(const dir of [1,-1]){
   if(dir<0&&road[2]&16)continue
   const at=s.index+(dir<0?2:0)
   if(Math.hypot(x-road[5][at],z-road[5][at+1])>.3)continue
   const dx=s.dx*dir,dz=s.dz*dir,dot=dx*tx+dz*tz
   if(dot<-.88)continue
   const turn=Math.acos(clamp(dot,-1,1))
   let cost=turn+(road[2]&1?0:heavy?.85:.22)
   for(const other of obstacles){
    const a=other.x-x,b=other.z-z,along=a*dx+b*dz
    const side=a*dz-b*dx
    if(along>1&&along<26&&side>-.35&&side<road[1]*.5+.5)cost+=2.65
   }
   if(cost<best){best=cost;exit={track:road,at,dir,turn}}
  }
 }
 return exit
}

// Intelligent Driver Model (IDM), with a hard cap preventing a long frame
// from stepping over a stopped vehicle. Distances refer to bumper clearance.
export function follow(speed:number,desired:number,gap:number,leader:number,heavy:boolean,wet:number,dt:number){
 const acceleration=heavy?1.28:2.3
 const braking=(heavy?2.1:3)*(1-wet*.25)
 const headway=(heavy?1.65:1.22)+wet*.46
 const closing=speed-leader
 const required=1.7+Math.max(0,speed*headway+speed*closing/(2*Math.sqrt(acceleration*braking)))
 const interaction=(required/Math.max(.05,gap))**2
 const dv=acceleration*(1-(speed/Math.max(.1,desired))**4-interaction)
 const next=speed+clamp(dv,-7.7,acceleration)*dt
 return Math.max(0,Math.min(next,(gap-1)/Math.max(.001,dt)))
}

// Unit tangent at a mapped vertex, averaged over both incident segments.
// The normal and offset are shared by adjacent segments, even in reverse.
function tangent(path:number[],k:number,inc:number){
 let x=0,z=0
 for(const s of [-1,1]){
  const q=k+s*inc
  if(q<0||q>=path.length)continue
  const a=(path[q]-path[k])*s,b=(path[q+1]-path[k+1])*s
  const length=Math.hypot(a,b)||1
  x+=a/length;z+=b/length
 }
 const len=Math.hypot(x,z)||1
 return {x:x/len,z:z/len}
}

export function lane(road:Road,k:number,dir:number,distance:number){
 const path=road[5],inc=dir*2,q=k+inc
 const a=tangent(path,k,inc),b=tangent(path,q,inc)
 const length=Math.hypot(path[q]-path[k],path[q+1]-path[k+1])||1
 const laneOffset=(width:number)=>road[2]&16&&width<5?0:Math.min(width*.235,3.35)
 const start=laneOffset(roadWidth(road,k)),end=laneOffset(roadWidth(road,q))
 const ax=path[k]+a.z*start,az=path[k+1]-a.x*start
 const bx=path[q]+b.z*end,bz=path[q+1]-b.x*end
 const t=clamp(distance/length,0,1),u=1-t,l=3*t*t-2*t*t*t
 const scale=Math.min(length,Math.hypot(bx-ax,bz-az))
 const h0=t*u*u*scale,h1=-t*t*u*scale
 const x=ax+(bx-ax)*l+a.x*h0+b.x*h1
 const z=az+(bz-az)*l+a.z*h0+b.z*h1
 const m=6*t*u,da=u*(1-3*t)*scale,db=t*(3*t-2)*scale
 const dx=(bx-ax)*m+a.x*da+b.x*db,dz=(bz-az)*m+a.z*da+b.z*db
 const angle=Math.atan2(dx,-dz)
 return {x,z,angle}
}

// Operator-only one-way loops inside a terminal can carry departing buses.
// Only start a service on a through loop with a usable public exit.
export function departure(atlas:Atlas,x:number,z:number){
 let best=16,choice
 for(const s of atlas.at(x,z).roads){
  const track=s.road,path=track[5],end=path.length-2
  if((track[2]&63)!==48||track[1]<3.5||s.length<17||s.index===end-2)continue
  const point=project(s,x,z)
  if(point.d>=best)continue
  const X=path[end],Z=path[end+1],len=Math.hypot(X-path[end-2],Z-path[end-1])
  if(!len||!chooseExit(atlas.at(X,Z).roads,X,Z,(X-path[end-2])/len,(Z-path[end-1])/len,true,[]))continue
  const distance=clamp(point.t,8,s.length-8)
  const pose=lane(track,s.index,1,distance)
  if(atlas.blocked(pose.x,pose.z)||atlas.water(pose.x,pose.z))continue
  choice={track,at:s.index,distance,x:pose.x,z:pose.z,a:pose.angle}
  best=point.d
 }
 return choice
}

// Look through the next bends and decelerate before reaching the tightest one.
export function curveSpeed(road:Road,k:number,dir:number,distance:number,heavy:boolean){
 const path=road[5],inc=dir*2
 let ahead=-distance,limit=Infinity
 while(ahead<50){
  const q=k+inc,r=q+inc
  if(r<0||r>=path.length)break
  const u=path[q]-path[k],v=path[q+1]-path[k+1]
  const x=path[r]-path[q],z=path[r+1]-path[q+1]
  const len=Math.hypot(u,v)
  ahead+=len
  const turn=Math.abs(Math.atan2(u*z-v*x,u*x+v*z))
  if(turn>.065){
   const radius=Math.max(4,Math.min(len,Math.hypot(x,z))/turn)
   limit=Math.min(limit,Math.sqrt((heavy?1.65:2.6)*radius+3.6*Math.max(0,ahead-5)))
  }
  k=q
 }
 return limit
}
