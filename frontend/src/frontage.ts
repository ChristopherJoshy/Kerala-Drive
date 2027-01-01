import * as T from 'three/webgpu'
import {buildingKind,openShelter,project,type Atlas,type House,type Point as Focus} from './map.ts'
import {landmark} from './landmarkFronts.ts'
import {computeFootprintStats,selectHouseVariant} from './houseVariants.ts'
import type {Chunk} from './worldGeometry.ts'

type Pane={x:number,z:number,lo:number,hi:number,dx:number,dz:number}
type Point=[number,number,number]
const bin=(x:number,z:number)=>Math.floor(x/12)*10000+Math.floor(z/12)
const green=new T.Color(0x42863b),tips=new T.Color(0x98b335)

// Add to an existing concrete batch before its first upload. Both the
// packed archive and the procedural fallback keep their normal format.
function* append(g:T.BufferGeometry,positions:Float32Array,colors:Float32Array,uv:Float32Array){
 const n=g.attributes.position.count,extra=positions.length/3
 const old=g.index!.array,Index=n+extra>65535?Uint32Array:Uint16Array
 const index=new Index(old.length+extra*1.5)
 index.set(old)
 const normal=g.attributes.normal
 const packed=normal instanceof T.InterleavedBufferAttribute
 const normals=packed?new Int16Array((n+extra)*4):new Float32Array((n+extra)*3)
 normals.set(packed?normal.data.array:normal.array)
 const v=new T.Vector3(),u=new T.Vector3(),w=new T.Vector3()
 for(let i=0,j=old.length;i<extra;i+=4){
  if(i%4096===0)yield
  const a=n+i
  index[j++]=a;index[j++]=a+1;index[j++]=a+2
  index[j++]=a;index[j++]=a+2;index[j++]=a+3
  v.fromArray(positions,i*3)
  u.fromArray(positions,i*3+3).sub(v)
  w.fromArray(positions,i*3+9).sub(v)
  u.cross(w).normalize().multiplyScalar(packed?32767:1)
  for(let k=0;k<4;k++)u.toArray(normals,(a+k)*(packed?4:3))
 }
 g.setAttribute('normal',packed?
  new T.InterleavedBufferAttribute(new T.InterleavedBuffer(normals,4),3,0,true):
  new T.BufferAttribute(normals,3))
 for(const [name,values] of [['position',positions],['uv',uv],['color',colors]] as const){
  const a=g.attributes[name],data=new Float32Array(a.array.length+values.length)
  data.set(a.array);data.set(values,a.array.length)
  g.setAttribute(name,new T.BufferAttribute(data,a.itemSize))
  yield
 }
 g.setIndex(new T.BufferAttribute(index,1))
 g.boundingSphere=g.boundingBox=null
}

// Use the measured glazing quads so reveals follow shifted entrances,
// irregular bay widths and the actual number of storeys in either mesh.
// Palette, hood style, planter presence and plinth masonry come from the
// same deterministic houseVariants profile as buildTile.
export function* dressFronts(map:Atlas,key:string,ox:number,oz:number,chunk:Chunk,focus:Focus){
 const glazing=chunk.parts.get('glazing'),g=chunk.parts.get('detail')
 if(!glazing||!g?.index)return
 // Stay within the same splitBlocks partition and cap the added geometry
 // in dense city cells. Give mapped businesses first choice of the budget.
 const count=g.index.count
 const limit=count<54000?53999:count<=270000?270000:Infinity
 const near=Math.max(Math.abs(ox+512-focus.x),Math.abs(oz+512-focus.z))<718
 const budget=Math.min(near?6500:3200,Math.floor((limit-count)/6))
 if(budget<8)return
 const queue:{h:House,shop:boolean,hill:boolean,priority:number}[]=[]
 let tick=0
 for(const h of map.cells.get(key)??[]){
  if(++tick%256===0)yield
  if(h[0]!=='b'||map.buildingSites.has(h)||buildingKind(h)||openShelter(h)||map.parts(h)||landmark(h))continue
  const retail=map.storefront(h)||['commercial','retail','restaurant','shop'].includes(h[3]??'')
  if(!retail&&h[3]&&!['house','apartments','residential','office','hotel','yes'].includes(h[3]))continue
  const [x,z]=h[2],hill=map.height(x,z)>350
  const priority=(x-focus.x)**2+(z-focus.z)**2+(retail?0:hill?8000:35000)
  queue.push({h,shop:!!retail,hill,priority})
 }
 if(!queue.length)return
 queue.sort((a,b)=>a.priority-b.priority)
 const grid=new Map<number,Pane[]>(),p=glazing.attributes.position
 for(let i=0;i+3<p.count;i+=4){
  if(i%4096===0)yield
  const lo=p.getY(i),hi=p.getY(i+2)
  if(hi-lo<.8||hi-lo>2.45||lo!==p.getY(i+1)||hi!==p.getY(i+3))continue
  const dx=p.getX(i+1)-p.getX(i),dz=p.getZ(i+1)-p.getZ(i)
  const x=p.getX(i)+dx*.5,z=p.getZ(i)+dz*.5
  const id=bin(x,z),row=grid.get(id)
  const pane={x,z,lo,hi,dx,dz}
  if(row)row.push(pane)
  else grid.set(id,[pane])
 }
 const positions=new Float32Array(budget*12),colors=new Float32Array(budget*12),uv=new Float32Array(budget*8)
 let used=0
 const quad=(a:Point,b:Point,c:Point,d:Point,col:T.Color,vBase=0)=>{
  const len=(v:Point)=>Math.hypot(v[0]-a[0],v[1]-a[1],v[2]-a[2])/3
  const x=len(b),y=len(d)
  if(x<.001||y<.001||used>=budget)return
  let k=used*12
  positions.set(a,k);positions.set(b,k+3);positions.set(c,k+6);positions.set(d,k+9)
  const v0=vBase/3
  uv.set([0,v0,x,v0,x,v0+y,0,v0+y],used*8)
  for(let i=0;i<4;i++){colors[k++]=col.r;colors[k++]=col.g;colors[k++]=col.b}
  used++
 }
 for(const {h,shop,hill} of queue){
  if(used>=budget)break
  if(++tick%3===0)yield
  const path=h[2],base=map.foundation(h)-.1
  const stats=computeFootprintStats(path,h[8])
  const urban=map.landuse(stats.cx,stats.cz)==='u'
  const coastal=map.coastDistance(stats.cx,stats.cz)<8500
  const tall=h[1]||6.6
  const variant=selectHouseVariant({
   ring:path,
   holes:h[8],
   area:stats.area,
   floors:Math.max(1,Math.round(tall/3.35)),
   height:tall,
   elevation:base,
   urban,
   coastal,
   shop,
   tower:h[3]==='apartments'||h[3]==='hotel'||h[3]==='office',
   useTag:h[3],
   explicitRoofShape:h[4],
   explicitWallColour:!!h[5],
   explicitRoofColour:!!h[6],
  })
  const seed=variant.seed
  const paint=new T.Color(variant.canopyHex)
  const trim=new T.Color(variant.trimHex)
  const plinth=new T.Color(variant.plinthHex)
  const shutter=new T.Color(variant.shutterHex)
  const accent=new T.Color(variant.accentHex)
  const hoodStyle=variant.facade.chajjaStyle
  let area=0
  for(let i=0,j=path.length-2;i<path.length;j=i,i+=2)area+=path[j]*path[i+1]-path[i]*path[j+1]
  const side=area<0?1:-1
  for(let i=0;i<path.length&&used<budget;i+=2){
   const j=(i+2)%path.length,ax=path[i],az=path[i+1],bx=path[j],bz=path[j+1]
   const width=Math.hypot(bx-ax,bz-az)
   if(width<3.2||width>125)continue
   const dx=(bx-ax)/width,dz=(bz-az)/width,nx=-side*dz,nz=side*dx
   const x=(ax+bx)/2,z=(az+bz)/2
   const hillside=hill&&base-map.surface(x+nx,z+nz,-Infinity)>.56
   if(!hillside){
    const s=map.road(x,z,-Infinity).s
    const street=s?project(s,x,z):shop?map.frontage(x,z,36):undefined
    if(!street||nx*(street.x-x)+nz*(street.z-z)<street.d*.38)continue
   }
   const depth=Math.min(shop?1.03:variant.facade.chajjaDepth+.22,map.facadeDepth(ax,az,bx,bz))
   if(depth<.26||map.blocked(x+nx*depth,z+nz*depth))continue
   const panes:{l:number,r:number,lo:number,hi:number}[]=[]
   for(let a=Math.floor((Math.min(ax,bx)-ox-.2)/12);a<=Math.floor((Math.max(ax,bx)-ox+.2)/12);a++)
    for(let b=Math.floor((Math.min(az,bz)-oz-.2)/12);b<=Math.floor((Math.max(az,bz)-oz+.2)/12);b++){
     const row=grid.get(a*10000+b)
     if(!row)continue
     for(const pane of row){
      const u=pane.x+ox-ax,v=pane.z+oz-az,d=nx*u+nz*v
      if(d<.05||d>.115||Math.abs(nx*pane.dx+nz*pane.dz)>.005)continue
      const mid=dx*u+dz*v,half=(dx*pane.dx+dz*pane.dz)*.5
      if(half<.42||mid-half<.12||mid+half>width-.12||pane.lo<base+.52||pane.lo>base+18)continue
      if(shop&&pane.lo<base+2.9)continue
      panes.push({l:mid-half,r:mid+half,lo:pane.lo,hi:pane.hi})
     }
    }
   if(!panes.length&&!hillside)continue
   if(panes.length>12)yield
   const at=(u:number,y:number,d:number):Point=>[ax-ox+dx*u+nx*d,y,az-oz+dz*u+nz*d]
   const band=(l:number,r:number,y:number,h:number,d:number,c:T.Color)=>
    quad(at(l,y,d),at(r,y,d),at(r,y+h,d),at(l,y+h,d),c,y-base)
   const fin=(u:number,y:number,h:number,d:number,c:T.Color)=>
    quad(at(u,y,.01),at(u,y,d),at(u,y+h,d),at(u,y+h,.01),c,y-base)
   const slab=(l:number,r:number,y:number,d:number,fall:number,c:T.Color,thick=.14)=>{
    quad(at(l,y,.01),at(r,y,.01),at(r,y-fall,d),at(l,y-fall,d),c,y-base)
    band(l,r,y-fall-thick,thick,d,c)
   }
   let roof=base
   for(const {l,r,lo,hi} of panes){
    roof=Math.max(roof,hi)
    const a=Math.max(.035,l-.25),b=Math.min(width-.035,r+.25)
    const hood=hi+.25
    if(shop){
     // Keep upper shop sunshades aligned at hi+.25-.062 = hi+.188.
     slab(a,b,hood,depth,.062,paint)
     const stop=lo-.13,reach=depth*.65
     fin(a,stop,hood-stop,reach,trim)
     fin(b,stop,hood-stop,reach,trim)
     slab(a,b,stop+.11,reach,0,paint)
     if(seed%3===0)fin(a+.11,stop,hood-stop,reach*.89,paint)
    }else if(hoodStyle==='flat_modern'){
     slab(a,b,hood,Math.min(depth,.68),0,accent,.13)
     band(a,b,hood-.13,.04,Math.min(depth,.68)+.01,trim)
    }else if(hoodStyle==='deep_box'){
     slab(a,b,hood,depth,.04,trim,.15)
     const stop=lo-.14,reach=depth*.72
     fin(a,stop,hood-stop,reach,accent)
     fin(b,stop,hood-stop,reach,accent)
     slab(a,b,stop+.10,reach,0,trim,.10)
    }else if(hoodStyle==='bracketed_tile'){
     slab(a,b,hood,depth,.20,new T.Color(variant.roofHex),.11)
     for(const u of [a+.10,b-.10])fin(u,hi-.24,.36,depth*.72,shutter)
    }else{
     slab(a,b,hood,depth,.16,plinth)
     for(const u of [a+.09,b-.09])fin(u,hi-.22,.33,depth*.72,trim)
    }
    // Small projecting planter, with individual folded leaves, below
    // the glazing. Leave doors, displays and shop lettering untouched.
    const wantBox=variant.facade.hasFlowerBox||(seed+Math.floor(l*11+lo*7))%4===0
    if(depth>.56&&wantBox&&(seed+Math.floor(l*13+lo*5))%3!==0){
     const mid=(l+r)*.5
     const boxColor=(seed&1)?plinth:accent
     quad(at(mid-.55,lo-.29,.02),at(mid+.55,lo-.29,.02),at(mid+.55,lo-.29,.46),at(mid-.55,lo-.29,.46),trim,lo-base)
     band(mid-.55,mid+.55,lo-.29,.24,.46,boxColor)
     for(const u of [mid-.55,mid+.55])fin(u,lo-.29,.24,.46,trim)
     for(let k=0;k<7;k++){
      const u=mid-.43+k*.14,h=lo+.12+Math.sin(k*4)*.13
      quad(at(u,lo-.12,.27),at(u+.11,lo-.12,.26),at(u+.18,h,.53),at(u+.12,h+.06,.48),k%3?green:tips,lo-base)
     }
    }
   }
   if(shop&&roof>base+3.4){
    const bottom=base+3.04,cap=roof+.36
    for(const u of [.03,width-.23]){
     const d=depth*.73
     band(u,u+.20,bottom,cap-bottom,d,trim)
     fin(u,bottom,cap-bottom,d,paint);fin(u+.20,bottom,cap-bottom,d,paint)
    }
    slab(.02,width-.02,cap,depth*.87,.02,trim)
   }
   if(hillside){
    // Stone courses step down the exposed plinth, using the same road
    // cut as the terrain. Never place a horizontal slab across the slope.
    const steps=Math.ceil(width/3)
    for(let k=0;k<steps;k++){
     const a=k*width/steps,b=(k+1)*width/steps,u=(a+b)/2
     const floor=map.surface(ax+dx*u+nx*.19,az+dz*u+nz*.19,-Infinity)-.38
     if(floor>base-.31)continue
     band(a,b,base-.25,.21,.16,trim)
     band(a,a+.19,floor,base-.25-floor,.15,plinth)
     fin(a,floor,base-.25-floor,.15,plinth)
     fin(a+.19,floor,base-.25-floor,.15,plinth)
     for(let y=base-.9;y>Math.max(floor+.12,base-5);y-=.71)
      band(a+.19,b,y,.069,.04,Math.round(y*2)%2?plinth:trim)
    }
   }
  }
 }
 if(used)yield* append(g,positions.subarray(0,used*12),colors.subarray(0,used*12),uv.subarray(0,used*8))
}
