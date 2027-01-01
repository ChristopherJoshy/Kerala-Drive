import {project,roadWidth,type Atlas,type Road,type Segment,type Stream,type Edge} from './map.ts'
import {clampWidthTaper,filletCorners,getRoadSpec,junctionPriority,polylineStations} from './roadConstraints.ts'

type Vertex={x:number,y:number,z:number,u:number,v:number,width:number}
type Pavement={pos:number[],uv:number[],idx:number[],colors:number[],roadProfile:number[]}
type Strip={first:number,road:Road,priority:number,minX:number,maxX:number,minZ:number,maxZ:number}
type Rim={id:number,x:number,y:number,z:number,nx:number,nz:number,reach:number}
type Shoulder=(a:Rim,b:Rim)=>void

// Extract the boundary *after* clipping and welding. The original strip
// edges can now be inside another road, and clipped corners may not have
// existed on any of the input strips. UV seams still share one bank.
function* shoulders(g:Pavement,ground:Uint8Array,map:Atlas,ox:number,oz:number,emit:Shoulder){
 const vertices=new Map<string,Rim>(),edges=new Map<number,[Rim,Rim]>()
 const cache:Rim[]=[],count=g.pos.length/3
 const point=(i:number)=>{
  if(cache[i])return cache[i]
  const x=g.pos[i*3],y=g.pos[i*3+1],z=g.pos[i*3+2]
  const key=Math.round(x*10000)+':'+Math.round(y*1000)+':'+Math.round(z*10000)
  let v=vertices.get(key)
  if(!v){
   const halfW=g.roadProfile[i*4]
   const spec=getRoadSpec(halfW*2,halfW>=4.5?1:0)
   const reach=halfW>=4.5?Math.max(1.05,spec.drainWidth):spec.shoulderWidth
   v={id:i,x,y,z,nx:0,nz:0,reach}
   vertices.set(key,v)
  }
  return cache[i]=v
 }
 const edge=(a:Rim,b:Rim)=>{
  const key=Math.min(a.id,b.id)*count+Math.max(a.id,b.id)
  if(!edges.delete(key))edges.set(key,[a,b])
 }
 for(let k=0;k<g.idx.length;k+=3){
  if(k%3072===0)yield
  if(ground[g.idx[k]]===0)continue
  const a=point(g.idx[k]),b=point(g.idx[k+1]),c=point(g.idx[k+2])
  const area=(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x)
  if(Math.abs(area)<1e-8)continue
  if(area<0){edge(a,b);edge(b,c);edge(c,a)}
  else {edge(a,c);edge(c,b);edge(b,a)}
 }
 let n=0
 for(const [key,[a,b]] of edges){
  if(++n%256===0)yield
  const x=(a.x+b.x)/2+ox,z=(a.z+b.z)/2+oz
  // Skip end caps at tile boundaries, bridge joins and continuations.
  // A narrow crescent on the outside of a bend still needs a verge.
  if(map.road(x,z,-Infinity).edge<-.25){edges.delete(key);continue}
  const dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz)
  if(d<1e-4){edges.delete(key);continue}
  for(const v of [a,b]){v.nx-=dz/d;v.nz+=dx/d}
 }
 // Keep outer shoulder skirts from invading opposing carriageways inside
 // acute Y-fork gore wedges while leaving the pavement lip vertex untouched.
 const interior=new Set<Rim>()
 for(const v of vertices.values()){
  const norm=Math.hypot(v.nx,v.nz)
  if(norm<1e-4)continue
  const nx=v.nx/norm,nz=v.nz/norm
  if(map.road(v.x+ox+nx*0.35,v.z+oz+nz*0.35,-Infinity).edge<-0.08)interior.add(v)
  const px=v.x+ox+nx*v.reach,pz=v.z+oz+nz*v.reach
  const probe=map.road(px,pz,-Infinity).edge
  if(probe<0.15)v.reach=Math.max(0.05,v.reach+probe-0.15)
 }
 for(const [a,b] of edges.values()){
  if(++n%96===0)yield
  if(interior.has(a)&&interior.has(b))continue
  // Skip clipped apex edges whose outward shoulder normal points straight across another lane.
  const dx=b.x-a.x,dz=b.z-a.z,d=Math.hypot(dx,dz)||1
  const mx=(a.x+b.x)*0.5+ox-(dz/d)*0.35,mz=(a.z+b.z)*0.5+oz+(dx/d)*0.35
  if(map.road(mx,mz,-Infinity).edge<-0.15)continue
  emit(a,b)
 }
}

function vertex(g:Pavement,i:number):Vertex{
 return {x:g.pos[3*i],y:g.pos[3*i+1],z:g.pos[3*i+2],u:g.uv[2*i],v:g.uv[2*i+1],width:g.roadProfile[4*i]}
}
function interpolate(a:Vertex,b:Vertex,t:number):Vertex{
 return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t,
  u:a.u+(b.u-a.u)*t,v:a.v+(b.v-a.v)*t,width:a.width+(b.width-a.width)*t}
}
// Convex subtraction. At each edge the outside is final and the inside
// goes on to the next test. Shared boundary vertices inherit the exact
// grade of the through road and retain the branching road's paint UVs.
function subtract(input:Vertex[],clip:{x:number,z:number}[],output:Vertex[][]){
 const start=output.length
 let ring=input
 for(let i=0;i<4;i++){
  const a=clip[i],b=clip[(i+1)%4],dx=b.x-a.x,dz=b.z-a.z
  const length=dx*dx+dz*dz
  if(length<1e-10)continue
  const side=(p:Vertex)=>(p.x-a.x)*dz-(p.z-a.z)*dx
  const inside:Vertex[]=[],outside:Vertex[]=[]
  let prev=ring[ring.length-1],s=side(prev)
  for(const v of ring){
   const d=side(v)
   if((d>1e-7&&s< -1e-7)||(d< -1e-7&&s>1e-7)){
    const p=interpolate(prev,v,s/(s-d))
    inside.push(p);outside.push(p)
   }
   if(d>=-1e-7)inside.push(v)
   if(d<=1e-7)outside.push(v)
   prev=v;s=d
  }
  if(inside.length<3){
   // Only the bounding boxes overlapped. Avoid subdividing that road.
   output.length=start;output.push(input);return
  }
  if(outside.length>=3)output.push(outside)
  ring=inside
 }
}

// Both the renderer and a path clipping against a road in an adjacent
// tile must see the same miter, including when the way changes direction.
export function roadOffset(map:Atlas,f:Road|Stream,{dx,dz}:Edge,index:number,dir:number){
 const path=f[0]==='r'?f[5]:f[2],at=index+dir*2
 const q=at<0||at>=path.length?(f[0]==='r'?map.continuation(f,index,dir,dx,dz):undefined):
  {x:(path[at]-path[index])*dir,z:(path[at+1]-path[index+1])*dir}
 if(!q)return [-dz,dx]
 const {x,z}=q,l=Math.hypot(x,z)||1
 const k=1/Math.max(.8,1+dx*x/l+dz*z/l)
 return [(-dz-z/l)*k,(dx+x/l)*k]
}

// Clip only the overlap. A skew path often loses one corner while the
// opposite corner is still several metres from the asphalt. Interpolate
// texture coordinates on each new edge and join the local road grade.
export function trimGravel(map:Atlas,x:number,z:number,reach:number,quad:()=>Vertex[]){
 let source:Vertex[]|undefined,rings:Vertex[][]=[]
 for(const s of map.at(x,z).roads){
  const {road,index}=s
  // The bounded miter extends at most sqrt(2/.8) half widths.
  if(road[2]&14||project(s,x,z).d>road[1]*.8+reach+.6)continue
  if(!source){source=quad();rings=[source]}
  const a=roadOffset(map,road,s,index,-1),b=roadOffset(map,road,s,index+2,1)
  const corner=(end:number,side:number)=>{
   const i=index+2*end,[nx,nz]=end?b:a,w=roadWidth(road,i)*side*.5
   return {x:road[5][i]+nx*w,z:road[5][i+1]+nz*w}
  }
  const clip=[corner(0,-1),corner(0,1),corner(1,1),corner(1,-1)]
  const next:Vertex[][]=[]
  for(const ring of rings)subtract(ring,clip,next)
  rings=next
  if(!rings.length)return rings
 }
 if(!source||rings.length===1&&rings[0]===source)return
 for(const ring of rings)for(const p of ring){
  const h=map.surface(p.x,p.z,-Infinity)
  let y=!source.includes(p)?h:p.y
  for(const s of map.at(p.x,p.z).roads){
   if(s.road[2]&14)continue
   const q=project(s,p.x,p.z)
   const e=q.d-roadWidth(s.road,s.index,q.t/s.length)*.5
   if(e<0.5){
    const ph=map.roadHeight(s,p.x,p.z),drop=e<0?0.12:0.02
    if(y>ph-drop&&y-ph<1.65)y=ph-drop
   }
  }
  p.y=y
 }
 return rings
}
// A cut can end in the middle of another triangle's edge. Make the mesh
// conforming on both sides. Moving just the cut point onto the long edge
// still leaves visible cracks after world coordinates round to float32.
function* weld(g:Pavement,ground:Uint8Array){
 const {pos,idx}=g
 const bins=new Map<number,number[]>()
 const bin=(v:number)=>Math.floor(v/5)
 // A long edge may run through multiple bins. Index original vertices
 // too, including corners on the untouched side of a clipped street.
 const corners=new Map<number,number>()
 for(let k=0;k<idx.length;k++){
  if(k%12288===0)yield
  if(ground[idx[k]]===0)continue
  const i=idx[k]*3
  const key=Math.round(pos[i]*10000)*50000000+Math.round(pos[i+2]*10000)
  const previous=corners.get(key)
  if(previous===undefined){
   const id=bin(pos[i])*10000+bin(pos[i+2])
   let row=bins.get(id)
   if(!row){row=[];bins.set(id,row)}
   corners.set(key,i);row.push(i)
  }
  else if(Math.abs(pos[previous+1]-pos[i+1])<1.65){
   pos[i]=pos[previous];pos[i+1]=pos[previous+1];pos[i+2]=pos[previous+2]
  }
 }
 const point=(a:number,b:number,t:number,location?:number)=>{
  const i=pos.length/3
  for(let n=0;n<3;n++)pos.push(location!==undefined?pos[location+n]:pos[3*a+n]*(1-t)+pos[3*b+n]*t)
  for(let n=0;n<2;n++)g.uv.push(g.uv[2*a+n]*(1-t)+g.uv[2*b+n]*t)
  g.colors.push(1,1,1)
  for(let n=0;n<4;n++)g.roadProfile.push(g.roadProfile[4*a+n]*(1-t)+g.roadProfile[4*b+n]*t)
  return i
 }
 const triangles:number[]=[]
 const boundary:number[]=[],cuts:{t:number,i:number}[]=[]
 for(let j=0;j<idx.length;j+=3){
  if(j%1536===0)yield
  if(ground[idx[j]]===0){triangles.push(idx[j],idx[j+1],idx[j+2]);continue}
  boundary.length=0
  for(let edge=0;edge<3;edge++){
   const a=idx[j+edge]*3,b=idx[j+(edge+1)%3]*3
   boundary.push(a/3)
   cuts.length=0
   const dx=pos[b]-pos[a],dz=pos[b+2]-pos[a+2],len=dx*dx+dz*dz
   if(len<1e-8)continue
   for(let u=bin(Math.min(pos[a],pos[b]));u<=bin(Math.max(pos[a],pos[b]));u++)
    for(let v=bin(Math.min(pos[a+2],pos[b+2]));v<=bin(Math.max(pos[a+2],pos[b+2]));v++){
     const row=bins.get(u*10000+v)
     if(!row)continue
     for(const i of row){
      if(i===a||i===b||Math.abs(pos[a+1]-pos[i+1])>1.65)continue
      const x=pos[i]-pos[a],z=pos[i+2]-pos[a+2]
      if(Math.abs(x*dz-z*dx)>.00003)continue
      const t=(x*dx+z*dz)/len
      if(t>1e-5&&t<.99999)cuts.push({i,t})
     }
    }
   if(cuts.length){
    cuts.sort((a,b)=>a.t-b.t)
    for(const {i,t} of cuts)boundary.push(point(a/3,b/3,t,i))
   }
  }
  if(boundary.length===3){triangles.push(idx[j],idx[j+1],idx[j+2]);continue}
  const m=point(idx[j],idx[j+1],.5)
  const c=point(m,idx[j+2],1/3)
  for(let i=0;i<boundary.length;i++)triangles.push(c,boundary[i],boundary[(i+1)%boundary.length])
 }
 g.idx=triangles
}

export function cornerFilletRadius(aWidth:number,aFlags:number,bWidth:number,bFlags:number){
 const a=getRoadSpec(aWidth,aFlags),b=getRoadSpec(bWidth,bFlags)
 return Math.min(a.cornerFilletRadius,b.cornerFilletRadius)
}

export function filletJunctionPath(points:readonly number[],width:number,flags:number,pinnedIndices?:ReadonlySet<number>,name=''){
 if(flags&4)return points.slice()
 const spec=getRoadSpec(width,flags,name)
 return filletCorners(points,spec.cornerFilletRadius,{
  pinnedIndices,
  steps:4,
  maxTrimFraction:0.42,
  maxDeviation:Math.min(1.15,spec.shoulderWidth*0.8+0.4),
 })
}

export function taperedApproachWidths(road:Road){
 const path=road[5],count=path.length>>1
 if(!road.widths||count<=1)return new Array<number>(count).fill(road[1])
 const raw=new Array<number>(count)
 for(let i=0;i<count;i++)raw[i]=road.widths.get(i*2)??road[1]
 const spec=getRoadSpec(road[1],road[2],road[3])
 return clampWidthTaper(raw,polylineStations(path),spec.maxTaperRate)
}

// Solve intersections in the actual paving mesh, after applying road
// widths, bends and miters. This works for T, Y and skew joins, including
// two carriageways that have become wide enough to meet at their edges.
export class Junctions{
 private bins=new Map<number,Strip[]>()
 private strips:Strip[]=[]
 add(g:Pavement,road:Road,apron=false){
  const first=g.pos.length/3-4
  const strip:Strip={first,road,priority:junctionPriority(road[1],road[2],apron,road[3]),
   minX:Infinity,maxX:-Infinity,minZ:Infinity,maxZ:-Infinity}
  for(let i=first;i<first+4;i++){
   const x=g.pos[i*3],z=g.pos[i*3+2]
   if(!Number.isFinite(x)||!Number.isFinite(z)||!Number.isFinite(g.pos[i*3+1]))return
   strip.minX=Math.min(strip.minX,x);strip.maxX=Math.max(strip.maxX,x)
   strip.minZ=Math.min(strip.minZ,z);strip.maxZ=Math.max(strip.maxZ,z)
  }
  this.strips.push(strip)
  for(let x=Math.floor(strip.minX/12);x<=strip.maxX/12;x++)
   for(let z=Math.floor(strip.minZ/12);z<=strip.maxZ/12;z++){
    const id=x*10000+z
    let bin=this.bins.get(id)
    if(!bin){bin=[];this.bins.set(id,bin)}
    bin.push(strip)
   }
 }
 *resolve(g:Pavement,map:Atlas,ox:number,oz:number,shoulder?:Shoulder){
  const remove=new Set<number>(),seen=new Set<Strip>()
  const firstCut=g.pos.length
  const face=(i:number)=>[vertex(g,i),vertex(g,i+1),vertex(g,i+2),vertex(g,i+3)]
  let count=0
  for(const strip of this.strips){
   if(++count%96===0)yield
   const {first,road,priority,minX,minZ,maxX,maxZ}=strip
   let original:Vertex[]|undefined,rings:Vertex[][]=[]
   seen.clear()
   for(let x=Math.floor(minX/12);x<=maxX/12;x++)for(let z=Math.floor(minZ/12);z<=maxZ/12;z++)
    for(const other of this.bins.get(x*10000+z)!){
     if(original&&!rings.length||other.road[4]===road[4]||other.priority<priority||
      other.priority===priority&&other.road[4]>road[4]||
      other.minX>=maxX||other.maxX<=minX||other.minZ>=maxZ||other.maxZ<=minZ||
      Math.abs(g.pos[other.first*3+1]-g.pos[first*3+1])>1.65||seen.has(other))continue
     seen.add(other)
     if(!original){original=face(first);rings=[original]}
     const clip=face(other.first),next:Vertex[][]=[]
     for(const ring of rings)subtract(ring,clip,next)
     rings=next
    }
   if(!original||rings.length===1&&rings[0]===original)continue
   for(const ring of rings)for(const p of ring){
    // A cut can leave millimetre slivers between three legs. Evaluate
    // their common grade at the actual intersection, not at the old
    // centreline station several metres back along the branch.
    const h=map.surface(p.x+ox,p.z+oz,-Infinity)
    if(Math.abs(p.y-h)<1.65)p.y=h
   }
   remove.add(first)
   for(const ring of rings){
    const base=g.pos.length/3
    for(const p of ring){
     g.pos.push(p.x,p.y,p.z);g.uv.push(p.u,p.v);g.colors.push(1,1,1)
     g.roadProfile.push(p.width,0,0,0)
    }
    for(let i=2;i<ring.length;i++)g.idx.push(base,base+i-1,base+i)
   }
  }
  const ground=new Uint8Array(g.pos.length/3)
  for(const strip of this.strips)ground.fill(1,strip.first,strip.first+4)
  ground.fill(1,firstCut/3)
  if(remove.size){
   let keep=0
   for(let i=0;i<g.idx.length;i+=3){
    if(remove.has(g.idx[i]))continue
    for(let k=0;k<3;k++)g.idx[keep++]=g.idx[i+k]
   }
   g.idx.length=keep
   // A low bridge can pass close to a street in plan. Its grade and
   // vertex topology are fixed by the deck survey, independent of cuts.
   yield* weld(g,ground)
   if(shoulder)yield* shoulders(g,ground,map,ox,oz,shoulder)
   // Drop replaced quads before converting JS arrays into typed GPU
   // buffers. Keep independent vertices at UV and lane-profile seams.
   const remap=new Int32Array(g.pos.length/3)
   let out=0
   for(let i=0;i<remap.length;i++){
    if(i%4096===0)yield
    if(i*3<firstCut&&remove.has(i-i%4))continue
    remap[i]=out
    if(out!==i){
     for(let n=0;n<3;n++){
      g.pos[3*out+n]=g.pos[3*i+n];g.colors[3*out+n]=g.colors[3*i+n]
     }
     for(let n=0;n<2;n++)g.uv[2*out+n]=g.uv[2*i+n]
     for(let n=0;n<4;n++)g.roadProfile[4*out+n]=g.roadProfile[4*i+n]
    }
    out++
   }
   g.pos.length=g.colors.length=3*out;g.uv.length=2*out;g.roadProfile.length=4*out
   for(let i=0;i<g.idx.length;i++)g.idx[i]=remap[g.idx[i]]
  }else if(shoulder)yield* shoulders(g,ground,map,ox,oz,shoulder)
 }
}

// A signal pin belongs to the way passing through the node. The widest
// overlapping pavement can belong to an entirely different approach.
export function stopRoad(map:Atlas,x:number,z:number){
 let best:Segment|undefined,cost=Infinity
 for(const s of map.at(x,z).roads){
  if(s.road[2]&40)continue
  const q=project(s,x,z)
  const spec=getRoadSpec(s.road[1],s.road[2],s.road[3])
  const margin=Math.min(5.5,Math.max(4,spec.shoulderWidth+2.8))
  if(q.d>roadWidth(s.road,s.index,q.t/s.length)*.5+margin)continue
  const score=q.d+(s.road[2]&1?0:.12)+(s.road[2]&16&&q.t<.02?.1:0)
  if(score<cost){cost=score;best=s}
 }
 return best
}
