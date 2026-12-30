import {clamp, laneOffset, project, roadWidth, type Atlas, type Road, type Segment, type Point} from './map.ts'

export type Exit={track:Road,at:number,dir:number,turn:number}
// Score outgoing lanes at the actual junction. Ignore the incoming edge and
// never turn onto a closed or wrong-way segment to get around a queue.
export function chooseExit(roads:Segment[],x:number,z:number,tx:number,tz:number,heavy:boolean,obstacles:Point[]){
 let best=Infinity,exit:Exit|undefined
 for(const s of roads){
  const road=s.road
  if(road[2]&40||roadWidth(road,s.index,.5)<(heavy?4.6:2.8))continue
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
    if(along>1&&along<26&&side>-.35&&side<roadWidth(road,s.index,.5)*.5+.5)cost+=2.65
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
 const start=laneOffset(roadWidth(road,k),road[2]),end=laneOffset(roadWidth(road,q),road[2])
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

export type TrafficTrip={goal:Point,steps:Exit[]}
type RouteNode=Point&{previous?:RouteNode,edge?:Exit,headingX:number,headingZ:number,distance:number,cost:number,priority:number}
type TrafficGraph=Pick<Atlas,'at'>

function vertexKey(x:number,z:number){
 return Math.round(x*10)+','+Math.round(z*10)
}

// Follow actual shared map vertices. A projected crossing between two
// roads is not a junction, and endpoints on a one-way edge cannot reverse.
export function planTrafficTrip(graph:TrafficGraph,road:Road,index:number,dir:number,heavy:boolean,seed:number,goal?:Point,blocked?:Exit):TrafficTrip|undefined{
 const vertices=road[5],end=index+dir*2
 if(end<0||end>=vertices.length)return
 const dx=vertices[end]-vertices[index],dz=vertices[end+1]-vertices[index+1],length=Math.hypot(dx,dz)
 if(!length)return
 const origin={x:vertices[end],z:vertices[end+1]}
 const start=vertexKey(origin.x,origin.z)
 const first:RouteNode={...origin,headingX:dx/length,headingZ:dz/length,distance:0,cost:0,priority:0}
 const open=[first],costs=new Map([[start,0]])
 const budget=(heavy?575:355)+Math.abs(Math.sin(seed*.013))*(heavy?185:220)
 let destination:RouteNode|undefined,score=Infinity
 for(let visited=0;open.length&&visited<200;visited++){
  open.sort((a,b)=>b.priority-a.priority)
  const node=open.pop()!
  if(node.cost!==costs.get(vertexKey(node.x,node.z)))continue
  if(goal&&Math.hypot(goal.x-node.x,goal.z-node.z)<.55){
   destination=node
   break
  }
  if(!goal&&node.distance>=30){
   const stop=heavy&&graph.at(node.x,node.z).stops.some(([x,z,kind])=>kind==='bus_stop'&&Math.hypot(node.x-x,node.z-z)<13)
   const candidate=Math.abs(budget-node.distance)-(stop?65:0)
   if(candidate<score){score=candidate;destination=node}
  }
  if(node.distance>(goal?1150:budget+180))continue
  for(const segment of graph.at(node.x,node.z).roads){
   const link=segment.road,v=link[5]
   if(link[2]&40||roadWidth(link,segment.index,.5)<(heavy?4.6:2.8))continue
   for(const sign of [1,-1]){
    if(sign<0&&(link[2]&16))continue
    const a=segment.index+(sign<0?2:0),b=a+sign*2
    if(Math.hypot(v[a]-node.x,v[a+1]-node.z)>.25)continue
    const x=v[b],z=v[b+1],key=vertexKey(x,z)
    if(!node.previous&&key===vertexKey(vertices[index],vertices[index+1])||
      node.previous&&key===vertexKey(node.previous.x,node.previous.z))continue
    const edgeLength=Math.hypot(x-node.x,z-node.z)
    if(edgeLength<.2)continue
    const hx=(x-node.x)/edgeLength,hz=(z-node.z)/edgeLength
    const turn=Math.acos(clamp(hx*node.headingX+hz*node.headingZ,-1,1))
    const detour=!node.previous&&blocked?.track===link&&blocked.at===a&&blocked.dir===sign
    const cost=node.cost+edgeLength*(link[2]&1?1:heavy?1.25:1.08)+turn*5+(detour?115:0)
    if(cost>=(costs.get(key)??Infinity))continue
    costs.set(key,cost)
    const next:RouteNode={x,z,previous:node,edge:{track:link,at:a,dir:sign,turn},headingX:hx,headingZ:hz,
     distance:node.distance+edgeLength,cost,priority:cost+(goal?Math.hypot(goal.x-x,goal.z-z):0)}
    open.push(next)
   }
  }
 }
 if(!destination)return
 const steps:Exit[]=[]
 for(let node:RouteNode|undefined=destination;node?.edge;node=node.previous)steps.push(node.edge)
 return {goal:{x:destination.x,z:destination.z},steps:steps.reverse()}
}

export function trafficCruise(heavy:boolean,bus:boolean,primary:boolean){
 return bus?(primary?24:15):heavy?(primary?19:13):primary?23:14
}

// A late cut-in can defeat a driver's reaction time. Signals, passenger
// stops and ordinary following retain the hard clearance constraint.
export function evasiveBrake(speed:number,desired:number,grip:number,dt:number){
 return Math.max(0,speed-(speed>desired*.9?7.6:6.2)*(1-grip*.32)*dt)
}

type TrafficMotion=Point&{a:number,y?:number,velocity:number,slideX?:number,slideZ?:number}
type TrafficSize={nose:number,width:number,length:number}

// Moving vehicles may have to resolve contact even with emergency braking.
// Use oriented footprints and keep the impulse parallel to the contact normal.
export function trafficImpact(a:TrafficMotion,b:TrafficMotion,as:TrafficSize,bs:TrafficSize){
 const dx=b.x-a.x,dz=b.z-a.z
 if(dx*dx+dz*dz>(as.nose+bs.nose+2)**2||Math.abs((a.y??0)-(b.y??0))>2.5)return false
 const ax=Math.sin(a.a),az=-Math.cos(a.a),bx=Math.sin(b.a),bz=-Math.cos(b.a)
 let depth=Infinity,nx=0,nz=0
 for(const [x,z] of [[ax,az],[-az,ax],[bx,bz],[-bz,bx]]){
  const delta=dx*x+dz*z
  const extent=as.nose*Math.abs(x*ax+z*az)+as.width*.5*Math.abs(-x*az+z*ax)
   +bs.nose*Math.abs(x*bx+z*bz)+bs.width*.5*Math.abs(-x*bz+z*bx)
  const overlap=extent-Math.abs(delta)
  if(overlap<=0)return false
  if(overlap<depth){
   depth=overlap
   nx=x*(delta>=0?1:-1);nz=z*(delta>=0?1:-1)
  }
 }
 const weight=bs.width*bs.length/(as.width*as.length+bs.width*bs.length)
 const aForward=ax*nx+az*nz,bForward=bx*nx+bz*nz
 const approaching=a.velocity*aForward-b.velocity*bForward
 a.x-=nx*depth*weight;a.z-=nz*depth*weight
 b.x+=nx*depth*(1-weight);b.z+=nz*depth*(1-weight)
 if(approaching>0){
  const push=Math.min(9,approaching*.9)
  a.velocity=Math.max(0,a.velocity-push*weight*aForward)
  b.velocity=Math.max(0,b.velocity+push*(1-weight)*bForward)
  a.slideX=(a.slideX??0)-push*weight*(nx-ax*aForward)
  a.slideZ=(a.slideZ??0)-push*weight*(nz-az*aForward)
  b.slideX=(b.slideX??0)+push*(1-weight)*(nx-bx*bForward)
  b.slideZ=(b.slideZ??0)+push*(1-weight)*(nz-bz*bForward)
 }
 return true
}
