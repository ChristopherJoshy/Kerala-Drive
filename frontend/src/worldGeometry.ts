import * as T from 'three/webgpu'
import {Atlas,buildingKind,cell,clamp,deckHeight,openShelter,roadWidth,station,project,segments,spillLevel,type Spillway,type Feature,type Road,type Edge,type BuildingPart} from './map.ts'
import {random} from './grove.ts'
import {landmark,landmarkFront,thampanoor} from './landmarkFronts.ts'
import {bands,parentGrid,terrainSample} from './terrain.ts'
import {trade} from './shopArt.ts'
import {Junctions,roadOffset,stopRoad,trimGravel} from './junctions.ts'

import type {Surface} from './chunkFormat.ts'
export type {Surface}
// Shared by the offline compiler and time-sliced fallback. All mesh
// positions are local. Collision segments retain world coordinates.
export class Chunk{
 parts=new Map<Surface,T.BufferGeometry>()
 barriers:number[]=[]
}
type V=[number,number,number]
const white=new T.Color(1,1,1)
// Water's colour attribute carries the surface type through the same batch
// and meshopt stream. Sea and inland water can share the exact same level.
const inland=new T.Color(0,0,0),channel=new T.Color(0,1,0),ocean=new T.Color(1,0,0)
function mappedColour(text?:string){
 if(!text)return
 const normalized=text.toLowerCase().trim().replace(/[_ ]/g,'')
 if(/^#([\da-f]{3}|[\da-f]{6})$/.test(normalized))return new T.Color(normalized)
 if(Object.hasOwn(T.Color.NAMES,normalized))return new T.Color(normalized)
}
// Named roof colours describe finishes rather than fully saturated RGB
// primaries. Keep surveyed hexadecimal paint values unchanged.
function roofColour(value?:string){
 switch(value?.toLowerCase()){
  case 'red':return new T.Color(0xa34e37)
  case 'brown':return new T.Color(0x734535)
  case 'orange':return new T.Color(0xc8794f)
  case 'blue':return new T.Color(0x517f9b)
  case 'green':return new T.Color(0x527959)
  case 'yellow':return new T.Color(0xd3ad6d)
  default:return mappedColour(value)
 }
}
class Batch{
 roadProfile:number[]=[];parent:number[]=[];crop:number[]=[];pos:number[]=[];uv:number[]=[];colors:number[]=[];idx:number[]=[]
 point(p:V,u:number,v:number,c=white){
  this.pos.push(...p);this.uv.push(u,v);this.colors.push(c.r,c.g,c.b)
 }
 quad(a:V,b:V,c:V,d:V,col=white,u=1,v=1,x=0,y=0){
  const i=this.pos.length/3
  this.point(a,x,y,col);this.point(b,x+u,y,col);this.point(c,x+u,y+v,col);this.point(d,x,y+v,col)
  this.idx.push(i,i+1,i+2,i,i+2,i+3)
 }
 *add(g:Chunk,kind:Surface){
  if(!this.pos.length)return
  const geo=new T.BufferGeometry()
  const count=this.pos.length/3
  for(const [field,name,width] of [
   ['pos','position',3],['colors','color',3],['uv','uv',2],
   ['roadProfile','roadProfile',4],['crop','crop',4],['parent','parentGrid',4]
  ] as const){
   if(!this[field].length)continue
   geo.setAttribute(name,new T.Float32BufferAttribute(this[field],width))
   this[field]=[]
   if(count>8192)yield
  }
  const Index=count>65535?Uint32Array:Uint16Array
  const triangles=new Index(this.idx)
  this.idx=[]
  geo.setIndex(new T.BufferAttribute(triangles,1))
  if(count<=8192)geo.computeVertexNormals()
  else{
   yield
   yield* surfaceNormals(geo,triangles)
  }
  g.parts.set(kind,geo)
  yield
 }
}

// Match Three's indexed, area-weighted normals. Dense town meshes have
// hundreds of thousands of vertices, so let the streaming budget interrupt
// both passes. Accumulate across all shared edges before normalizing.
function* surfaceNormals(geo:T.BufferGeometry,triangles:Uint16Array|Uint32Array){
 const p=geo.getAttribute('position').array,n=new Float32Array(p.length)
 const first=new T.Vector3(),second=new T.Vector3(),face=new T.Vector3()
 for(let i=0;i<triangles.length;i+=3){
  if(i&&i%12288===0)yield
  const a=3*triangles[i],b=3*triangles[i+1],c=3*triangles[i+2]
  second.fromArray(p,b)
  face.fromArray(p,c).sub(second).cross(first.fromArray(p,a).sub(second))
  for(let j=i;j<i+3;j++){
   const k=triangles[j]*3
   n[k]+=face.x;n[k+1]+=face.y;n[k+2]+=face.z
  }
 }
 for(let i=0;i<n.length;i+=3){
  if(i%24576===0)yield
  face.fromArray(n,i).normalize().toArray(n,i)
 }
 geo.setAttribute('normal',new T.BufferAttribute(n,3))
}

// Use the internal edges of a footprint triangulation as a ridge network.
// Shared points use the same distance to the nearest eave, even in an L
// or a U. All faces stay in the original triangles, leaving the yard open.
function hipRoof(points:T.Vector2[]){
 const n=points.length
 const triangles=T.ShapeUtils.triangulateShape(points.slice(),[])
 if(triangles.length!==n-2)return
 const vertices=points.slice(),heights=points.map(()=>0),faces:number[][]=[]
 const ridge=new Map<number,number>()
 function lift(v:T.Vector2){
  let d=Infinity
  for(let i=0,j=n-1;i<n;j=i++){
   const a=points[j],b=points[i],dx=b.x-a.x,dz=b.y-a.y
   const t=clamp(((v.x-a.x)*dx+(v.y-a.y)*dz)/(dx*dx+dz*dz||1),0,1)
   d=Math.min(d,(v.x-a.x-dx*t)**2+(v.y-a.y-dz*t)**2)
  }
  heights.push(Math.sqrt(d))
  return vertices.push(v)-1
 }
 for(const tri of triangles){
  const path:number[]=[]
  for(let i=0;i<3;i++){
   const a=tri[i],b=tri[(i+1)%3],gap=Math.abs(a-b)
   path.push(a)
   if(gap===1||gap===n-1)continue
   const key=Math.min(a,b)*n+Math.max(a,b)
   if(!ridge.has(key))ridge.set(key,lift(points[a].clone().lerp(points[b],.5)))
   path.push(ridge.get(key)!)
  }
  if(path.length===6){
   const center=lift(points[tri[0]].clone().add(points[tri[1]]).add(points[tri[2]]).multiplyScalar(1/3))
   for(let k=0;k<6;k++)faces.push([center,path[k],path[(k+1)%6]])
  }else{
   // One internal edge ends a hip. Two connect adjoining roof sections.
   // Fan from the raised vertex immediately after the eave.
   const i=path.findIndex((v,k)=>v>=n&&path[(k+path.length-2)%path.length]<n)
   if(i<0)return
   for(let k=1;k<path.length-1;k++)faces.push([path[i],path[(i+k)%path.length],path[(i+k+1)%path.length]])
  }
 }
 const depth=Math.max(...heights)
 if(depth>.35)return {vertices,heights,faces,depth}
}

// Street elevation of St Thomas Cathedral, Palai. The red gable surrounds
// a recessed white arch with a petalled window and a central flight of steps.
function palaiFront(spot:(u:number,y:number,out?:number)=>V,mid:number,base:number,top:number,
                    paint:Batch,glass:Batch,metal:Batch,clearance:number){
 const scale=Math.min(mid/9,(top-base)/14,1)
 const v=(x:number,y:number,d:number)=>spot(mid+x*scale,base+y*scale,d*scale)
 const red=new T.Color(0x994739),cream=new T.Color(0xfff7eb),trim=new T.Color(0xe3d6bc)
 const door=new T.Color(0x553126),dark=new T.Color(0x122534),gold=new T.Color(0xbf9849)
 const rect=(batch:Batch,x:number,X:number,y:number,Y:number,d:number,c:T.Color)=>
  batch.quad(v(x,y,d),v(X,y,d),v(X,Y,d),v(x,Y,d),c,(X-x)/4,(Y-y)/4)
 const disk=(x:number,y:number,r:number,d:number,c:T.Color,batch=paint)=>{
  const at=(i:number)=>v(x+r*Math.cos(i*Math.PI/16),y+r*Math.sin(i*Math.PI/16),d)
  for(let n=0;n<32;n++)batch.quad(v(x,y,d),at(n),at(n+1),v(x,y,d),c)
 }
 rect(paint,-8,8,0,14,.55,red)
 paint.quad(v(-8,14,.55),v(8,14,.55),v(0,18,.55),v(0,18,.55),red,4,1)
 for(const s of [-1,1]){
  const x=s*8
  paint.quad(v(x,0,0),v(x,0,.55),v(x,14,.55),v(x,14,0),red)
  paint.quad(v(x,14,.68),v(0,18,.68),v(0,18.24,.68),v(x,14.24,.68),trim)
  rect(paint,x-.24,x+.24,0,14,.72,cream)
  rect(paint,s*6.65-.74,s*6.65+.74,1.2,10.1,.61,cream)
  rect(paint,s*6.65-.44,s*6.65+.44,7.1,9.5,.68,trim)
  rect(glass,s*6.65-.23,s*6.65+.23,1.76,6.76,.71,dark)
  for(let bay=9;bay<mid/scale-1;bay+=2.7){
   const c=s*(bay+.6)
   rect(paint,c-1.15,c+1.15,.18,12.2,.19,cream)
   rect(paint,c-.74,c+.74,1,10.8,.27,trim)
   disk(c,10.8,.74,.27,trim)
   rect(glass,c-.43,c+.43,1.2,10.8,.32,dark)
   disk(c,10.8,.43,.32,dark,glass)
   for(let y=2;y<11;y+=1.3)rect(paint,c-.46,c+.46,y,y+.085,.36,cream)
   rect(paint,c-.045,c+.045,1.2,11.1,.37,cream)
   rect(paint,c-1.22,c+1.22,11.95,12.26,.43,trim)
  }
 }
 disk(0,8.1,5.7,.63,cream)
 rect(paint,-5.7,5.7,0,8.12,.64,cream)
 for(let n=0;n<9;n++){
  const r=5.68-n*.12
  for(let i=0;i<32;i++){
   const rim=(k:number,r:number)=>v(Math.cos(k*Math.PI/32)*r,8.1+Math.sin(k*Math.PI/32)*r,.97-n*.031)
   paint.quad(rim(i,r),rim(i+1,r),rim(i+1,r-.125),rim(i,r-.125),n%2?cream:trim)
  }
  for(const s of [-1,1])rect(paint,s*r,s*(r-.125),1,8.1,.97-n*.031,n%2?cream:trim)
 }
 disk(0,15.28,1,.69,trim)
 disk(0,15.28,.86,.71,cream)
 rect(metal,-.04,.04,15.18,15.94,.79,gold)
 rect(metal,-.07,.55,15.21,15.3,.79,gold)
 disk(0,8.34,.28,.72,dark,glass)
 for(let i=0;i<10;i++){
  const a=i*Math.PI/5
  const point=(r:number,s:number)=>v(Math.cos(a)*r-Math.sin(a)*s,8.34+Math.sin(a)*r+Math.cos(a)*s,.72)
  glass.quad(point(.48,0),point(1.17,.24),point(1.64,0),point(1.17,-.24),dark)
 }
 for(const s of [-1,1]){
  for(let n=0;n<4;n++)rect(glass,s*(2.4+n*.46),s*(2.66+n*.46),3.16,4.4,.71,dark)
  rect(paint,s*2.1,s*1.8,1.1,6.1,.92,trim)
 }
 rect(metal,-.085,.085,18,20.55,.67,gold)
 rect(metal,-.87,.87,19.12,19.32,.69,gold)
 disk(0,3.29,1.17,.81,door,glass)
 rect(glass,-1.17,1.17,1.05,3.32,.82,door)
 rect(paint,-.035,.035,1.1,3.33,.9,trim)
 const depth=Math.min(8,clearance-1)
 if(depth<2)return
 // The entrance floor sits above the downhill side of the footprint.
 for(let k=0;k<18;k++){
  const z=1+(depth-1)*k/18,Z=1+(depth-1)*(k+1)/18,y=1.15-.138*k
  const w=5.85+k*.14
  for(const [l,r,col] of [[-w,-.84,cream],[-.84,.84,red],[.84,w,cream]] as const){
   paint.quad(v(l,y,z),v(r,y,z),v(r,y,Z),v(l,y,Z),col,(r-l)/3,.22)
   rect(paint,l,r,k===17?-1.95:y-.138,y,Z,col===red?red:trim)
  }
  for(const s of [-1,1]){
   const u=w*s
   paint.quad(v(u,y,z),v(u,y,Z),v(u,-1.95,Z),v(u,-1.95,z),trim)
   paint.quad(v(u,y,z),v(u,y,Z),v(u+s*.26,y+.18,Z),v(u+s*.26,y+.18,z),red)
  }
 }
}

// Split the actual river triangles at the lip, pool and intermediate
// stations. Every vertex stays inside the mapped channel, including holes.
function spillTriangle(flow:Spillway,points:T.Vector2[],ox:number,oz:number,water:Batch,foam:Batch){
 const station=(p:T.Vector2)=>(p.x-flow.x)*flow.dx+(p.y-flow.z)*flow.dz
 function emit(poly:T.Vector2[],rapid:boolean){
  if(poly.length<3)return
  const target=rapid?foam:water,start=target.pos.length/3
  for(const v of poly){
   const t=station(v),side=(v.y-flow.z)*flow.dx-(v.x-flow.x)*flow.dz
   const y=spillLevel(flow,t)
   target.point([v.x-ox,y,v.y-oz],rapid?side:v.x/10,rapid?t+flow.high-y:v.y/10,rapid?white:inland)
  }
  for(let i=2;i<poly.length;i++)target.idx.push(start,start+i-1,start+i)
 }
 for(let i=-2;i<=11&&points.length>=3;i++){
  const cut=i===-2?-96:i===-1?-1:i===11?flow.run+3:flow.run*i/10
  const left:T.Vector2[]=[],right:T.Vector2[]=[]
  for(let a=0,b=points.length-1;a<points.length;b=a++){
   const p=points[b],q=points[a],u=station(p),v=station(q)
   if((u<cut)!==(v<cut)){
    const point=p.clone().lerp(q,(cut-u)/(v-u))
    left.push(point);right.push(point)
   }
   ;(v<cut?left:right).push(q)
  }
  emit(left,i>=0)
  points=right
 }
 emit(points,false)
}

export function* buildTile(map:Atlas,i:number,j:number,list:Feature[]){
  const ox=i*1024,oz=j*1024,group=new Chunk()
  const barriers=group.barriers
  const rail=(a:V,b:V)=>barriers.push(a[0]+ox,a[2]+oz,b[0]+ox,b[2]+oz,.13,a[1],b[1],4096)
  const tar=new Batch(),sand=new Batch(),lines=new Batch(),walls=new Batch(),roofs=new Batch(),water=new Batch()
  const rapids=new Batch(),signs=new Batch(),lamps=[0,1].map(()=>[0,1,2].map(()=>new Batch()))
  const metal=new Batch(),glass=new Batch(),plaster=new Batch()
  const junctions=new Junctions()
  const clearPost=(v:V,r=.5)=>map.road(v[0]+ox,v[2]+oz).edge>r&&
   !map.blocked(v[0]+ox,v[2]+oz)&&!map.water(v[0]+ox,v[2]+oz)
  const paint=new T.Color(0xf5f2dd),edgeColor=new T.Color(0xd9d0c0),curb=new T.Color(0xaaa8a0)
  const rand=random(i*52341+j)
  const p=(x:number,z:number,y:number):V=>[x-ox,y,z-oz]
  const surface=(x:number,z:number,dy=0):V=>p(x,z,map.height(x,z)+dy)
  const grey=new T.Color(0x80858a),black=new T.Color(0x373735),amber=new T.Color(0xffab29)
  function post(v:V,lo:number,hi:number,w:number,color:T.Color,batch=walls,collide=true){
   const [x,y,z]=v
   if(collide&&hi>1.5&&lo<.4)barriers.push(x+ox,z+oz,x+ox,z+oz,w,y,y,y+hi)
   const edges:V[]=[[x-w,y+lo,z-w],[x+w,y+lo,z-w],[x+w,y+lo,z+w],[x-w,y+lo,z+w]]
   for(let k=0;k<4;k++){
    const a=edges[k],b=edges[(k+1)%4]
    batch.quad(a,b,[b[0],y+hi,b[2]],[a[0],y+hi,a[2]],color,w,(hi-lo)/2)
   }
   batch.quad(...edges.map(([x,,z]):V=>[x,y+hi,z]) as [V,V,V,V],color,w,w)
  }
  function sign(x:number,z:number,dx:number,dz:number,side:number,slot:number){
   const ad=slot>=14
   const dxSide=-dz*side,dzSide=dx*side
   const width=ad?5.7:4.8,half=width/2
   const base=p(x,z,map.surface(x,z,-Infinity))
   const spot=(t:number,h:number):V=>[base[0]+dxSide*t,base[1]+h,base[2]+dzSide*t]
   const lo=ad?2.4:1.65,hi=lo+width/4
   if(!clearPost(spot(-half*.73,0))||!clearPost(spot(half*.73,0)))return
   for(const t of [-half*.73,half*.73]){
    post(spot(t,0),-2,lo+.05,.063,grey,metal)
    post(spot(t,0),.45,.79,.067,black,metal)
   }
   for(const d of [1,-1])signs.quad(spot(-half*d,lo),spot(half*d,lo),spot(half*d,hi),spot(-half*d,hi),white,1,1/16,0,1-(slot+1)/16)
  }
  function* road(f:Road|['s',number,number[]]){
   const stream=f[0]==='s',path=stream?f[2]:f[5],flags=stream?0:f[2],bridge=!!(flags&4)
   const w=f[1]/2,main=flags&1,dirt=flags&10
   const target=stream?water:dirt?sand:tar
   const deck=!stream&&bridge?map.deck(f):undefined
   // End each path in the centre of a gap, even if the adjoining way
   // runs in reverse. Vary the spacing slightly to fit whole repeats.
   let metres=0
   const survey=stream?undefined:map.carriageways.get(f[4])
   const edges:[Edge,number][]=[]
   segments(path,(e,id)=>{
    edges.push([e,id])
    if((main||survey?.[2]===1)&&!dirt)metres+=e.length
   })
   const dashScale=metres>0?Math.round(metres/9)*9/metres:0
   let distance=0
   let pole:V[]|undefined
   const closeRail=new Map<number,()=>void>()
   const highway=mainRoad(f)
   function mainRoad(t:typeof f){return t[0]==='r'&&t[1]>=5.5&&!!(t[2]&1)}
   let strips=0
   for(const [e,id] of edges){
    const {dx,dz,length}=e
    const steps=Math.ceil(length/(deck?2:stream||main?2.5:5))
    const start=deck?station(deck,id,0):distance
    const dir=deck&&deck.stations[id/2+1]<start?-1:1
    const a=roadOffset(map,f,e,id,-1),b=roadOffset(map,f,e,id+2,1)
    const tapered=!stream&&!!f.widths
    const halfAt=(t:number)=>tapered?roadWidth(f,id,t/length)*.5:w
    const cross=(t:number,s:number,up=0)=>{
     const k=t/length,nx=a[0]*(1-k)+b[0]*k,nz=a[1]*(1-k)+b[1]*k
     const x=e.x+dx*t,z=e.z+dz*t
     const y=stream?map.streamLevel(x,z):map.roadLevel(f,id,k)
     if(deck)return p(x+nx*s,z+nz*s,deckHeight(deck,start+t*dir,y)+up)
     const half=halfAt(t)
     // Scale only the pavement. The verge, posts and guard rails retain
     // their measured offsets from the actual local edge during a taper.
     if(tapered)s=Math.abs(s)>=w?s+Math.sign(s)*(half-w):s*half/w
     const X=x+nx*s,Z=z+nz*s
     const level=stream?y:map.junctionLevel(f,dx,dz,X,Z,y,half*2)
     return p(X,Z,level+up)
    }
    // Where unequal-width arms terminate at a common node, two straight
    // cuts can leave an uncovered wedge on the outside of a turn. Fill
    // only the exposed part of a round apron, behind all actual lanes.
    if(!stream&&target===tar&&!bridge)for(const dir of [-1,1]){
     if(dir===-1?id!==0:id+4!==path.length)continue
     // A matching miter already closes this seam, even across map cells.
     // A flat apron here would protrude above the descending carriageway.
     if(map.continuation(f,dir===-1?id:id+2,dir,dx,dz))continue
     const t=dir===-1?0:length,x=e.x+t*dx,z=e.z+t*dz
     const half=halfAt(t)
     let joined=false,deck=false
     for(const s of map.at(x,z).roads){
      if(s.road===f||s.road[2]&8)continue
      const q=project(s,x,z)
      if(q.d>.05)continue
      if(s.road[2]&4)deck=true
      if(Math.abs(s.dx*dx+s.dz*dz)<.995)joined=true
     }
     if(!joined||deck)continue
     const point=(a:number,r:number)=>{
      const d=dir*r*Math.cos(a),s=dir*r*Math.sin(a)
      const X=x+dx*d-dz*s,Z=z+dz*d+dx*s
      tar.point(p(X,Z,map.junctionLevel(f,dx,dz,X,Z,map.roadLevel(f,id,t/length),half*2)),(s+half)/5,(distance+t+d)/5)
      tar.roadProfile.push(half,0,0,0)
     }
     for(let k=0;k<4;k++){
      const start=tar.pos.length/3
      point(0,0)
      for(let j=0;j<=2;j++)point(Math.PI*(.5-(2*k+j)/8),half)
      tar.idx.push(start,start+1,start+2,start,start+2,start+3)
      junctions.add(tar,f,true)
     }
    }
    if(highway&&!bridge){
     const interval=32
     for(let along=Math.ceil((distance+.001)/interval)*interval-distance;along<=length;along+=interval){
      const place=cross(along,w+1.2),X=place[0]+ox,Z=place[2]+oz
      place[1]=map.surface(X,Z,-Infinity)
      if(map.road(X,Z).edge<.4||map.blocked(X,Z)||map.water(X,Z)){pole=undefined;continue}
      post(place,-1,7.7,.102,grey);post(place,.65,1.5,.11,paint)
      post(place,1.08,1.31,.115,black)
      const tip=(v:V,h:number,side:number):V=>[v[0]-dz*side,v[1]+h,v[2]+dx*side]
      // Box-section crossarm and ceramic insulators. Store the actual
      // attachment points so a change of bearing cannot detach a cable.
      for(const side of [-1,1]){
       const face=(s:number,h:number):V=>{
        const q=tip(place,h,s)
        return [q[0]+dx*.065*side,q[1],q[2]+dz*.065*side]
       }
       metal.quad(face(-1,7.25),face(1,7.25),face(1,7.39),face(-1,7.39),black)
      }
      const anchors=[-.81,0,.81].map(side=>{
       const insulator=tip(place,7.39,side)
       post(insulator,0,.22,.058,curb,metal,false)
       post(insulator,.12,.19,.082,grey,metal,false)
       return tip(place,7.61,side)
      })
      if(pole){
       for(let strand=0;strand<anchors.length;strand++){
        const previous=pole[strand],next=anchors[strand]
        const span=Math.hypot(next[0]-previous[0],next[2]-previous[2])
        const sx=(next[2]-previous[2])*.013/Math.max(1,span),sz=(previous[0]-next[0])*.013/Math.max(1,span)
        const sample=(k:number):V=>{
         const pt=previous.map((v,a)=>v+(next[a]-v)*k) as V
         pt[1]-=Math.min(3.4,span*.071)*k*(1-k)
         return pt
        }
        for(let n=0;n<6;n++){
         const a=sample(n/6),b=sample((n+1)/6)
         walls.quad(a,b,[b[0],b[1]+.026,b[2]],[a[0],a[1]+.026,a[2]],black)
         walls.quad([a[0]-sx,a[1]+.013,a[2]-sz],[b[0]-sx,b[1]+.013,b[2]-sz],
          [b[0]+sx,b[1]+.013,b[2]+sz],[a[0]+sx,a[1]+.013,a[2]+sz],black)
        }
       }
      }
      pole=anchors
      const seq=Math.round((distance+along)/interval)
      if(seq%8===3&&rand()<.37){
       const board=cross(along,-w-3.9)
       if(Math.abs(map.height(board[0]+ox,board[2]+oz)-board[1])<1.4&&map.road(board[0]+ox,board[2]+oz).edge>3)
        sign(board[0]+ox,board[2]+oz,dx,dz,1,14+Math.floor(rand()*2))
      }
     }
    }
    for(let k=0;k<steps;k++){
     if(++strips%16===0)yield
     const t=k*length/steps,r=(k+1)*length/steps
     const strip=(batch:Batch,u:number,v:number,y:number,c:T.Color)=>{
      batch.quad(cross(t,u,y),cross(t,v,y),cross(r,v,y),cross(r,u,y),c,(v-u)/5,(r-t)/5,0,(distance+t)/5)
     }
     const mid=(t+r)/2,xx=e.x+dx*mid,zz=e.z+dz*mid
     const busy=!stream&&!bridge&&map.at(xx,zz).roads.some(s=>{
      if(s.road[2]&12||s.road[4]===f[4]||Math.abs(dx*s.dx+dz*s.dz)>=.97)return false
      const p=project(s,xx,zz),width=roadWidth(s.road,s.index,p.t/s.length)
      return width>=3.5&&p.d<width*.68
     })
     if(stream){
      if(map.waterArea(xx,zz))continue
      // Stop at a culvert mouth outside the verge. Test the entire
      // cross-section, including the longer miter at a bend. Checking
      // only a midpoint misses short or oblique highway crossings.
      const span=w*Math.max(Math.hypot(...a),Math.hypot(...b),1)
      const blocked=(u:number)=>map.road(e.x+dx*u,e.z+dz*u,-Infinity).edge<span+1.1
      if(blocked(t)||blocked(mid)||blocked(r))continue
      const left=cross(t,-w),right=cross(t,w),endL=cross(r,-w),endR=cross(r,w)
      const drop=left[1]-endL[1]
      const rapid=Math.abs(drop)>(r-t)*.16&&w>.7
      const flow=drop<0?-1:1
      const run=Math.hypot(r-t,drop)
      const bed=rapid?rapids:water
      bed.quad(left,right,endR,endL,rapid?white:channel,w*2,(r-t)*flow,0,(distance+t)*flow)
      // A sub-grid stream on a cross-slope needs a continuous bank,
      // especially along its downhill edge. Bury the outside of the
      // bank below both the graded surface and the coarser terrain.
      const foot=(u:number,side:number)=>{
       const v=cross(u,side*(w+.72)),x=v[0]+ox,z=v[2]+oz
       v[1]=Math.min(v[1],map.surface(x,z,-Infinity),map.height(x,z))-.72
       return v
      }
      sand.quad(left,foot(t,-1),foot(r,-1),endL,curb,.32,run*.36,0,(distance+t)*.36)
      sand.quad(right,foot(t,1),foot(r,1),endR,curb,.32,run*.36,0,(distance+t)*.36)
      continue
     }
     if(dirt&&!bridge){
      const corner=(along:number,side:number)=>{
       const [x,y,z]=cross(along,side*w)
       return {x:x+ox,y,z:z+oz,u:(1+side)*halfAt(along)/5,v:(distance+along)/5,width:halfAt(along)}
      }
      const rings=trimGravel(map,xx,zz,(r-t)*.5+w*Math.max(Math.hypot(...a),Math.hypot(...b)),
       ()=>[corner(t,-1),corner(t,1),corner(r,1),corner(r,-1)])
      if(rings){
       for(const ring of rings){
        const first=sand.pos.length/3
        for(const v of ring)sand.point(p(v.x,v.z,v.y),v.u,v.v,edgeColor)
        for(let n=2;n<ring.length;n++)sand.idx.push(first,first+n-1,first+n)
       }
       continue
      }
     }
     strip(target,-w,w,0,dirt?edgeColor:white)
     const half=halfAt(mid)
     // The lane shader reads metres from the left edge, including on a
     // trapezoid. Keep its endpoints in lockstep with the collision width.
     if(tapered){
      target.uv[target.uv.length-6]=halfAt(t)*.4
      target.uv[target.uv.length-4]=halfAt(r)*.4
     }
     if(target===tar){
      const marked=!busy&&(main||survey?.[2]===1)&&survey?.[2]!==-1&&half>=2.65
      const edgePaint=(side:number)=>{
       if(!marked)return 0
       const hit=map.road(xx-dz*side,zz+dx*side)
       return hit.s?.road[4]===f[4]||hit.edge>-.4?1:0
      }
      const left=edgePaint(-half),right=edgePaint(half)
      const lanes=survey?.[1]||2
      const centre=marked&&half>=3&&lanes>1?dashScale:0
      for(let v=0;v<4;v++)tar.roadProfile.push(halfAt(v<2?t:r),centre,left*Math.max(1,lanes-1),right*Math.max(1,lanes-1))
      if(!bridge)junctions.add(tar,f)
     }
     const at=start+dir*mid
     const depth=deck?clamp(deck.length*.023,.36,1.25):0
     if(deck){
      strip(walls,-w,w,-depth,grey)
      // Stationing continues through bends and map boundaries. Keep the
      // navigable arch openings clear of the shorter approach piers.
      const centre=deck.length/2
      const gap=deck.arch?165:0
      const step=deck.arch?gap/6:deck.length>120?26:14
      const offset=Math.abs(at-centre)-gap
      const pier=centre+Math.sign(at-centre)*(gap+Math.round(offset/step)*step)
      const pt=(pier-start)*dir
      if(offset>=-step/2&&pt>=t&&pt<r&&pier>6&&pier<deck.length-6&&deck.length>21){
       const base=cross(pt,0)
       const bottom=Math.min(-depth-1,map.height(base[0]+ox,base[2]+oz)-base[1]-5)
       for(const side of [-1,1]){
        const foot=cross(pt,side*w*.61),X=foot[0]+ox,Z=foot[2]+oz
        if(map.road(X,Z,-Infinity).edge<1.1)continue
        post(foot,bottom,-depth,.59,curb)
        const ground=map.surface(X,Z,-Infinity)
        // A pier stops at the soffit. On a shallow approach its base
        // may be within the normal 2.5 m road-level collision tolerance.
        const ceiling=foot[1]-depth
        if(ceiling>ground)barriers.push(X,Z,X,Z,.65,ground,ground,ceiling)
       }
       const roadBelow=map.road(base[0]+ox,base[2]+oz,-Infinity)
       if(!roadBelow.s||roadBelow.edge>w||base[1]-depth-map.roadHeight(roadBelow.s,base[0]+ox,base[2]+oz)>5)
        walls.quad(cross(pt,-w,-depth),cross(pt,w,-depth),cross(pt,w,-depth-.65),cross(pt,-w,-depth-.65),grey)
      }
     }
     for(const sign of [-1,1]){
      const edge=w*sign,outer=(w+(main?1.05:.44))*sign
      if(!bridge&&dirt){
       // No exposed edge inside a neighbouring road. In particular there
       // must be no vertical retaining skirt or gravel crossing the lane.
       const from=cross(t,edge),to=cross(r,edge)
       const buried=(v:V)=>map.road(v[0]+ox,v[2]+oz,-Infinity).edge<-.16
       if(buried(from)&&buried(to)||buried(cross(mid,edge)))continue
       // Grade the shoulder from the actual pavement lip, not the local
       // centreline. Separate roads can bound the same narrow island.
       // Recess the outer shoulder below the neighbouring pavement and
       // bury retaining walls below the slope, never at the asphalt seam.
       const lower=(v:V,d:number,drop:number):V=>{
        const x=v[0]-dz*sign*d,z=v[2]+dx*sign*d
        const floor=map.surface(x+ox,z+oz,-Infinity)
        return [x,Math.min(v[1],floor)-drop,z]
       }
       const reach=Math.abs(outer-edge)
       const out0=lower(from,reach,.095),out1=lower(to,reach,.095)
       const bank0=lower(from,reach+1.08,.53),bank1=lower(to,reach+1.08,.53)
       sand.quad(from,out0,out1,to,busy?curb:edgeColor,.32,(r-t)/4,0,(distance+t)/4)
       sand.quad(out0,bank0,bank1,out1,curb,.36,(r-t)/5,0,(distance+t)/5)
       const foot=(v:V):V=>[v[0],Math.min(v[1]-2,map.height(v[0]+ox,v[2]+oz)-3),v[2]]
       sand.quad(bank0,foot(bank0),foot(bank1),bank1,curb,.58,(r-t)/5)
      }
      if(!busy&&highway&&!bridge&&map.road(xx-dz*sign*(half+.44),zz+dx*sign*(half+.44),-Infinity).edge>0){
       const outerPt=cross(t,sign*(w+.44))
       const rural=outerPt[1]>300
       const slope=map.height(e.x+dx*t-dz*sign*(halfAt(t)+7),e.z+dz*t+dx*sign*(halfAt(t)+7))-outerPt[1]
       // Cut into the high bank on one side of ghat roads. The other side
       // gets regularly spaced hazard paint along the drop.
       if((rural&&slope<-.8)||map.water(outerPt[0]+ox,outerPt[2]+oz)){
        const at=sign*(w+.44)
        if(map.road(outerPt[0]+ox,outerPt[2]+oz,-Infinity).edge<.18||
           map.road(cross(r,at)[0]+ox,cross(r,at)[2]+oz,-Infinity).edge<.18)continue
        rail(outerPt,cross(r,at))
        // Corrugated steel rail with continuous grain along the road.
        const railFace=(lo:number,hi:number,recess:number,lip:number)=>{
         const a=at+sign*recess,b=at+sign*lip
         metal.quad(cross(t,a,lo),cross(r,a,lo),cross(r,b,hi),cross(t,b,hi),curb,
          (r-t)/2,(hi-lo)/2,(distance+t)/2,lo/2)
        }
        railFace(.43,.49,.048,0);railFace(.49,.56,0,.058)
        railFace(.56,.63,.058,0);railFace(.63,.69,0,.048)
        strip(metal,at+.048*sign,at+.11*sign,.69,curb)
        post(outerPt,-.43,.71,rural?.114:.067,rural?black:grey)
        if(rural)post(outerPt,.34,.58,.121,amber)
        if(k%3===0)post(outerPt,.70,.85,.073,amber)
       }
      }
      if(deck){
       const width=map.footway(f)
       const lip=edge+sign*width
       // A side road can meet a ramp at grade inside the first few
       // metres of deck. Keep the surveyed deck, but stop its footway,
       // guard rail and collisions before they cross the open junction.
       const intrudes=(v:V)=>{
        const x=v[0]+ox,z=v[2]+oz
        for(const s of map.at(x,z).roads){
         if(s.road[2]&12||Math.abs(s.dx*dx+s.dz*dz)>.94)continue
         const q=project(s,x,z)
         if(q.d<roadWidth(s.road,s.index,q.t/s.length)*.5+.24&&Math.abs(map.roadHeight(s,x,z)-v[1])<2.5)return true
        }
        return false
       }
       if(intrudes(cross(t,lip))||intrudes(cross(r,lip))||intrudes(cross(mid,edge))){
        closeRail.get(sign)?.();closeRail.delete(sign)
        continue
       }
       rail(cross(t,lip),cross(r,lip))
       const along=(start+dir*t)*.5,run=dir*(r-t)*.5
       const fascia=(s:number,lo:number,hi:number,c:T.Color)=>{
        walls.quad(cross(t,s,lo),cross(r,s,lo),cross(r,s,hi),cross(t,s,hi),c,run,(hi-lo)*.5,along,lo*.5)
       }
       const stripe=Math.floor(at/2)%2?black:paint
       fascia(edge,0,.19,stripe)
       strip(walls,edge,lip,.19,curb)
       fascia(lip,-depth,.19,curb)
       strip(walls,edge,lip,-depth,grey)
       // Cast-concrete beams share the deck miters. Close the ends of
       // each run, including at a side street, without internal faces.
       const solid=f[2]&16&&main,inner=lip-sign*(solid?.22:.15)
       const heights=solid?[.19]:[.49,.78,1.07]
       const cap=(u:number)=>{
        for(const h of heights){
         const top=solid?1.02:h+.11
         walls.quad(cross(u,lip,h),cross(u,inner,h),cross(u,inner,top),cross(u,lip,top),curb,.08,(top-h)*.5)
        }
       }
       if(!closeRail.has(sign))cap(t)
       closeRail.set(sign,()=>cap(r))
       for(const h of heights){
        const top=solid?1.02:h+.11,col=solid?(stripe===paint?amber:black):curb
        fascia(lip,h,top,col);fascia(inner,h,top,col)
        const slab=(y:number,c:T.Color)=>walls.quad(cross(t,lip,y),cross(r,lip,y),cross(r,inner,y),cross(t,inner,y),c,run,.08,along)
        slab(top,top>1.1?paint:curb)
        if(!solid)slab(h,grey)
       }
       if(!solid){
        const u=(Math.round(at/2.5)*2.5-start)*dir
        if(u>=t&&u<r){
         const upright=cross(u,lip-sign*.06)
         post(upright,.16,1.2,.103,curb)
         if(Math.round(at/2.5)%4===0)post(upright,.64,.74,.108,amber)
        }
       }
       if(highway&&deck.length>85&&sign===1){
        const u=(Math.round(at/28)*28-start)*dir
        if(u>=t&&u<r){
         post(cross(u,lip),0,7.6,.072,grey,metal)
         metal.quad(cross(u,lip,7.49),cross(u,lip,7.61),cross(u,edge-1,8.14),cross(u,edge-1,8.02),grey)
         metal.quad(cross(u,edge-1,8.02),cross(u,edge-1,8.2),cross(u,edge-1.85,8.2),cross(u,edge-1.85,8.02),paint)
        }
       }
       if(deck.arch&&Math.abs(at-deck.length/2)<165){
        const orange=new T.Color(0xd9441d),base=deck.length/2-165
        const bow=edge+sign*.32
        const rise=(u:number)=>{
         const v=clamp((start+dir*u-base)/110-Math.floor((at-base)/110),0,1)
         return 84*v*(1-v)
        }
        const l=rise(t),h=rise(r)
        for(const side of [bow-.31,bow+.31])
         metal.quad(cross(t,side,l),cross(r,side,h),cross(r,side,h+1.06),cross(t,side,l+1.06),orange)
        metal.quad(cross(t,bow-.31,l+1.06),cross(r,bow-.31,h+1.06),cross(r,bow+.31,h+1.06),cross(t,bow+.31,l+1.06),orange)
        const u=(base+Math.round((at-base)/5)*5-start)*dir
        if(u>=t&&u<r)post(cross(u,bow),.19,rise(u)+.2,.047,black,metal)
        fascia(lip,-depth,.1,orange)
       }
      }
     }
    }
    distance+=length
   }
   for(const cap of closeRail.values())cap()
  }
  // Build street furniture from specific mapped nodes using the tangent of
  // the road through each node. Place stop lines before controlled crossings.
  const crossings:{x:number,z:number,dx:number,dz:number,w:number}[]=[]
  const poles:V[]=[]
  const stops=(map.stops.get(i+'_'+j)??[]).slice().sort((a,b)=>Number(b[2]==='traffic_signals')-Number(a[2]==='traffic_signals'))
  for(const [x,z,type] of stops){
   yield
   const seg=stopRoad(map,x,z)
   if(!seg)continue
   const {dx,dz}=seg,center=project(seg,x,z),w=roadWidth(seg.road,seg.index,center.t/seg.length)/2
   const axis=Math.abs(dx)>Math.abs(dz)?1:0
   const at=(travel:number,side:number,h:number):V=>{
    const a=center.x+dx*travel,b=center.z+dz*travel
    const X=a-dz*side,Z=b+dx*side
    return p(X,Z,map.surface(X,Z,map.roadHeight(seg,a,b))+h)
   }
   if(type==='crossing'||type==='traffic_signals'){
    // Move each approach upstream beyond the actual intersection, testing
    // the full zebra rectangle against skew side streets and earlier paint.
    const signal=type==='traffic_signals'
    for(const dir of !signal||seg.road[2]&16?[1]:[1,-1]){
     let base:V|undefined,side=0,end=0,span=w
     const max=signal?26:7
     for(let gap=signal?1.5:-1.5;gap<=max;gap+=1.5){
      const travel=-dir*(gap+1.5),a=center.x+dx*travel,b=center.z+dz*travel
      if(crossings.some(q=>{
       const u=a-q.x,v=b-q.z,dot=Math.abs(dx*q.dx+dz*q.dz),sin=Math.abs(dx*q.dz-dz*q.dx)
       return Math.abs(u*q.dx+v*q.dz)<2.2+dot*2+sin*w&&
        Math.abs(v*q.dx-u*q.dz)<q.w+dot*w+sin*2
      }))continue
      // Fit the narrowest station. A widened road can taper all the
      // way down to a single-lane bridge within one approach.
      const y=map.roadHeight(seg,a,b)
      span=w
      for(const d of [-1.5,0,1.5])span=Math.min(span,-map.road(a+dx*d,b+dz*d,y).edge)
      if(span<1.15)continue
      let safe=true
      for(const d of [-1.5,1.5])for(const across of [-span+.54,0,span-.54]){
       const X=a+dx*d-dz*across,Z=b+dz*d+dx*across
       const hit=map.road(X,Z,y)
       if(!hit.s||hit.edge>-.09||Math.abs(hit.s.dx*dx+hit.s.dz*dz)<.93){safe=false;break}
      }
      if(!safe)continue
      for(const extra of signal?[.86,1.45,2.25,3.15]:[.86]){
       side=-(w+extra)*dir
       const v=at(-dir*gap,side,0)
       if(signal&&(!clearPost(v,.58)||poles.some(q=>Math.hypot(q[0]-v[0],q[2]-v[2])<3)))continue
       base=v;end=-dir*gap
       break
      }
      if(!base)continue
      crossings.push({x:a,z:b,w:span,dx,dz})
      break
     }
     if(!base)continue
     // Half-metre painted bars and gaps, centred between the edge
     // markings. Sample the grade through the crossing and stop line
     // so neither bridges a crest nor disappears into a sag.
     const start=end-3*dir,count=Math.floor(span*2-.8)
     const mark=(u:number,v:number,l:number,r:number,rows:number,cols:number)=>{
      const point=(i:number,j:number)=>at(u+(v-u)*i/rows,l+(r-l)*j/cols,.027)
      const row=Array.from({length:cols+1},(_,j)=>point(0,j))
      for(let i=1;i<=rows;i++){
       let left=point(i,0)
       for(let j=1;j<=cols;j++){
        const right=point(i,j)
        lines.quad(row[j-1],row[j],right,left,paint)
        row[j-1]=left;left=right
       }
       row[cols]=left
      }
     }
     for(let k=0;k<count;k++){
      const s=k-(count-1)/2
      mark(start,end,s-.25,s+.25,4,1)
     }
     if(!signal)continue
     poles.push(base)
     post(base,-1.2,5.7,.115,black,metal);post(base,.15,.72,.12,amber,metal)
     const pole=(a:number,y:number):V=>[base[0]-dz*a,base[1]+y,base[2]+dx*a]
     metal.quad(pole(0,5.5),pole(-side,5.5),pole(-side,5.7),pole(0,5.7),black)
     for(const arm of [0,-side]){
      const shift=arm?1.04:0
      post(pole(arm,shift),3.03,4.56,.31,black,metal)
      const face=(u:number,y:number):V=>{
       const pt=pole(arm+u,shift+y)
       return [pt[0]-.48*dir*dx,pt[1],pt[2]-.48*dir*dz]
      }
      for(let k=0;k<3;k++){
       const h=4.28-k*.49
       for(let n=0;n<10;n++){
        const angle=Math.PI*n/5
        const a=face(Math.cos(angle)*.193,h+Math.sin(angle)*.193)
        const b=face(Math.cos(angle+.62832)*.193,h+Math.sin(angle+.62832)*.193)
        lamps[axis][k].quad(face(0,h),a,b,b)
       }
      }
     }
     const stop=start-.85*dir
     const stopWidth=Math.min(span,-map.road(center.x+dx*stop,center.z+dz*stop,base[1]).edge)
     if(stopWidth>.6)mark(stop,stop-.3*dir,-dir*(stopWidth-.56),0,1,Math.ceil(stopWidth))
    }
   }else if(type==='bus_stop'){
    const lateral=(x-seg.x)*(-dz)+(z-seg.z)*dx
    const edge=(lateral<0?-1:1)*(w+1.44)
    const v=at(0,edge,0)
    if(map.blocked(v[0]+ox,v[2]+oz)||map.road(v[0]+ox,v[2]+oz).edge<.6)continue
    const spot=(u:number,a:number,y:number):V=>[v[0]+u*dx-dz*a,v[1]+y,v[2]+u*dz+dx*a]
    if(!clearPost(spot(-2,0,0))||!clearPost(spot(2,0,0)))continue
    for(const end of [-2,2])post(spot(end,0,0),-1,2.7,.062,black,metal)
    const blue=new T.Color(0x116c91)
    metal.quad(spot(-2.2,-.96,2.65),spot(2.2,-.96,2.65),spot(2.2,.96,2.79),spot(-2.2,.96,2.79),blue)
    metal.quad(spot(-2,0,.49),spot(2,0,.49),spot(2,0,.88),spot(-2,0,.88),blue)
    walls.quad(spot(-2,-.24,.48),spot(2,-.24,.48),spot(2,.24,.48),spot(-2,.24,.48),grey)
   }
  }
  // Forecourts and stands face the local road. Never place supports across
  // through lanes, even if an OSM station node is on the carriageway.
  const shelters:V[]=[]
  for(const [x,z,name,,kind] of map.sites.get(i+'_'+j)??[]){
   yield
   const pump=kind==='Petrol pump',charge=kind==='Charging station'
   if(!pump&&!charge&&kind!=='Bus stand')continue
   const road=map.frontage(x,z)
   if(!road)continue
   const {dx,dz,road:track}=road.s
   const side=(x-road.x)*(-dz)+(z-road.z)*dx<0?-1:1
   const width=charge?1.2:pump?5.5:8,depth=charge?.64:pump?4:2.65
   const gap=Math.max(0,roadWidth(track,road.s.index,road.t/road.s.length)*.5+depth+1.1-road.d)
   const X=x-dz*side*gap,Z=z+dx*side*gap
   const base=map.surface(X,Z,-Infinity)
   if(shelters.some(p=>Math.hypot(p[0]-X,p[2]-Z)<width*2))continue
   const at=(u:number,v:number,h:number)=>p(X+dx*u-dz*v,Z+dz*u+dx*v,base+h)
   let clear=true
   for(let a=-width;a<=width;a+=1.5)for(const b of [-depth,0,depth]){
    const [u,,v]=at(a,b,0),x=ox+u,z=oz+v
    if(map.blocked(x,z)||map.water(x,z)||map.road(x,z).edge<.5||Math.abs(map.height(x,z)-base)>2)clear=false
   }
   if(!clear)continue
   shelters.push([X,base,Z])
   const top=charge?2.7:5.5
   const pad=(u:number,v:number)=>{
    const p=at(u,v,0)
    p[1]=map.surface(p[0]+ox,p[2]+oz,-Infinity)-.055
    return p
   }
   for(let u=-width;u<width;u+=2)for(let v=-depth;v<depth;v+=2){
    const end=Math.min(width,u+2),far=Math.min(depth,v+2)
    walls.quad(pad(u,v),pad(end,v),pad(end,far),pad(u,far),curb,.8,.8)
   }
   const band=new T.Color(charge?0x208064:pump?/HP|Bharat/i.test(name)?0x235b9c:0xe24d13:0x912824)
   for(const s of [-1,1]){
    const b=depth*s,w=width*s
    walls.quad(at(-width,b,top-.58),at(width,b,top-.58),at(width,b,top),at(-width,b,top),band,width,1)
    walls.quad(at(w,-depth,top-.58),at(w,depth,top-.58),at(w,depth,top),at(w,-depth,top),band,depth,1)
    const foot=at(w*.64,0,0)
    post(foot,-2,top-.55,.16,paint,metal)
    if(pump||charge){
     post(foot,-.45,1.64,.41,band)
     post(foot,.53,1.18,.416,paint)
     post(foot,1.2,1.51,.418,black,glass)
    }
   }
   for(const h of [top,top-.58])walls.quad(at(-width,-depth,h),at(width,-depth,h),at(width,depth,h),at(-width,depth,h),paint,width,depth)
   if(!pump&&!charge)for(let k=-1;k<=1;k++)post(at(k*3,depth*.73,0),-1,top-.55,.13,paint)
  }
  // Project every section from one common ground datum. OSM height
  // includes the roof and the distance from the ground to min_height.
  function section(part:BuildingPart,h:number,baseColour:T.Color,church:boolean){
   const [base,facade,roof,material,cover,rim,planes]=part
   const skin=material==='glass'?glass:/metal|steel/.test(material)?metal:plaster
   const cap=/metal|steel|sheet/.test(cover)?metal:cover.includes('tile')?roofs:plaster
   const color=mappedColour(facade)??baseColour
   const tint=roofColour(roof)??(cap===roofs?white:curb)
   const horizontal=(path:number[],batch:Batch,col:T.Color,bottom=false)=>{
    const start=batch.pos.length/3,points:T.Vector2[]=[]
    for(let k=0;k<path.length;k+=3){
     const x=path[k],z=path[k+1]
     points.push(new T.Vector2(x-ox,z-oz))
     batch.point(p(x,z,h+(bottom?base:path[k+2])),(x-ox)/3,(z-oz)/3,col)
    }
    for(const [a,b,c] of T.ShapeUtils.triangulateShape(points,[]))
     batch.idx.push(start+a,start+b,start+c)
   }
   for(const plane of planes)horizontal(plane,cap,tint)
   if(base>0)horizontal(rim,skin,color,true)
   for(let k=0;k<rim.length;k+=3){
    const j=(k+3)%rim.length,x=rim[k],z=rim[k+1],X=rim[j],Z=rim[j+1]
    const width=Math.hypot(X-x,Z-z)
    if(width<.002)continue
    const top=h+rim[k+2],end=h+rim[j+2],height=Math.min(top,end)-h-base
    const bottom=(x:number,z:number)=>base>0?h+base:Math.min(h-.2,map.height(x,z)-.55)
    const low=bottom(x,z),far=bottom(X,Z)
    const start=skin.pos.length/3
    skin.point(p(x,z,low),0,(low-h)/3,color)
    skin.point(p(X,Z,far),width/3,(far-h)/3,color)
    skin.point(p(X,Z,end),width/3,(end-h)/3,color)
    skin.point(p(x,z,top),0,(top-h)/3,color)
    skin.idx.push(start,start+1,start+2,start,start+2,start+3)
    // Keep the openings in scale on the different wings of a building.
    if(skin!==plaster||width<3.1||height<3.1)continue
    const bays=Math.min(30,Math.max(1,Math.floor(width/3.5)))
    const floors=church?Math.ceil(height/8):Math.round(height/3.5)
    const at=(u:number,y:number,d=.07):V=>p(x+(u*(X-x)+d*(Z-z))/width,z+(u*(Z-z)-d*(X-x))/width,h+base+y)
    const pane=(batch:Batch,l:number,r:number,y:number,Y:number,d:number,c:T.Color)=>
     batch.quad(at(l,y,d),at(r,y,d),at(r,Y,d),at(l,Y,d),c,(r-l)/2,(Y-y)/2)
    const glazing=new T.Color(0x233c4c)
    for(let row=0;row<floors;row++)for(let b=0;b<bays;b++){
     const mid=(b+.5)*width/bays,r=Math.min(church?.78:1.22,width/bays*.27)
     const y=(row+.27)*height/floors,Y=(row+.76)*height/floors
     pane(plaster,mid-r-.13,mid+r+.13,y-.13,Y+.12,.05,curb)
     pane(glass,mid-r,mid+r,y,Y,.08,glazing)
     if(church){
      for(let i=0;i<10;i++){
       const arc=(t:number,s:number)=>at(mid+s*Math.cos(t*Math.PI/10),Y+s*Math.sin(t*Math.PI/10),.1)
       glass.quad(at(mid,Y,.1),arc(i,r),arc(i+1,r),at(mid,Y,.1),glazing)
       plaster.quad(arc(i,r),arc(i+1,r),arc(i+1,r+.14),arc(i,r+.14),paint)
      }
     }
     pane(metal,mid-.04,mid+.04,y,Y+(church?r:0),.12,paint)
     pane(metal,mid-r,mid+r,Y-(Y-y)*.27,Y-(Y-y)*.27+.075,.12,paint)
     pane(plaster,mid-r-.18,mid+r+.18,y-.14,y,.23,paint)
     plaster.quad(at(mid-r-.18,y,.23),at(mid+r+.18,y,.23),at(mid+r+.18,y,0),at(mid-r-.18,y,0),paint)
    }
   }
  }
  const concrete=walls
  let count=0
  // Build the visible boundary and its collider from the very same spans.
  // The offline extract has cut gates at the surveyed nodes. Split again
  // at ground roads and houses since their game footprints can be wider.
  for(const [finish,height,path] of map.boundaries[i+'_'+j]??[]){
   const rail=finish==='rail'||finish==='wood'
   const batch=finish==='rail'?metal:finish==='stone'?walls:plaster
   const shade=new T.Color({stone:0x8a8175,plaster:0xe7dfc9,brick:0xb56748,wood:0x78492d,rail:0x484d54}[finish])
   const radius=rail?.065:.128
   let connected=false
   segments(path,({x,z,dx,dz,length})=>{
    const n=Math.ceil(length/(rail?2.65:4)),w=length/n
    for(let k=0;k<n;k++){
     const a=x+w*k*dx,b=z+w*k*dz,X=a+w*dx,Z=b+w*dz
     let clear=true
     for(let m=0;m<=4;m++){
      const u=a+w*dx*m/4,v=b+w*dz*m/4
      if(map.road(u,v,-Infinity).edge<.8||map.blocked(u,v,true)||map.water(u,v)){clear=false;break}
     }
     if(!clear){connected=false;continue}
     const y=map.surface(a,b,-Infinity),Y=map.surface(X,Z,-Infinity)
     const point=(end:boolean,out:number,h:number)=>p((end?X:a)-dz*out,(end?Z:b)+dx*out,(end?Y:y)+h)
     const pole=(end:boolean)=>{
      const v=point(end,0,0),r=radius*1.26
      // The run collider already covers these posts.
      post(v,-.46,height+.08,r,shade,batch,false)
      if(!rail)post(v,height+.07,height+.15,r+.018,curb,walls,false)
     }
     if(!connected)pole(false)
     pole(true)
     connected=true
     if(height>=.2)barriers.push(a,b,X,Z,radius*1.26,y,Y,Math.max(y,Y)+height+.08)
     if(rail){
      for(const h of [.25,.6,.92]){
       const H=h*height
       batch.quad(point(false,0,H-.044),point(true,0,H-.044),point(true,0,H+.044),point(false,0,H+.044),shade,w/2,.06)
      }
     }else{
      for(const t of [-radius,radius]){
       batch.quad(point(false,t,-.65),point(true,t,-.65),point(true,t,height-.105),point(false,t,height-.105),shade,w/2,(height+.545)/2)
       batch.quad(point(false,t,height-.105),point(true,t,height-.105),point(true,t,height),point(false,t,height),curb,w/2,.052,0,.4)
      }
      batch.quad(point(false,-radius,height),point(true,-radius,height),point(true,radius,height),point(false,radius,height),curb,w/2,radius)
     }
    }
   })
   if(++count%5===0)yield
  }
  for(const f of list){
   if(++count%4===0)yield
   if(f[0]==='r'||f[0]==='s'){yield* road(f);yield;continue}
   if(f[0]!=='b'&&f[0]!=='o'&&f[0]!=='w')continue
   const house=f[0]==='b'
   if(house&&!map.clearOfRoad(f))continue
   const rings=house?[f[2],...f[8]??[]]:f[1]
   const paths=rings.map(arr=>{
    const out:T.Vector2[]=[]
    for(let k=0;k<arr.length;k+=2)out.push(new T.Vector2(arr[k],arr[k+1]))
    return out
   })
   const points=paths[0]
   if(points.length<3)continue
   const h=house?map.foundation(f):0
   const level=house?0:map.waterLevel(f)
   const site=house?map.buildingSites.get(f):undefined
   const category=house?buildingKind(f,site):''
   const church=category==='Church'
   const parts=house?map.parts(f):undefined
   if(house&&parts){
    const colour=mappedColour(f[5])??paint
    for(const part of parts){
     section(part,h,colour,church)
     if(++count%12===0)yield
    }
    if(f[2][0]===104755.2&&f[2][1]===167235.1)thampanoor(p,h,plaster,glass,metal)
    continue
   }
   const style=random(Math.floor(points[0].x*327+points[0].y*597))
   const tagged=house?f[3]:''
   const palai=site&&Math.hypot(site[0]-74647.3,site[1]-32418.4)<1&&church
   const edappally=site&&Math.hypot(site[0]-33753.5,site[1]+3010.6)<1&&category==='Mall'
   const academy=category==='School'||category==='College'
   const mall=category==='Mall',hospital=category==='Hospital',garage=category==='Garage'
   const publicBlock=academy||mall||hospital||garage||category==='Bus stand'
   const store=house?map.storefront(f):undefined
   const shop=!!store||tagged==='shop'||tagged==='commercial'||tagged==='retail'||tagged==='restaurant'
   const urban=house&&map.landuse(points[0].x,points[0].y)==='u'
   const tower=tagged==='apartments'||tagged==='hotel'||tagged==='office'
   const area=house?paths.reduce((sum,path,i)=>sum+(i?-1:1)*Math.abs(T.ShapeUtils.area(path)),0):0
   const estimate=house?map.buildingHeight(f,category,area):0
   const tall=house?estimate||3.35*(tower?4+Math.floor(style()*4):shop&&!store?2:1+Number(style()<(urban?.47:.19))):0
   // Do not read a tree, garden or narrow house's mixed pixel as roof paint.
   const profile=house?map.buildingProfile(f):undefined
   const observed=profile?.roof??0
   const pixel=!observed&&area>=280?profile?.pixel:undefined
   const roofPixel=pixel&&pixel.ndvi<.34&&pixel.g>.055?pixel:undefined
   const detail=house?map.architecture.get(f):undefined
   const roofMaterial=detail?.[0]||(observed===4?'metal':observed===1?'tiles':observed?'concrete':'')
   const special=house?landmark(f):undefined
   const fort=special?.kind==='fort-school'
   const sheet=fort||/metal|sheet|alumin|steel|iron/i.test(roofMaterial)
   const tileRoof=roofMaterial?sheet||['tiles','tile','roof_tiles','ഓട്'].includes(roofMaterial):roofPixel?roofPixel.r>roofPixel.g*1.15:style()<(urban?.45:.86)
   const canPitch=house&&paths.length===1&&!openShelter(f)&&tagged!=='parking'
   const skillion=canPitch&&f[4]==='skillion'
   const irregular=canPitch&&points.length>4&&points.length<=16&&
    (f[4]?f[4]==='hipped':!publicBlock&&!church&&!shop&&tall<8&&tileRoof&&!!(roofMaterial||roofPixel||!urban&&area<220))
    ?hipRoof(points):undefined
   const pitched=fort||skillion||!!irregular||canPitch&&points.length===4&&(f[4]?['hipped','gabled','pyramidal'].includes(f[4]):church||academy&&tall<7||!publicBlock&&tall<8&&!shop&&tileRoof)
   const observation=observed?new T.Color([0,0xc06041,0xdeddd5,0x999992,0x467ca3][observed]):undefined
   const roofPaint=(house?roofColour(f[6]):undefined)??observation??(roofPixel?new T.Color(roofPixel.r,roofPixel.g,roofPixel.b).multiplyScalar(1.75):undefined)
   if(house){
    const walls=church||publicBlock?plaster:concrete
    const color=new T.Color([0xfff5df,0xfffbef,0xffcfb7,0xb9e5df,0xffe59e,0xf3eed5,0xc8dcfb,0xf8d8dc][Math.floor(style()*8)])
    if(church||academy||mall||hospital)color.set(church?0xfffaeb:academy?0xffe7af:mall?0xeadcc1:0xfff6e4)
    if(detail?.[1]==='brick')color.set(0xc88768)
    if(detail?.[1]==='stone')color.set(0xa39783)
    if(detail?.[1]==='wood')color.set(0x90613e)
    if(detail?.[1]==='concrete'||detail?.[1]==='cement_block')color.set(0xd5d0c1)
    if(special)color.set(special.colour)
    const wallPaint=mappedColour(f[5])
    if(wallPaint)color.copy(wallPaint)
    const upper=shop||tower?3:Math.floor(style()*2)
    const timber=new T.Color(pitched?0x74352a:upper?0x246375:0x754344)
    const ivory=new T.Color(0xffebc8)
    const detailed=publicBlock||church||points.length<=10&&tall<26
    const ground=h-.1
    const across=detail?.[3]==='across'
    const longest=pitched&&(points[0].distanceTo(points[1])>points[1].distanceTo(points[2]))!==across?0:1
    const span=irregular?irregular.depth*2:pitched?points[longest+1].distanceTo(points[longest+2]):0
    const survey=detail?.[6]
    // OSM height is the roof peak. Levels alone describe the walls.
    // Roof levels estimate rise only where no roof height was measured.
    const requested=detail?.[2]||(survey?.levels?survey.levels*3.2:clamp(span*(skillion?.13:.235),.6,3))
    const rise=fort?2.05:pitched?Math.min(clamp(requested,.1,15),survey?.measured?Math.max(0,tall-2.4):Infinity):0
    const deduction=survey?.measured?rise:pitched&&!church&&!f[1]&&profile?.height?Math.min(rise,Math.max(0,tall-(store?3:2.85))):0
    const top=h+tall-deduction
    const levels=clamp(store?Math.floor((top-ground)/3):Math.round((top-h)/3.35),1,20)
    // Choose a substantial wall with a clear view of the entrance road.
    let front=0,best=-Infinity,entrance=.5
    const winding=T.ShapeUtils.isClockWise(points)?1:-1
    const door=detail&&detail[4]!=null&&detail[5]!=null?new T.Vector2(detail[4],detail[5]):undefined
    // A corner lot can face several streets. Sample each edge at its own
    // midpoint. A mapped entrance still wins when choosing the main door.
    const apron=new Map<number,number>()
    for(let k=0;k<points.length;k++){
     const a=points[k],b=points[(k+1)%points.length],width=a.distanceTo(b)
     if(width<1.4)continue
     const x=(a.x+b.x)*.5,z=(a.y+b.y)*.5
     const road=map.frontage(x,z,church||publicBlock?64:40)
     const gap=road?.d??64
     const facing=road?winding*((road.z-z)*(b.x-a.x)-(road.x-x)*(b.y-a.y))/(width*Math.max(.1,gap)):0
     if(road&&facing>.48&&gap<28&&width>=2.6){
      const out=Math.min(.96,map.road(x,z,-Infinity).edge-.4)
      apron.set(k,Math.max(.22,out))
     }
     if(door){
      const t=clamp(((door.x-a.x)*(b.x-a.x)+(door.y-a.y)*(b.y-a.y))/(width*width),0,1)
      const score=-a.clone().lerp(b,t).distanceTo(door)
      if(score>best){best=score;front=k;entrance=t}
      continue
     }
     const score=Math.min(15,width)*.46+facing*12-gap*.45
     if(score>best){best=score;front=k}
    }
    if(store)front=store.face
    if(special)front=special.face
    // The inner faces look into the courtyard. Keep the opening clear on
    // the roof as well, even when the outside is a simple rectangle.
    for(const court of paths.slice(1)){
     const side=T.ShapeUtils.isClockWise(court)?-1:1
     for(let i=0;i<court.length;i++){
      const a=court[i],b=court[(i+1)%court.length],width=a.distanceTo(b)
      if(width<.08)continue
      const pos=(t:number,y:number,d=0):V=>p(a.x+(b.x-a.x)*t-side*(b.y-a.y)*d/width,a.y+(b.y-a.y)*t+side*(b.x-a.x)*d/width,y)
      const bottom=Math.min(ground,map.height(a.x,a.y)-.5,map.height(b.x,b.y)-.5)
      walls.quad(pos(0,bottom),pos(1,bottom),pos(1,top),pos(0,top),color,width/3,(top-bottom)/3)
      if(width<2.2||openShelter(f))continue
      const bays=clamp(Math.floor(width/3.2),1,24)
      for(let j=0;j<levels;j++)for(let k=0;k<bays;k++){
       const l=(k+.2)/bays,r=(k+.8)/bays,y=ground+(j+.29)*(top-ground)/levels,Y=ground+(j+.78)*(top-ground)/levels
       glass.quad(pos(l,y,.045),pos(r,y,.045),pos(r,Y,.045),pos(l,Y,.045),grey,(r-l)*width/2,(Y-y)/2)
       walls.quad(pos(l,y,.12),pos(r,y,.12),pos(r,y+.1,.12),pos(l,y+.1,.12),curb)
      }
     }
    }
    for(let a=0;a<points.length;a++){
     // A portico can split a single straight facade into several OSM edges.
     if(special?.end&&a>front&&a<special.end)continue
     const m=points[a],n=points[a===front&&special?.end?special.end:(a+1)%points.length],low=Math.min(ground,map.height(m.x,m.y)-.7,map.height(n.x,n.y)-.7)
     const width=m.distanceTo(n)
     if(width<.08)continue
     const wall=(t:number,y:number):V=>p(m.x+(n.x-m.x)*t,m.y+(n.y-m.y)*t,y)
     const floors=detailed?levels:Math.min(8,levels)
     const bays=clamp(Math.round(width/(publicBlock?4.4:6.3)),1,publicBlock?36:detailed?12:6)
     // The nearest point of a curved street can be at either corner,
     // far from the measured entrance or the middle of this facade.
     const setback=map.facadeDepth(m.x,m.y,n.x,n.y)
     const spot=(u:number,y:number,out=.08):V=>{
      out=Math.min(out,setback)
      return p(m.x+((n.x-m.x)*u-winding*(n.y-m.y)*out)/width,m.y+((n.y-m.y)*u+winding*(n.x-m.x)*out)/width,y)
     }
     const panel=(batch:Batch,l:number,r:number,y:number,Y:number,col:T.Color,out=.08)=>
      batch.quad(spot(l,y,out),spot(r,y,out),spot(r,Y,out),spot(l,Y,out),col,(r-l)/3,(Y-y)/3)
     if(openShelter(f)){
      // Roof footprints shade a through route. Only the columns collide.
      panel(plaster,0,width,top-.32,top,paint,0)
      if(tagged==='shelter')panel(metal,0,width,top-.27,top-.07,new T.Color(0x274e61),.025)
      const foot=map.surface(m.x,m.y,-Infinity)
      if(map.road(m.x,m.y,-Infinity).edge>1.25&&width>1.1)
       post(p(m.x,m.y,foot),-.52,top-foot,.16,paint,plaster)
      continue
     }
     walls.quad(wall(0,low),wall(1,low),wall(1,ground),wall(0,ground),curb)
     if(tagged==='parking'){
      panel(plaster,0,width,ground,top,grey,0)
      for(let k=0;k<levels;k++){
       const y=ground+k*(top-ground)/levels,Y=ground+(k+1)*(top-ground)/levels
       panel(glass,0,width,y+1.1,Y-.36,black)
       panel(plaster,0,width,Y-.36,Y,curb,.14)
      }
      const n=Math.max(1,Math.ceil(width/6))
      for(let k=0;k<n;k++)panel(plaster,k*width/n,k*width/n+Math.min(.36,width/n),ground,top,curb,.18)
      continue
     }
     const schoolWing=special?.wings?.includes(a)||special?.kind==='thathampally'&&a===4
     if(special&&(a===front||schoolWing)){
      landmarkFront(a===front?special.kind:special.kind+'-wing',spot,width,ground,top,plaster,glass,metal,roofs)
      continue
     }
     if(church){
      const trim=new T.Color(0xdec699),blue=new T.Color(0x254659)
      panel(walls,0,width,ground,top,color,0)
      panel(walls,0,width,top-.41,top,trim,.17)
      const frontWall=a===front
      if(palai&&frontWall){
       let gap=Infinity
       for(let u=-8;u<=8;u++){
        const pt=spot(width/2+u,h,0)
        gap=Math.min(gap,map.road(pt[0]+ox,pt[2]+oz).edge)
       }
       palaiFront(spot,width/2,h,top,plaster,glass,metal,gap)
       continue
      }
      const count=clamp(Math.floor(width/3.5),1,17)|1
      if(width<1.5)continue
      for(let k=0;k<count;k++){
       const center=(k+.5)*width/count,r=Math.min(1.32,width/count*.31)
       const door=frontWall&&k===(count>>1),y=door?ground:h+tall*.23,Y=h+tall*.62
       panel(glass,center-r,center+r,y,Y,door?new T.Color(0x482319):blue)
       for(let s=0;s<10;s++){
        const arc=(i:number,radius:number)=>spot(center+Math.cos(i*Math.PI/10)*radius,Y+Math.sin(i*Math.PI/10)*radius,.08)
        glass.quad(spot(center,Y),arc(s,r),arc(s+1,r),spot(center,Y),blue)
        walls.quad(arc(s,r),arc(s,r+.13),arc(s+1,r+.13),arc(s+1,r),trim)
       }
       for(const side of [-1,1]){
        const u=center+side*(r+.07)
        panel(walls,u-.07,u+.07,y,Y,trim,.11)
       }
       panel(metal,center-.045,center+.045,y,Y+r,paint,.14)
       panel(metal,center-r,center+r,Y-.06,Y+.06,paint,.14)
      }
      if(frontWall){
       const mid=width*.5,r=Math.min(8,mid),peak=top+Math.min(4,r*.58)
       const cathedral=site&&/cathedral|basilica/i.test(site[2])
       // Portico and stepped entrance on the principal elevation.
       const half=Math.min(mid*.85,cathedral?5.4:3.5)
       const depth=cathedral?2.8:1.6
       const porch=h+Math.min(4.5,tall*.57)
       const centre=spot(mid,h,depth)
       const edge=map.road(centre[0]+ox,centre[2]+oz).edge
       if(edge>1.1&&width>5&&setback>=depth){
        walls.quad(spot(mid-half,porch),spot(mid+half,porch),spot(mid+half,porch,depth),spot(mid-half,porch,depth),color)
        panel(walls,mid-half,mid+half,porch-.32,porch+.09,trim,depth)
        for(const side of [-1,1])for(const f of cathedral?[.63,.92]:[.89]){
         const foot=spot(mid+side*half*f,h,depth-.23)
         if(map.road(foot[0]+ox,foot[2]+oz).edge<.5)continue
         post(foot,-1.25,porch-h,.19,paint)
         post(foot,-.36,.66,.27,trim)
         post(foot,porch-h-.61,porch-h-.22,.27,trim)
        }
        for(let k=0;k<4;k++){
         const y=h+.32-.13*k,far=.25+(depth-.25)*(k+1)/4
         const near=far-(depth-.25)/4
         walls.quad(spot(mid-half,y,near),spot(mid+half,y,near),spot(mid+half,y,far),spot(mid-half,y,far),curb)
         panel(walls,mid-half,mid+half,y-(k===3?1:.13),y,grey,far)
        }
       }
       walls.quad(spot(mid-r,top-.04),spot(mid+r,top-.04),spot(mid,peak),spot(mid,peak),color,r,2)
       for(const side of [-1,1]){
        const t=mid+side*r
        walls.quad(spot(t,top,.18),spot(mid,peak,.18),spot(mid,peak+.28,.18),spot(t,top+.28,.18),trim)
        for(const u of [.48,.91]){
         const v=spot(mid+side*r*u,ground,.21)
         post(v,-.6,tall+.62,.18,paint)
         post(v,tall-.04,tall+.54,.255,trim)
        }
       }
       post(spot(mid,peak,.17),0,2.53,.092,black,metal)
       panel(metal,mid-.76,mid+.76,peak+1.58,peak+1.77,black,.24)
       if(cathedral){
        const rose=top+.86,radius=Math.min(.9,r*.14)
        for(let n=0;n<24;n++){
         const rim=(k:number,size:number)=>spot(mid+Math.cos(k*Math.PI/12)*size,rose+Math.sin(k*Math.PI/12)*size,.22)
         glass.quad(rim(n,radius),rim(n+1,radius),spot(mid,rose,.22),spot(mid,rose,.22),n%2?blue:trim)
         walls.quad(rim(n,radius),rim(n,radius+.18),rim(n+1,radius+.18),rim(n+1,radius),trim)
        }
       }
      }
      continue
     }
     if(publicBlock){
      const trim=new T.Color(academy?0x97452d:hospital?0x147477:garage?0x9f2723:0x777970)
      const blue=new T.Color(mall?0x345062:0x406472)
      panel(walls,0,width,ground,top,color,0)
      if(edappally&&width>10){
       const ochre=new T.Color(0xe9ae43),sandstone=new T.Color(0xffdc95)
       const count=Math.ceil(width/13)
       for(let k=0;k<count;k++){
        const l=k*width/count,r=(k+1)*width/count
        panel(walls,l,r,ground,top,k%2?ochre:sandstone,.12)
        panel(walls,l,l+.4,ground,top+.56,paint,.34)
        const low=k%3===0?h+.45:h+5
        panel(glass,l+.68,r-.68,low,top-3.1,blue,.24)
        for(let u=l+2;u<r-.68;u+=1.68)panel(metal,u,u+.07,low,top-3.1,grey,.29)
        for(let y=low+2;y<top-3.1;y+=2.2)panel(metal,l+.68,r-.68,y,y+.12,grey,.29)
        if(k%3){
         panel(glass,l+.5,r-.5,ground,low-.48,blue,.22)
         for(let u=l+2;u<r-.5;u+=1.68)panel(metal,u,u+.09,ground,low-.48,grey,.29)
         panel(metal,l+.5,r-.5,h+2.4,h+2.52,grey,.3)
        }
       }
       panel(walls,0,width,top-.38,top+.21,ochre,.35)
       walls.quad(spot(0,h+4.2),spot(width,h+4.2),spot(width,h+4.2,1.7),spot(0,h+4.2,1.7),paint,width/3,.6)
       panel(metal,0,width,h+3.94,h+4.21,edgeColor,1.7)
       continue
      }
      for(let floor=0;floor<levels;floor++){
       const y=ground+(top-ground)*floor/levels,Y=ground+(top-ground)*(floor+1)/levels
       for(let k=0;k<bays;k++){
        const l=k*width/bays,r=(k+1)*width/bays
        const entry=a===front&&!floor&&(garage||k===Math.floor(bays/2))
        const inset=Math.min(mall?.055:.28,(r-l)*.14)
        const pane=entry?ground:y+(mall?.24:1.06)
        if(!mall||floor===0||k%6<3){
         panel(glass,l+inset,r-inset,pane,Y-.5,blue)
         panel(metal,(l+r)*.5-.04,(l+r)*.5+.04,pane,Y-.42,grey,.12)
        }else panel(walls,l+.035,r-.035,y,Y,new T.Color(k%2?0xe8c999:0xffeac0),.09)
        if(academy)panel(walls,l,l+.15,y,Y,trim,.41)
       }
       panel(walls,0,width,Y-.37,Y,mall?new T.Color(0xf2ddbb):trim,.17)
       walls.quad(spot(0,Y,.04),spot(width,Y,.04),spot(width,Y,.51),spot(0,Y,.51),color,width/4,.24)
      }
      if(a===front&&width>4){
       const l=Math.max(0,width*.5-5),r=width-l,canopy=ground+Math.min(3.35,tall*.78)
       walls.quad(spot(l,canopy),spot(r,canopy),spot(r,canopy,2.2),spot(l,canopy,2.2),paint)
       panel(walls,l,r,canopy-.32,canopy,trim,2.2)
      }
      continue
     }
     // A tenant's entrance and rain shade share one measured bay with
     // the name board. Keep side and rear returns free of display windows.
     if(store&&a===store.face){
      const bay=width/store.tenants.length
      const head=ground+2.24,depth=store.depth
      panel(plaster,0,width,ground,ground+3,color,0)
      for(let k=0;k<store.tenants.length;k++){
       const l=bay*k+.13,r=bay*(k+1)-.13
       const kind=store.tenants[k][4]
       const civic=['Government office','Education office','Library','Childcare','Post Office'].includes(kind)
       const art=trade(kind),ink=new T.Color(art.ink),accent=new T.Color(art.accent)
       const sill=ground+(civic?.9:.36),glassTint=new T.Color(civic?0x5f858d:art.index<2?0x595269:0x365160)
       const center=clamp(door?entrance*width:(l+r)/2,l+.94,r-.94)
       const left=center-.79,right=center+.79
       panel(plaster,l-.11,r+.11,ground,ground+.25,curb,.15)
       panel(glass,left,right,ground+.1,head,glassTint)
       for(const [L,R] of [[l,left],[right,r]]){
        if(R-L<.42)continue
        panel(glass,L,R,sill,head,glassTint)
        panel(metal,L,R,sill-.055,sill,grey,.14)
        // Two display shelves and a frosted stripe at counter height.
        if(!civic&&R-L>.85){
         panel(plaster,L,R,sill+.51,sill+.61,ink,.11)
         panel(plaster,L,R,sill+.63,sill+.67,accent,.11)
         if(art.index===1||art.index===4){
          for(let j=0;j<2;j++){
           const y=sill+.06+j*.69
           panel(metal,L,R,y,y+.047,paint,.13)
           const items=Math.min(6,Math.floor((R-L)/.27))
           for(let n=0;n<items;n++){
            const u=L+(.5+n)*(R-L)/items
            panel(plaster,u-.103,u+.103,y+.042,y+.26+.09*Math.sin(n*3.7+j),[accent,ivory,ink][(n+j)%3],.115)
           }
          }
         }
        }
        const n=Math.ceil((R-L)/1.62)
        for(let t=1;t<n;t++){
         const u=L+(R-L)*t/n
         panel(metal,u-.026,u+.026,sill,head,grey,.13)
        }
       }
       for(const u of [l,left,center,right,r])panel(metal,u-.035,u+.035,ground+.12,head,black,.12)
       for(const u of [center-.09,center+.09])panel(metal,u-.017,u+.017,ground+.86,ground+1.25,paint,.145)
       // Two recessed courses below the threshold join the door to
       // the graded forecourt. A flush frontage has no projecting steps.
       if(depth>.8){
        for(let n=0;n<2;n++){
         const d=.39+n*.29,y=ground+.09-n*.16
         plaster.quad(spot(left,y,.08),spot(right,y,.08),spot(right,y,d),spot(left,y,d),edgeColor,.77,.23)
         panel(plaster,left,right,y-.49,y,curb,d)
         for(const u of [left,right])
          plaster.quad(spot(u,y-.49,.08),spot(u,y-.49,d),spot(u,y,d),spot(u,y,.08),curb,.29,.22)
        }
       }
       panel(plaster,l,r,head,ground+3,ink,.16)
       const striped=depth>.8&&!civic&&[0,1,4,8].includes(art.index)
       const bands=striped?Math.min(21,Math.floor(bay/.39)|1):1
       for(let j=0;j<bands;j++){
        const L=l+(r-l)*j/bands,R=l+(r-l)*(j+1)/bands
        const shade=j%2?ivory:ink
        plaster.quad(spot(L,head,.15),spot(R,head,.15),spot(R,head-.1,depth),spot(L,head-.1,depth),shade,(R-L)/2,depth)
        panel(plaster,L,R,head-.22,head-.1,striped?shade:accent,depth)
       }
       if(depth>.8&&!civic){
        // A square blade sign is legible from both approaches. The wall
        // sign behind it is the actual tenant name from streetBoards().
        const u=l+.11,lo=head+.11,hi=lo+.61
        for(const y of [lo+.07,hi-.11])
         metal.quad(spot(u,y,.16),spot(u,y,.55),spot(u,y+.04,.55),spot(u,y+.04,.16),black,.22,.05)
        for(const side of [-1,1]){
         const edge=u+side*.045
         const a=.8+.315*side*winding,b=.8-.315*side*winding
         signs.quad(spot(edge,lo,a),spot(edge,lo,b),spot(edge,hi,b),spot(edge,hi,a),white,.242,.061,.004,1-(art.index+1)/16+.00075)
        }
        for(const offset of [.485,1.115])panel(plaster,u-.045,u+.045,lo,hi,ink,offset)
        metal.quad(spot(u-.045,hi,.485),spot(u+.045,hi,.485),spot(u+.045,hi,1.115),spot(u-.045,hi,1.115),black)
       }
      }
     }
     const roadside=apron.has(a),projecting=apron.get(a)??.22
     const streetShop=shop&&roadside&&(!store||a!==store.face)&&width>=3.6
     const entryBay=Math.min(bays-1,Math.floor(entrance*bays))
     const centre=(entryBay+.5)*width/bays
     for(let j=0;j<floors;j++){
      const bottom=ground+(top-ground)*j/floors
      const end=ground+(top-ground)*(j+1)/floors
      if(!j&&store&&a===store.face){
       if(end>ground+3)panel(plaster,0,width,ground+3,end,color,0)
       continue
      }
      panel(plaster,0,width,bottom,end,color,0)
      // Cast concrete floor slabs, weather strips and painted parapets.
      // Each slab has a top face so its shadow follows the travelling sun.
      if((roadside||a===front)&&width>2.5&&end-bottom>2.7){
       const depth=Math.min(projecting,j===floors-1?.52:.36)
       const cap=end-.055
       plaster.quad(spot(0,cap,0),spot(width,cap,0),spot(width,cap,depth),spot(0,cap,depth),ivory,width*.38,.19)
       panel(plaster,0,width,cap-.15,cap,ivory,depth)
       panel(plaster,0,width,cap-.245,cap-.15,timber,depth-.04)
      }
      for(let k=0;k<bays;k++){
       // A return beside a recessed entrance or a bay window may be a
       // few centimetres wide. Do not squeeze an entire facade into it.
       if(width<1.65)continue
       const doorBay=a===front&&k===entryBay&&width>=2.4
       const balcony=!shop&&j>0&&width/bays>=4.1&&(a===front||tagged==='apartments')&&(doorBay||k%3===1)
       // Shift the nearest bay to a surveyed entrance without changing
       // the outline or stretching every window along the wall.
       const shift=door&&a===front?clamp(entrance-centre/width,-.4/bays,.4/bays):0
       const l=k/bays+(k===0?0:shift),r=(k+1)/bays+(k===bays-1?0:shift)
       // Model a framed opening on the measured bay with projecting
       // timber, plaster reveals and a rain sill facing the street.
       const left=width*l,right=width*r,span=right-left,storey=end-bottom
       const isDoor=doorBay&&!j,display=shop&&!j,opens=isDoor||balcony||display
       if(span<1.4||storey<1.92)continue
       const mid=(left+right)/2,half=Math.min(span*.42,display?3.1:isDoor?.74:tower?2.7:upper?1.31:1.02)
       const L=mid-half,R=mid+half,Y=bottom+Math.min(2.46,storey*.78)
       const sill=bottom+(opens?.07:Math.min(.92,storey*.28))
       const frontBay=(a===front||roadside)&&j<6
       const frame=display||tower?black:timber
       // Small street shops often share a single long block. Keep their
       // real bays and use separate painted lintels, awnings and grilles.
       if(streetShop&&!j&&span>2.65&&storey>2.77){
        const paints=[0x195b65,0x973b33,0x174362,0xd68631,0x396a53]
        const paint=new T.Color(paints[Math.abs(Math.floor(m.x+2*m.y)+k*3)%paints.length])
        const head=Y-.09
        panel(plaster,left+.025,right-.025,head,Math.min(end-.26,head+.58),paint,.155)
        panel(plaster,left+.025,right-.025,head-.18,head,ivory,projecting)
        plaster.quad(spot(left,head,.13),spot(right,head,.13),spot(right,head-.085,projecting),spot(left,head-.085,projecting),paint,span/2,.3)
        const u=left+.11
        panel(plaster,left,u+.12,bottom,head,ivory,.2)
        panel(plaster,u-.052,u+.052,bottom,head,paint,.216)
        if((k+a)%4===2){
         panel(plaster,L,R,bottom+.04,head-.04,paint,.095)
         for(let q=1;q<=9;q++){
          const low=bottom+(head-bottom)*q/10
          panel(plaster,L,R,low,low+.032,black,.11)
         }
         continue
        }
       }
       if(frontBay){
        // Moulded surround, shaded reveal and offset sill. The glass
        // and timber are separate physical surfaces with their own maps.
        panel(plaster,L-.10,R+.10,sill-.054,Y+.09,frame,.078)
        panel(isDoor?walls:glass,L,R,sill,Y,isDoor?timber:grey,.09)
        for(const edge of [L,R]){
         const off=edge===L?-.093:.093
         plaster.quad(spot(edge,sill,.09),spot(edge+off,sill,.165),spot(edge+off,Y,.165),spot(edge,Y,.09),ivory,.07,(Y-sill)/2)
        }
        plaster.quad(spot(L-.14,sill,.06),spot(R+.14,sill,.06),spot(R+.14,sill,.21),spot(L-.14,sill,.21),ivory,half,.08)
        panel(plaster,L-.14,R+.14,sill-.075,sill,ivory,.21)
        if(isDoor){
         for(const side of [-1,1]){
          const u=mid+side*half*.49
          panel(walls,u-half*.4,u+half*.4,sill+.18,Y-.15,black,.105)
          panel(plaster,u-half*.35,u+half*.35,sill+.23,Y-.22,timber,.124)
          panel(metal,mid+side*.09-.021,mid+side*.09+.021,sill+.84,sill+1.09,ivory,.157)
         }
         panel(glass,L+.08,R-.08,Y-.43,Y-.09,grey,.135)
        }else{
         const panes=display||tower?Math.ceil(half*1.7):upper?3:2
         for(let f=1;f<panes;f++){
          const u=L+f*2*half/panes
          panel(plaster,u-.03,u+.03,sill,Y,frame,.125)
         }
         panel(plaster,L,R,Y-.34,Y-.29,frame,.135)
         if(!display&&!tower&&upper===0&&span>3.55){
          for(const side of [-1,1]){
           const u=mid+side*(half+.27)
           panel(plaster,u-.153,u+.153,sill,Y,timber,.12)
           for(let n=1;n<6;n++){
            const y=sill+n*(Y-sill)/6
            panel(plaster,u-.15,u+.15,y,y+.037,black,.14)
           }
          }
         }
        }
       }else{
        panel(plaster,L-.075,R+.075,sill-.08,Y+.085,frame,.043)
        panel(glass,L,R,sill,Y,grey,.065)
        panel(plaster,mid-.037,mid+.037,sill,Y,frame,.095)
       }
       if((a===front||roadside)&&balcony&&j<6){
        const L=width*l+.08,R=width*r-.08,Y=bottom+.06
        plaster.quad(spot(L,Y,0),spot(R,Y,0),spot(R,Y,.57),spot(L,Y,.57),ivory,(R-L)/3,.25)
        panel(plaster,L,R,Y-.21,Y,color,.57)
        panel(metal,L,R,Y+.85,Y+.92,timber,.56)
        for(const u of [L,(L+R)*.5,R])panel(metal,u-.035,u+.035,Y,Y+.86,timber,.55)
       }
       if((a===front||roadside)&&!shop&&!tower&&!isDoor&&!balcony&&width*(r-l)>2.7&&j<3){
        // Rain hood over the window.
        const L=width*(l+.17*(r-l)),R=width*(l+.83*(r-l))
        const Y=bottom+(end-bottom)*.79
        plaster.quad(spot(L,Y,0),spot(R,Y,0),spot(R,Y-.072,.36),spot(L,Y-.072,.36),ivory,(R-L)/3,.13)
        panel(plaster,L,R,Y-.148,Y-.072,timber,.36)
        panel(plaster,L,R,bottom+.41,bottom+.5,ivory,.11)
       }
      }
     }
     if(detailed&&a===front&&!shop&&!tower&&width>3.6&&tall<11){
      // A shaded sit-out, sized from the frontage and clipped to the yard.
      const half=Math.min(width*.29,2.15),center=clamp(door?entrance*width:centre,half+.1,width-half-.1)
      const l=center-half,r=center+half,y=ground+Math.min(2.7,top-ground-.39)
      const clear=(u:number)=>{
       const v=spot(u,h,1.25),x=v[0]+ox,z=v[2]+oz
       return map.road(x,z).edge>.4&&!map.water(x,z)&&!map.blocked(x,z)&&Math.abs(map.surface(x,z,-Infinity)-h)<.9
      }
      if(setback>=1.25&&clear(l)&&clear(r)&&clear(center)){
       const gable=pitched&&!sheet&&!irregular&&half>1.36
       walls.quad(spot(l,ground+.08),spot(r,ground+.08),spot(r,ground+.08,1.25),spot(l,ground+.08,1.25),curb,half,.65)
       if(gable){
        // Mukhappu. Sloped clay courses above a timber gable with a
        // recessed triangular attic vent and two bargeboards.
        const peak=y+half*.48
        plaster.quad(spot(l,y,1.17),spot(r,y,1.17),spot(center,peak,1.17),spot(center,peak,1.17),timber,half,.44)
        for(const u of [l,r]){
         roofs.quad(spot(u,y,0),spot(u,y,1.25),spot(center,peak,1.25),spot(center,peak,0),roofPaint??white,.53,half*.45)
         plaster.quad(spot(u,y-.06,1.25),spot(center,peak-.06,1.25),spot(center,peak+.06,1.25),spot(u,y+.06,1.25),ivory,half,.05)
        }
        for(let j=0;j<3;j++){
         const v=y+.11+j*half*.1,w=half*(.56-j*.16)
         panel(plaster,center-w,center+w,v,v+.07,black,1.19)
        }
       }else{
        plaster.quad(spot(l,y+.18),spot(r,y+.18),spot(r,y,1.25),spot(l,y,1.25),color,half,.65)
       }
       panel(plaster,l,r,y-.17,y,timber,1.25)
       panel(walls,l,r,ground-1,ground+.08,curb,1.25)
       for(const u of [l+.12,r-.12]){
        const base=spot(u,ground,1.09)
        post(base,0,y-ground,.09,gable?timber:color,plaster)
        panel(plaster,u-.15,u+.15,y-.33,y-.16,ivory,1.21)
        panel(plaster,u-.15,u+.15,ground+.08,ground+.42,timber,1.21)
        if(half<1.55)continue
        // Charupadi seats flank the opening, with slanted backrests.
        const L=u<center?u+.09:center+.72,R=u<center?center-.72:u-.09
        plaster.quad(spot(L,ground+.49,.75),spot(R,ground+.49,.75),spot(R,ground+.49,1.11),spot(L,ground+.49,1.11),timber,.5,.16)
        panel(plaster,L,R,ground+.08,ground+.49,color,1.11)
        panel(plaster,L,R,ground+.86,ground+.95,timber,1.23)
        for(let j=0;j<3;j++){
         const v=L+(R-L)*(.5+j)/3
         plaster.quad(spot(v-.039,ground+.49,1.11),spot(v+.039,ground+.49,1.11),spot(v+.039,ground+.89,1.23),spot(v-.039,ground+.89,1.23),timber,.05,.16)
        }
       }
      }
     }
     if(detailed&&!store&&width>2.5){
      const eave=shop?ground+3.05:top-.23
      const side=T.ShapeUtils.isClockWise(points)?1:-1
      const away=(t:number,y:number):V=>{
       const v=wall(t,y),overhang=Math.min(shop?1.5:.48,setback)
       v[0]-=side*(n.y-m.y)/width*overhang;v[2]+=side*(n.x-m.x)/width*overhang
       return v
      }
      const lip=shop?new T.Color(style()<.5?0x883425:0x1f635e):color
      walls.quad(wall(0,eave+.15),wall(1,eave+.15),away(1,eave),away(0,eave),lip)
      walls.quad(away(0,eave),away(1,eave),away(1,eave-.14),away(0,eave-.14),lip)
     }
    }
    if(pitched){
     const roof=fort?new T.Color(0x968471):roofPaint??new T.Color(special?.kind==='vadakkekara'?0xffe2ce:style()<.5?0xfff5dd:0xc8b8a7)
     const roofBatch=sheet?metal:roofs
     if(skillion){
      // roof:direction is the compass bearing of the downslope, clockwise
      // from north. A single plane joins all boundary vertices and gables.
      const run=points[longest+1].clone().sub(points[longest])
      const az=survey?.azimuth
      const slope=az===undefined?new T.Vector2(-run.y,run.x).normalize():
       new T.Vector2(Math.sin(az*Math.PI/180),-Math.cos(az*Math.PI/180))
      const stations=points.map(v=>v.dot(slope)),low=Math.min(...stations),high=Math.max(...stations)
      const cap=points.map((v,i)=>p(v.x,v.y,top+rise*(high-stations[i])/Math.max(.01,high-low)))
      const start=roofBatch.pos.length/3
      for(let i=0,j=points.length-1;i<points.length;j=i++){
       const a=points[j],b=points[i]
       roofBatch.point(cap[i],(b.x-ox)/2.6,(b.y-oz)/2.6,roof)
       walls.quad(p(a.x,a.y,top),p(b.x,b.y,top),cap[i],cap[j],color,a.distanceTo(b)/3,rise/3)
      }
      for(const ids of T.ShapeUtils.triangulateShape(points.slice(),[]))roofBatch.idx.push(...ids.map(k=>start+k))
      continue
     }
     if(irregular){
      const {vertices,heights,faces,depth}=irregular
      for(const face of faces){
       const first=roofBatch.pos.length/3
       for(const i of face){
        const v=vertices[i]
        roofBatch.point(p(v.x,v.y,top+rise*heights[i]/depth),(v.x-ox)/2.6,(v.y-oz)/2.6,roof)
       }
       roofBatch.idx.push(first,first+1,first+2)
      }
      continue
     }
     const [a,b,c,d]=[0,1,2,3].map(k=>points[(k+longest)%4])
     const center=a.clone().add(b).add(c).add(d).multiplyScalar(.25)
     const ridge=top+rise
     const cap=(v:T.Vector2):V=>p(v.x,v.y,top)
     const peak=(v:T.Vector2):V=>p(v.x,v.y,ridge)
     const taper=f[4]==='gabled'?0:f[4]==='pyramidal'?1:Math.min(1,span/Math.max(.1,a.distanceTo(b)))
     const l=peak(a.clone().lerp(d,.5).lerp(center,taper)),r=taper===1?l:peak(b.clone().lerp(c,.5).lerp(center,taper))
     // Roof courses run parallel to the eave. Project each ridge end
     // separately so the tile pitch stays constant on trapezoids and hips.
     const face=(a:V,b:V,c:V,d:V)=>{
      const dx=b[0]-a[0],dz=b[2]-a[2],width=Math.hypot(dx,dz)||1
      const first=roofBatch.pos.length/3
      for(const v of [a,b,c,d]){
       const t=v[0]-a[0],s=v[2]-a[2]
       roofBatch.point(v,(t*dx+s*dz)/width/2.6,Math.hypot((s*dx-t*dz)/width,v[1]-top)/2.6,roof)
      }
      roofBatch.idx.push(first,first+1,first+2)
      if(c!==d)roofBatch.idx.push(first,first+2,first+3)
     }
     face(cap(a),cap(b),r,l);face(cap(c),cap(d),l,r)
     if(f[4]==='gabled'){
      walls.quad(cap(b),cap(c),r,r,color)
      walls.quad(cap(d),cap(a),l,l,color)
     }else{face(cap(b),cap(c),r,r);face(cap(d),cap(a),l,l)}
     continue
    }
   }
   const target=house?(sheet?metal:observed||roofPaint?plaster:walls):water
   const indices=T.ShapeUtils.triangulateShape(points,paths.slice(1))
   const spill=!house&&map.spillway(f)
   if(spill){
    const vertices=paths.flat()
    for(const ids of indices)spillTriangle(spill,ids.map(k=>vertices[k]),ox,oz,water,rapids)
    continue
   }
   const start=target.pos.length/3
   const roof=roofPaint??new T.Color(style()<.35?0x884931:0x948f81)
   for(const path of paths)for(const v of path)target.point(house?p(v.x,v.y,h+tall):p(v.x,v.y,level),v.x/10,v.y/10,house?roof:f[0]==='o'?ocean:inland)
   for(const idx of indices)target.idx.push(start+idx[0],start+idx[1],start+idx[2])
  }
  // Unsurveyed stream falls use the graded whitewater strip above.
  // Never place a free-standing waterfall at a POI with no waterway.
  yield* rapids.add(group,'cascade')
  for(const [i,row] of lamps.entries())for(const [j,lamp] of row.entries())yield* lamp.add(group,`lamp${i}${j}`)
  yield* signs.add(group,'signs')
  yield* metal.add(group,'steel')
  yield* junctions.resolve(tar,map,ox,oz,(a,b)=>{
   const bank=(v:typeof a)=>{
    const norm=Math.hypot(v.nx,v.nz)||1
    const at=(reach:number,drop:number):V=>{
     const x=v.x+v.nx*reach/norm,z=v.z+v.nz*reach/norm
     return [x,Math.min(v.y,map.surface(x+ox,z+oz,-Infinity))-drop,z]
    }
    const outer=at(v.reach,.095),base=at(v.reach+1.08,.53)
    const bottom:V=[base[0],Math.min(base[1]-2,map.height(base[0]+ox,base[2]+oz)-3),base[2]]
    const top:V=[v.x,v.y,v.z]
    return {top,outer,base,bottom,at}
   }
   const l=bank(a),r=bank(b),meters=Math.hypot(a.x-b.x,a.z-b.z)
   // Shape a shallow V drain in the wide verge itself. Keep the same
   // outer lip and clip to ground so the drain never projects into a lane.
   if(a.reach>=1&&b.reach>=1){
    const innerL=l.at(.43,.046),innerR=r.at(.43,.046)
    const bedL=l.at(.76,.235),bedR=r.at(.76,.235)
    sand.quad(l.top,innerL,innerR,r.top,edgeColor,.14,meters/4)
    sand.quad(innerL,bedL,bedR,innerR,curb,.12,meters/4)
    sand.quad(bedL,l.outer,r.outer,bedR,grey,.12,meters/4)
   }else sand.quad(l.top,l.outer,r.outer,r.top,edgeColor,.32,meters/4)
   sand.quad(l.outer,l.base,r.base,r.outer,curb,.36,meters/5)
   sand.quad(l.base,l.bottom,r.bottom,r.base,curb,.58,meters/5)
  })
  yield* tar.add(group,'asphalt')
  yield* sand.add(group,'gravel')
  yield* glass.add(group,'glazing')
  yield* lines.add(group,'marking')
  yield* roofs.add(group,'roof')
  yield* walls.add(group,'detail')
  yield* plaster.add(group,'plaster')
  yield* water.add(group,'water')
  return group
}

export function* buildTerrain(map:Atlas,ox:number,oz:number,band:typeof bands[number]){
  const group=new Chunk(),ground=new Batch()
  const {size,step,radius}=band,n=size/step
  const parent=parentGrid(map,step*4)
  for(let a=0;a<=n;a++)for(let b=0;b<=n;b++){
   const x=ox+a*step,z=oz+b*step
   const {y,tint,crop,paved,sand}=terrainSample(map,x,z,step)
   const next=step===256?{y,tint}:parent(x,z)
   ground.parent.push(next.tint.r,next.tint.g,next.tint.b,next.y-y)
   ground.crop.push(crop,radius,paved,sand)
   ground.point([a*step,y,b*step],x/11,z/11,tint)
   const k=a*(n+1)+b
   if(a*b)ground.idx.push(k-n-2,k-n-1,k,k-n-2,k,k-1)
   if(b===n&&a%4===3)yield
  }
  // Duplicate the rim below the top surface. The duplicates inherit
  // parent-grid displacement so skirts move with the terrain at LOD changes.
  const stride=n+1
  const rim:number[]=[]
  for(let i=0;i<n;i++)rim.push(i)
  for(let i=0;i<n;i++)rim.push(i*stride+n)
  for(let i=n;i>0;i--)rim.push(n*stride+i)
  for(let i=n;i>0;i--)rim.push(i*stride)
  const lower=stride*stride
  for(const [i,k] of rim.entries()){
   ground.pos.push(ground.pos[k*3],ground.pos[k*3+1]-1,ground.pos[k*3+2])
   for(const [a,width] of [[ground.colors,3],[ground.uv,2],[ground.parent,4],[ground.crop,4]] as const)
    for(let c=0;c<width;c++)a.push(a[k*width+c])
   const next=(i+1)%rim.length
   ground.idx.push(k,rim[next],lower+i,lower+i,rim[next],lower+next)
  }
  const kind=step===4?'terrain':'hillside'
  yield* ground.add(group,kind)
  const normal=group.parts.get(kind)!.getAttribute('normal')
  const height=(a:number,b:number)=>terrainSample(map,ox+a*step,oz+b*step,step).y
  const v=new T.Vector3()
  for(const [i,k] of rim.entries()){
   const a=Math.floor(k/stride),b=k%stride
   v.set(height(a-1,b)-height(a+1,b),2*step,height(a,b-1)-height(a,b+1)).normalize()
   normal.setXYZ(k,v.x,v.y,v.z)
   normal.setXYZ(lower+i,v.x,v.y,v.z)
   if(i%64===63)yield
  }
  return group
}
