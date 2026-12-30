import type {RoutePoint} from './roadGraph.ts'
import type {Point} from './map.ts'

export type PinTarget=Point&{name:string}
export const metres=(distance:number)=>distance<1000?Math.round(distance)+' m':(distance/1000).toFixed(1)+' km'
const separation=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z)

export class DriveRoute{
 readonly path:RoutePoint[]
 readonly station:Float64Array
 readonly length:number
 private turns:{at:number,angle:number}[]=[]
 constructor(path:RoutePoint[]){
  this.path=path
  const s=this.station=new Float64Array(path.length)
  for(let i=1;i<path.length;i++){
   const [x,z]=path[i-1]
   s[i]=s[i-1]+Math.hypot(path[i][0]-x,path[i][1]-z)
  }
  this.length=s.at(-1)??0
  // Compare incoming and outgoing chords over metres, not node count.
  // Several short survey segments on one corner should give one cue.
  for(let i=1;i+1<path.length;i++){
   const a=this.point(s[i]-16),b=this.point(s[i]+16),[x,z]=path[i]
   const dx=x-a.x,dz=z-a.z,X=b.x-x,Z=b.z-z
   const angle=Math.atan2(dx*Z-dz*X,dx*X+dz*Z)
   if(Math.abs(angle)<.52||Math.min(s[i],this.length-s[i])<4)continue
   const last=this.turns.at(-1)
   if(last&&s[i]-last.at<25&&last.angle*angle>0){
    if(Math.abs(last.angle)>=Math.abs(angle))continue
    this.turns.pop()
   }
   this.turns.push({at:s[i],angle})
  }
 }
 point(at:number){
  let lo=0,hi=this.path.length-1
  while(hi-lo>1){
   const mid=(lo+hi)>>1
   if(this.station[mid]<=at)lo=mid
   else hi=mid
  }
  const [x,z]=this.path[lo],[X,Z]=this.path[hi]
  const t=Math.min(1,Math.max(0,(at-this.station[lo])/(this.station[hi]-this.station[lo]||1)))
  return {x:x+(X-x)*t,z:z+(Z-z)*t}
 }
 locate(p:Point&{a:number},previous=0){
  let best=Infinity,gap=Infinity,index=0,at=0
  const s=this.station
  // Prefer continuity on loops and flyovers. A long jump can reacquire
  // the route without searching every point on every minimap tick.
  const scan=(start:number,end:number)=>{
   for(let i=start;i<end;i++){
    const [x,z]=this.path[i],[X,Z]=this.path[i+1]
    const length=s[i+1]-s[i],dx=X-x,dz=Z-z
    if(!length)continue
    const t=Math.min(1,Math.max(0,((p.x-x)*dx+(p.z-z)*dz)/(length*length)))
    const d2=(p.x-x-t*dx)**2+(p.z-z-t*dz)**2
    if(d2>=best)continue
    best=d2;at=s[i]+length*t;index=i
   }
  }
  scan(Math.max(0,previous-15),Math.min(this.path.length-1,previous+32))
  if(best>30**2)scan(0,this.path.length-1)
  gap=Math.sqrt(best)
  const remaining=this.length-at
  let lo=0,hi=this.turns.length
  while(lo<hi){
   const mid=(lo+hi)>>1
   if(this.turns[mid].at>at+3)hi=mid
   else lo=mid+1
  }
  const turn=this.turns[lo]
  const here=this.point(at),ahead=this.point(at+12)
  const heading=Math.atan2(ahead.x-here.x,here.z-ahead.z)-p.a
  const reverse=remaining>10&&Math.cos(heading)<-.67
  return {gap,index,at,remaining,angle:reverse?Math.PI:turn?.angle??0,distance:reverse?0:turn?turn.at-at:remaining}
 }
}

// No map download at boot. Preview and navigation share the same request.
export class Navigation{
 private worker?:Worker
 private serial=0
 private pending=new Map<number,(route?:DriveRoute)=>void>()
 private latest?:{from:Point,to:Point,deck?:boolean,route:Promise<DriveRoute|undefined>}
 private nextRetry=0
 private missed=0
 target?:PinTarget
 route?:DriveRoute
 position?:ReturnType<DriveRoute['locate']>
 loading=false
 preview(from:Point,to:Point,deck?:boolean){
  const last=this.latest
  if(last&&last.deck===deck&&separation(last.from,from)<6&&separation(last.to,to)<.1)return last.route
  const id=++this.serial
  const route=new Promise<DriveRoute|undefined>(resolve=>{
   if(!this.worker){
    const worker=this.worker=new Worker(new URL('./navigationWorker.ts',import.meta.url),{type:'module'})
    worker.onmessage=({data})=>{
     this.pending.get(data.id)?.(data.path?.length>1?new DriveRoute(data.path):undefined)
     this.pending.delete(data.id)
    }
    worker.onerror=()=>{
     worker.terminate();this.worker=undefined;this.latest=undefined
     for(const done of this.pending.values())done()
     this.pending.clear()
    }
   }
   this.pending.set(id,resolve)
   this.worker.postMessage({id,from:{x:from.x,z:from.z},to:{x:to.x,z:to.z},deck})
  }).catch(()=>{this.pending.delete(id);return undefined})
  this.latest={from:{x:from.x,z:from.z},to,deck,route}
  void route.then(result=>{if(!result&&this.latest?.route===route)this.latest=undefined})
  return route
 }
 set(from:Point,target?:PinTarget,deck?:boolean){
  this.target=target
  this.position=this.route=undefined
  this.missed=0
  this.loading=!!target
  if(!target)return
  const request=this.preview(from,target,deck)
  request.then(route=>{
   if(this.target!==target)return
   this.route=route
   this.loading=false
   this.nextRetry=performance.now()+3500
  })
 }
 update(p:Point&{a:number},deck?:boolean){
  if(!this.target||!this.route)return
  const where=this.position=this.route.locate(p,this.position?.index)
  this.missed=where.gap>28&&separation(p,this.target)>Math.max(30,separation(this.target,this.route.point(this.route.length))+20)?this.missed+1:0
  if(this.missed>=10&&performance.now()>this.nextRetry)this.set(p,this.target,deck)
 }
}
