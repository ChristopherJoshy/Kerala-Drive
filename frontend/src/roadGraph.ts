import TinyQueue from 'tinyqueue'
import type {Point} from './map.ts'
import {catmullRomResample,filletCorners,prunePolyline} from './roadConstraints.ts'

export type RoutePoint=[number,number]
type Snap=Point&{link:number,at:number,segment:number,gap:number}
const oneWay=128,bridge=64,isolated=32

export function smoothRoute(
 path:readonly RoutePoint[],
 opts:{filletRadius?:number,maxDeviation?:number,sampleStep?:number}={},
):RoutePoint[]{
 if(path.length<3)return path.map(p=>[p[0],p[1]])
 const flat:number[]=[]
 for(const [x,z] of path)flat.push(x,z)
 const pruned=prunePolyline(flat,0.08)
 const maxDeviation=opts.maxDeviation??1.2
 const filleted=opts.filletRadius&&opts.filletRadius>0
  ?filletCorners(pruned,opts.filletRadius,{steps:4,maxTrimFraction:0.4,maxDeviation})
  :pruned
 const smoothed=catmullRomResample(filleted,{
  maxDeviation,
  sampleStep:opts.sampleStep??4.0,
  alpha:0.5,
 })
 const out:RoutePoint[]=[]
 for(let i=0;i<smoothed.length;i+=2)out.push([smoothed[i],smoothed[i+1]])
 return out
}

// Junctions and shape coordinates use the compiler's 10 cm grid. Read the
// arrays directly out of the decompressed file, entirely inside the worker.
export class RoadGraph{
 private xy:Int32Array
 private a:Uint32Array
 private b:Uint32Array
 private offset:Uint32Array
 private shape:Int16Array
 private flags:Uint8Array
 private arc:Int32Array
 private first:Uint32Array
 private length:Float32Array
 private previous:Int32Array
 private cost:Float64Array
 constructor(buffer:ArrayBuffer){
  const [version,n,m,k]=new Uint32Array(buffer,0,4)
  if(version!==1||!n||!m||buffer.byteLength!==20+8*n+13*m+4*k)throw Error('Invalid road data')
  this.xy=new Int32Array(buffer,16,2*n)
  this.a=new Uint32Array(buffer,16+8*n,m)
  this.b=new Uint32Array(buffer,16+8*n+4*m,m)
  this.offset=new Uint32Array(buffer,16+8*n+8*m,m+1)
  this.shape=new Int16Array(buffer,20+8*n+12*m,2*k)
  this.flags=new Uint8Array(buffer,20+8*n+12*m+4*k,m)
  this.length=new Float32Array(m)
  this.previous=new Int32Array(n)
  this.cost=new Float64Array(n)
  const first=this.first=new Uint32Array(n+1)
  for(let i=0;i<m;i++){
   const u=this.a[i],v=this.b[i]
   if(u>=n||v>=n||this.offset[i+1]<this.offset[i]||this.offset[i+1]>k||!(this.flags[i]&31))throw Error('Invalid road link')
   first[u]++
   if(!(this.flags[i]&oneWay))first[v]++
   let x=0,z=0,length=0
   for(let j=this.offset[i]*2;j<this.offset[i+1]*2;j+=2){
    const X=this.shape[j],Z=this.shape[j+1]
    length+=Math.sqrt((X-x)**2+(Z-z)**2)
    x=X;z=Z
   }
   const dx=this.xy[2*v]-this.xy[2*u]-x,dz=this.xy[2*v+1]-this.xy[2*u+1]-z
   const total=(length+Math.sqrt(dx*dx+dz*dz))*.1
   if(!Number.isFinite(total)||total<0)throw Error('Invalid road length')
   this.length[i]=total
  }
  for(let i=1;i<=n;i++)first[i]+=first[i-1]
  const arc=this.arc=new Int32Array(first[n])
  // Signed, one-based arc IDs share a single shape in both directions.
  for(let i=0;i<m;i++){
   arc[--first[this.a[i]]]=i+1
   if(!(this.flags[i]&oneWay))arc[--first[this.b[i]]]=-1-i
  }
 }
 private snap(p:Point,deck?:boolean,connected=false){
  let best:Snap|undefined,score=900
  const {xy,a,b,shape,offset,flags}=this
  for(let i=0;i<a.length;i++){
   if(connected&&flags[i]&isolated)continue
   const u=a[i]*2,v=b[i]*2
   let x=xy[u]/10,z=xy[u+1]/10,at=0
   // Arc length bounds how close any interior point can be.
   const reach=score+this.length[i]+.01
   if(Math.abs(p.x-x)>reach||Math.abs(p.z-z)>reach)continue
   const penalty=deck===undefined||!!(flags[i]&bridge)===deck?0:15
   for(let j=offset[i];j<=offset[i+1];j++){
    const last=j===offset[i+1]
    const X=(last?xy[v]:xy[u]+shape[j*2])/10,Z=(last?xy[v+1]:xy[u+1]+shape[j*2+1])/10
    const dx=X-x,dz=Z-z,len=Math.hypot(dx,dz)
    if(!len)continue
    const t=Math.max(0,Math.min(len,((p.x-x)*dx+(p.z-z)*dz)/len))
    const px=x+t*dx/len,pz=z+t*dz/len,gap=Math.hypot(p.x-px,p.z-pz)
    if(gap+penalty<score){
     best={x:px,z:pz,at:Math.min(this.length[i],at+t),segment:j,link:i,gap}
     score=gap+penalty
    }
    x=X;z=Z;at+=len
   }
  }
  return best
 }
 route(from:Point,to:Point,deck?:boolean):RoutePoint[]|undefined{
  const start=this.snap(from,deck),finish=this.snap(to)
  if(!start||!finish)return
  const direct=this.search(start,finish)
  if(direct||!(this.flags[finish.link]&isolated))return direct
  const approach=this.snap(to,undefined,true)
  if(approach&&approach.gap<=Math.min(450,finish.gap+200))return this.search(start,approach)
 }
 routeSmoothed(from:Point,to:Point,deck?:boolean,filletRadius=6):RoutePoint[]|undefined{
  const raw=this.route(from,to,deck)
  return raw?smoothRoute(raw,{filletRadius}):undefined
 }
 private search(start:Snap,finish:Snap){
  const {a,b,xy,first,arc,cost,previous,flags,length,offset,shape}=this
  const s=start.link,t=finish.link
  // Clamp rate >= 1 so straight-line A* heuristic stays strictly admissible.
  const rate=(i:number)=>Math.max(1,(flags[i]&31)/10)
  const path:RoutePoint[]=[]
  function add(x:number,z:number){
   const p=path.at(-1)
   if(!p||Math.abs(p[0]-x)+Math.abs(p[1]-z)>.001)path.push([x,z])
  }
  function bends(i:number,lo:number,hi:number,reverse:boolean){
   const u=a[i]*2
   for(let j=lo;j<hi;j++){
    const k=(reverse?hi-1-(j-lo):j)*2
    add((xy[u]+shape[k])/10,(xy[u+1]+shape[k+1])/10)
   }
  }
  add(start.x,start.z)
  if(s===t&&(start.at<=finish.at||!(flags[s]&oneWay))){
   bends(s,Math.min(start.segment,finish.segment),Math.max(start.segment,finish.segment),start.at>finish.at)
   add(finish.x,finish.z)
   return path
  }
  // A* starts and ends partway along the two snapped roads. The straight
  // distance is a lower bound because every metre costs at least one.
  const queue=new TinyQueue<{id:number,g:number,f:number}>([],(l,r)=>l.f-r.f)
  cost.fill(Infinity)
  let best=Infinity,end=-1
  const relax=(id:number,g:number,edge:number)=>{
   if(g>=cost[id])return
   cost[id]=g;previous[id]=edge
   const dx=xy[2*id]/10-finish.x,dz=xy[2*id+1]/10-finish.z
   queue.push({id,g,f:g+Math.sqrt(dx*dx+dz*dz)})
  }
  relax(b[s],(length[s]-start.at)*rate(s),0)
  if(!(flags[s]&oneWay)||start.at<.01)relax(a[s],start.at*rate(s),0)
  while(queue.length){
   const {id,g,f}=queue.pop()!
   if(f>=best)break
   if(g!==cost[id])continue
   const tail=id===a[t]?finish.at:id===b[t]&&(!(flags[t]&oneWay)||length[t]-finish.at<.01)?length[t]-finish.at:Infinity
   if(g+tail*rate(t)<best){best=g+tail*rate(t);end=id}
   for(let j=first[id];j<first[id+1];j++){
    const ref=arc[j],i=Math.abs(ref)-1
    relax(ref>0?b[i]:a[i],g+length[i]*rate(i),ref)
   }
  }
  if(end===-1)return
  const steps:number[]=[]
  let node=end
  while(previous[node]){
   const ref=previous[node],i=Math.abs(ref)-1
   steps.push(ref);node=ref>0?a[i]:b[i]
  }
  if(node===a[s])bends(s,offset[s],start.segment,true)
  else bends(s,start.segment,offset[s+1],false)
  add(xy[node*2]/10,xy[node*2+1]/10)
  for(let k=steps.length-1;k>=0;k--){
   const ref=steps[k],i=Math.abs(ref)-1
   bends(i,offset[i],offset[i+1],ref<0)
   node=ref>0?b[i]:a[i]
   add(xy[node*2]/10,xy[node*2+1]/10)
  }
  if(end===a[t])bends(t,offset[t],finish.segment,false)
  else bends(t,finish.segment,offset[t+1],true)
  add(finish.x,finish.z)
  return path
 }
}
