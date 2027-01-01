import {Color,type BufferGeometry} from 'three/webgpu'
import {Atlas,clamp,project,roadWidth} from './map.ts'
import {getRoadSpec,smoothEmbankmentFactor} from './roadConstraints.ts'

// Fixed world grids, each four times coarser than the previous one. The
// innermost grid also carries the actual drivable cuts and mapped field edges.
export const bands=[
 {step:4,size:256,radius:320},
 {step:16,size:1024,radius:1280},
 {step:64,size:4096,radius:5120},
 {step:256,size:8192,radius:20480}
]
export function tileDistance(x:number,z:number,ox:number,oz:number,size:number){
 return Math.hypot(x-clamp(x,ox,ox+size),z-clamp(z,oz,oz+size))
}
// Only lower a parent mesh where its finer grid actually exists. This
// includes the corners of diagonal tiles and negative world coordinates.
export function coveredRadius(x:number,z:number,band:typeof bands[number],tiles:ReadonlyMap<string,unknown>){
 const {size,step,radius}=band
 let covered=radius
 for(let i=Math.floor((x-radius)/size);i<=Math.floor((x+radius)/size);i++)
  for(let j=Math.floor((z-radius)/size);j<=Math.floor((z+radius)/size);j++){
   if(tiles.has(step+'_'+i+'_'+j))continue
   covered=Math.min(covered,tileDistance(x,z,i*size,j*size,size))
  }
 return covered
}
export function paddy(use:string,height:number){
 return use==='i'||use==='a'&&height<35
}
// Estimated planting pattern within the mapped crop footprint. Soil,
// irrigation channels and near-field clumps all use these world coordinates.
export const ricePlot={width:43,length:68,skew:.24,row:43/52,stride:68/54}
export function riceMaturity(u:number,v:number){
 const row=Math.floor(u/ricePlot.width+.5),col=Math.floor(v/ricePlot.length+.5)
 return .5+.5*Math.sin(row*95.4+col*42.1)
}

type Sample={y:number,tint:Color}
function landscape(map:Atlas,x:number,z:number,step:number):Sample{
 const h=map.height(x,z),code=map.coverCode(x,z,step>=64)
 // The 16 m mesh also underlies the morph band of the 4 m terrain.
 // Keep the river bed below the same surveyed pools on both meshes.
 if(step===16){
  const level=map.waterSurface(x,z,step)
  if(level!==undefined)return {y:Math.min(h-.28,level-(map.waterArea(x,z)?2.4:.42)),tint:new Color(0x356769)}
 }
 const forest=code===10,water=code===80
 if((water&&h<4)||(!code&&map.coastDistance(x,z)<0))
  return {y:-3.5,tint:new Color(0x1d5250)}
 const pixel=map.satellite?.sample(x,z,step>=64)
 // Distinct pigments for the deeper, blue-green shola canopy, open
 // slopes and sunlit cultivated terraces. Retain the surveyed variation.
 const shade=forest?0x246452:water?0x316e87:code===40?0x98b83b:code===50?0xb9a18f:
  code===60?0xbda173:h>650?0x5f9849:0x739742
 // Sample the underlying raster at a fixed scale so crags keep their light
 // and dark faces when the mesh resolution changes. Test the horizon along
 // the horizontal direction of the sun to shade sheltered valleys.
 const lightSlope=(map.height(x+48,z+37)-map.height(x-48,z-37))/121
 const horizon=Math.max((map.height(x-115,z-88)-h)/145,(map.height(x-350,z-268)-h)/441)
 const exposure=clamp(.95+lightSlope*.66-Math.max(0,horizon-.24)*.83,.37,1.42)
 const tint=new Color(shade)
 if(pixel&&!water)tint.lerp(new Color(pixel.r,pixel.g,pixel.b),code===50?.68:.43)
 tint.multiplyScalar(exposure)
 // Forest colour belongs on the ground, crown height belongs to trees.
 // Mixing treetops into the parent grid raises the ground over distant roads.
 return {y:h-.28-(water?1:0),tint}
}

// Interpolate the same diagonal as the index buffer. Bilinear interpolation
// would leave a gap over non-planar cells on a steep hillside.
export function parentGrid(map:Atlas,step:number){
 const cache=new Map<number,Sample>()
 function vertex(x:number,z:number){
  const id=x*1000000+z
  let value=cache.get(id)
  if(!value){value=landscape(map,x,z,step);cache.set(id,value)}
  return value
 }
 return (x:number,z:number):Sample=>{
  const a=Math.floor(x/step)*step,b=Math.floor(z/step)*step
  const u=(x-a)/step,v=(z-b)/step
  const l=vertex(a,b),r=vertex(a+step,b+step),m=u>v?vertex(a+step,b):vertex(a,b+step)
  const left=1-Math.max(u,v),right=Math.min(u,v),mid=Math.abs(u-v)
  const tint=new Color(l.tint.r*left+r.tint.r*right+m.tint.r*mid,
   l.tint.g*left+r.tint.g*right+m.tint.g*mid,l.tint.b*left+r.tint.b*right+m.tint.b*mid)
  return {y:l.y*left+r.y*right+m.y*mid,tint}
 }
}
// The 16 m grid normally samples the raw DEM. At distance that exposes the
// vertical back of graded ghat roads. Keep a bank under dry, at-grade lanes.
// Run this at handoff for old packed terrain and locally generated terrain.
// Both sides of the LOD transition must use the same triangular interpolation.
export function* supportRoadBanks(map:Atlas,g:BufferGeometry,ox:number,oz:number,band:typeof bands[number]){
 const {step,size}=band
 if(step>16)return
 const n=size/16,stride=n+1,delta=new Float32Array(stride*stride)
 let changed=false
 for(let i=0;i<=n;i++){
  if(i%8===7)yield
  for(let j=0;j<=n;j++){
   const x=ox+i*16,z=oz+j*16,{s,edge}=map.road(x,z)
   if(!s||s.road[2]&12)continue
   const spec=getRoadSpec(s.road[1],s.road[2],s.road[3])
   const outerReach=Math.max(8,spec.embankmentReach)
   if(edge>=outerReach)continue
   const gap=map.roadHeight(s,x,z)-map.height(x,z)
   if(!Number.isFinite(gap)||gap<=.7||map.waterSurface(x,z,16)!==undefined||map.coverCode(x,z)===80)continue
   // C2 quintic Hermite ease eliminates harsh slope creases at the embankment lip and toe.
   const t=smoothEmbankmentFactor(edge,1,outerReach)
   delta[i*stride+j]=(gap-.7)*t
   changed=true
  }
 }
 if(!changed)return
 const p=g.getAttribute('position'),parent=g.getAttribute('parentGrid')
 // Also update duplicated rim vertices and meshes reordered by Meshopt.
 for(let k=0;k<p.count;k++){
  const x=clamp(Math.round(p.getX(k)/step)*step/16,0,n),z=clamp(Math.round(p.getZ(k)/step)*step/16,0,n)
  if(step===16){
   const rise=delta[x*stride+z]
   p.setY(k,p.getY(k)+rise)
   parent.setW(k,parent.getW(k)-rise)
  }else{
   const i=Math.min(n-1,Math.floor(x)),j=Math.min(n-1,Math.floor(z))
   const u=x-i,v=z-j,b=i*stride+j
   const rise=delta[b]*(1-Math.max(u,v))+delta[b+stride+1]*Math.min(u,v)+delta[b+(u>v?stride:1)]*Math.abs(u-v)
   parent.setW(k,parent.getW(k)+rise)
  }
 }
 if(step===16){
  // The packed sphere predates the lift. Normals follow the new surface.
  g.boundingSphere=null;g.boundingBox=null
  g.deleteAttribute('normal');g.computeVertexNormals()
 }
}

export function terrainSample(map:Atlas,x:number,z:number,step:number){
 if(step>4)return {...landscape(map,x,z,step),crop:0,paved:0,sand:0}
 const {s,edge}=map.road(x,z),bridge=s&&s.road[2]&4
 const bed=map.surface(x,z,-Infinity)
 let y=bed-.17
 // A bridge can cross a ravine or cut into a hillside. Only lower the
 // existing bed where it would intersect the deck. Never raise a riverbed.
 // Test all nearby surface road segments (not just the single closest) so
 // acute Y-fork gore wedges and steep inside bends never poke through paving.
 const cutRoad=(seg:NonNullable<typeof s>,e:number,isBridge:boolean)=>{
  const mid=map.roadHeight(seg,x,z)
  const clearance=isBridge?.98:.66-.36*clamp((-e-3)/2.5,0,1)
  if(isBridge){
   y=Math.min(y,mid-clearance+Math.max(0,e-3.4)*.20)
   return
  }
  const slopeFade=1-smoothEmbankmentFactor(e,1.6,6.8)
  const bankLift=Math.max(.48,Math.min(3.5,Math.max(0,bed-mid)))
  y=Math.min(y,mid-clearance+slopeFade*bankLift)
 }
 if(s&&edge<6.8)cutRoad(s,edge,!!bridge)
 const nearbyRoads=map.at?.(x,z)?.roads
 if(nearbyRoads)for(const other of nearbyRoads){
  if(other===s||other.road===s?.road||other.road[4]===s?.road[4]||other.road[2]&12)continue
  const q=project(other,x,z)
  const e=q.d-roadWidth(other.road,other.index,q.t/other.length)*.5
  if(e<6.8)cutRoad(other,e,false)
 }
 const level=map.waterSurface(x,z,step),wet=level!==undefined,use=map.landuse(x,z)
 // A 2 m stream should not punch a lake-sized hole in a 4 m terrain
 // cell. The local gravel banks close the space under narrow channels.
 if(wet)y=Math.min(y,level-(map.waterArea(x,z)?2.4:.42))
 const rice=!wet&&edge>1.2&&paddy(use,bed)
 const tea=use==='t'
 const pixel=map.satellite?.sample(x,z)
 const hardscape=use==='yard'||use==='u'&&(map.coverCode(x,z)===50||map.blocked(x,z))&&(pixel?.ndvi??0)<.45
 const color=use==='e'?0xebc791:hardscape?0x98918e:rice?0x95b742:tea?0x67a537:use==='f'?0x38744a:bed>550?0x78a346:0x8caa48
 const tint=new Color(edge<1&&!bridge?0xbc7045:color)
 if(pixel&&edge>1&&!wet&&!hardscape)tint.lerp(new Color(pixel.r,pixel.g,pixel.b),rice||tea?.18:.34)
 if(tea&&edge>2)tint.multiplyScalar(.8+.24*Math.cos(bed*1.28+Math.sin(z/16)))
 if(rice&&edge>2){
  const maturity=riceMaturity(x+z*ricePlot.skew,z-x*ricePlot.skew)
  tint.lerp(new Color(0xe9bd4e),maturity**3*.74)
  tint.multiplyScalar(.8+.23*maturity)
  // Ease paddy terrace drop gently away from the road verge to avoid a sudden 15 cm wall.
  y-=.15*(1-smoothEmbankmentFactor(edge,2,3.8))
 }
 // Border vertices must be identical whichever neighbouring tile loads first.
 tint.multiplyScalar(.86+Math.cos(z*.043)*Math.sin(x*.052)*.15+.026*Math.sin(x*13+z*17))
 return {y,tint,crop:rice?1:0,paved:hardscape&&edge>1?1:0,sand:use==='e'?1:0}
}
