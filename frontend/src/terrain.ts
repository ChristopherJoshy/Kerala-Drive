import {Color} from 'three/webgpu'
import {Atlas,clamp} from './map.ts'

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
export function paddy(use:string,height:number){
 return use==='i'||use==='a'&&height<35
}

type Sample={y:number,tint:Color}
function landscape(map:Atlas,x:number,z:number,step:number):Sample{
 const h=map.height(x,z),code=map.coverCode(x,z,step>=64)
 // The 16 m mesh also underlies the morph band of the 4 m terrain.
 // Keep the river bed below the same surveyed pools on both meshes.
 if(step===16){
  const level=map.waterSurface(x,z,step)
  if(level!==undefined)return {y:Math.min(h-.28,level-2.4),tint:new Color(0x356769)}
 }
 const forest=code===10,water=code===80
 if((water&&h<4)||(!code&&map.coastDistance(x,z)<0))
  return {y:-3.5,tint:new Color(0x1d5250)}
 const pixel=map.satellite?.sample(x,z,step>=64)
 const shade=forest?0x274829:water?0x356769:code===40?0x799237:code===50?0x796e61:
  code===60?0xa19573:h>650?0x445a34:0x526435
 // Sample the underlying raster at a fixed scale so crags keep their light
 // and dark faces when the mesh resolution changes. Test the horizon along
 // the horizontal direction of the sun to shade sheltered valleys.
 const lightSlope=(map.height(x+48,z+37)-map.height(x-48,z-37))/121
 const horizon=Math.max((map.height(x-115,z-88)-h)/145,(map.height(x-350,z-268)-h)/441)
 const exposure=clamp(.95+lightSlope*.66-Math.max(0,horizon-.24)*.83,.37,1.42)
 const tint=new Color(shade)
 if(pixel&&!water)tint.lerp(new Color(pixel.r,pixel.g,pixel.b),.77)
 tint.multiplyScalar(exposure)
 // No artificial ridges across low-lying polders, beaches or estuaries.
 const crown=forest?7*clamp(((pixel?.ndvi??.7)-.24)/.48,0,1)*clamp((h-4)/22,0,1):0
 return {y:h-.28+crown-(water?1:0),tint}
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
export function terrainSample(map:Atlas,x:number,z:number,step:number){
 if(step>4)return {...landscape(map,x,z,step),crop:0,paved:0,sand:0}
 const {s,edge}=map.road(x,z),bridge=s&&s.road[2]&4
 const bed=map.surface(x,z,-Infinity)
 let y=bed-.17
 // A bridge can cross a ravine or cut into a hillside. Only lower the
 // existing bed where it would intersect the deck. Never raise a riverbed.
 if(s&&edge<(bridge?6:3.25)){
  const mid=map.roadHeight(s,x,z)
  // Retain clearance through the last cells touching a lane. Ease the
  // bank from there, instead of holding it flat until a hard 6 m cutoff.
  const clearance=bridge?.98:.29
  y=Math.min(y,mid-clearance+Math.max(0,edge-2.45)*.33)
 }
 const level=map.waterSurface(x,z,step),wet=level!==undefined,use=map.landuse(x,z)
 if(wet)y=Math.min(y,level-2.4)
 const rice=!wet&&edge>1.2&&paddy(use,bed)
 const tea=use==='t'
 const pixel=map.satellite?.sample(x,z)
 const hardscape=use==='yard'||use==='u'&&(map.coverCode(x,z)===50||map.blocked(x,z))&&(pixel?.ndvi??0)<.45
 const color=use==='e'?0xc6aa77:hardscape?0x77726a:rice?0x819c2e:tea?0x557532:use==='f'?0x37562c:bed>550?0x526531:0x667835
 const tint=new Color(edge<1&&!bridge?0x8e6039:color)
 if(pixel&&edge>1&&!wet&&!hardscape)tint.lerp(new Color(pixel.r,pixel.g,pixel.b),rice||tea?.24:.44)
 if(tea&&edge>2)tint.multiplyScalar(.8+.24*Math.cos(bed*1.28+Math.sin(z/16)))
 if(rice&&edge>2){
  const row=Math.floor((x+z*.24)/43+.5),col=Math.floor((z-x*.24)/68+.5)
  tint.multiplyScalar(.89+.21*Math.sin(row*95.4+col*42.1))
  y-=.15
 }
 // Border vertices must be identical whichever neighbouring tile loads first.
 tint.multiplyScalar(.78+Math.cos(z*.043)*Math.sin(x*.052)*.14+.04*Math.sin(x*13+z*17))
 return {y,tint,crop:rice?1:0,paved:hardscape&&edge>1?1:0,sand:use==='e'?1:0}
}
