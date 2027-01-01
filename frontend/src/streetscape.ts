import * as T from 'three/webgpu'
import {attribute,cameraPosition,positionWorld,smoothstep,uniform,vec3,interleavedGradientNoise,screenCoordinate} from 'three/tsl'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {finishes} from './materials.ts'
import {roadWidth,type Road,type Segment,type Atlas} from './map.ts'
import {SpacingRegistry,computeLampOffset,generatePropStations,getRoadSpec,polylineStations} from './roadConstraints.ts'

const wayStations=new WeakMap<Road,number[]>()
function roadStations(road:Road){
 let stations=wayStations.get(road)
 if(!stations){
  stations=polylineStations(road[5])
  wayStations.set(road,stations)
 }
 return stations
}

// Street furniture is inferred from road-class rules, width, land use, and
// continuous arc-length stationing along each mapped way. Tile boundaries
// share identical global stations, and SpacingRegistry prevents overlaps at
// skew junctions, split segments, and dual carriageways.
export function* vergeSites(atlas:Atlas,roads:Set<Segment>,ox:number,oz:number){
 const registry=new SpacingRegistry(16)
 for(const s of roads){
  if(s.road[2]&46||s.road[1]<9||s.length<=0)continue
  const spec=getRoadSpec(s.road[1],s.road[2],s.road[3])
  if(spec.propInterval<=0)continue
  const stations=roadStations(s.road)
  const totalLen=stations[stations.length-1]||s.length
  if(totalLen<9)continue
  const segIndex=s.index>>1
  const startStation=stations[segIndex]??0
  const count=Math.max(1,Math.round(totalLen/spec.propInterval))
  const spacing=totalLen/count
  const sides=([-1,1] as const).map(side=>({
   side,
   // Opposite verges alternate phase cleanly across the whole way.
   items:generatePropStations(startStation,s.length,spacing,spacing*(side>0?0.68:0.32)),
  }))
  const maxItems=Math.max(sides[0].items.length,sides[1].items.length)
  for(let k=0;k<maxItems;k++)for(const {side,items} of sides){
   const item=items[k]
   if(!item)continue
   const t=item.local/s.length
   const along=item.local
   const halfW=roadWidth(s.road,s.index,t)*.5
   const baseGap=Math.abs(computeLampOffset(s.road[1],s.road[2],side))-s.road[1]*.5
   const gap=side*(halfW+baseGap)
   const x=s.x+s.dx*along-s.dz*gap,z=s.z+s.dz*along+s.dx*gap
   if(x<ox||x>=ox+128||z<oz||z>=oz+128||atlas.landuse(x,z)!=='u')continue
   if(atlas.road(x,z).edge<Math.min(2.05,baseGap-.4)||atlas.water(x,z)||atlas.blocked(x,z))continue
   const y=atlas.surface(x,z,-Infinity)
   let clear=true
   for(const a of [-1,1])for(const b of [-1,1]){
    const X=x+a*s.dx*1.32-b*s.dz*.67,Z=z+a*s.dz*1.32+b*s.dx*.67
    if(atlas.road(X,Z).edge<1.45||atlas.blocked(X,Z)||atlas.water(X,Z)||Math.abs(atlas.surface(X,Z,-Infinity)-y)>.25)clear=false
   }
   if(!clear)continue
   const lamp=s.road[1]>=12&&spec.lampEvery>0&&(s.road[4]+(item.seq-1)+(side<0?1:0))%spec.lampEvery===0
   const kind=lamp?'lamp':'planter'
   const radius=lamp?0.67:1.15
   // Check overlap against already placed fixtures (zero-alloc spatial hash).
   if(!registry.canPlace(x,z,radius,kind))continue
   registry.forceInsert(x,z,radius,kind)
   yield {x,z,y,dx:s.dx,dz:s.dz,angle:Math.atan2(-s.dz,s.dx)+(side>0?Math.PI:0),lamp}
  }
 }
}

export const streetLight=uniform(0)
const paint=new T.MeshStandardNodeMaterial({vertexColors:true,roughness:.6,...finishes.paint})
const lens=attribute('color','vec3').r.greaterThan(.93)
paint.emissiveNode=lens.select(vec3(2.4,1.82,1.16).mul(streetLight),vec3(0))
const masonry=new T.MeshStandardNodeMaterial({vertexColors:true,roughness:.91,...finishes.clay})
// Fade well before the shortest grove streaming radius.
const range=positionWorld.xz.sub(cameraPosition.xz).length()
paint.maskNode=masonry.maskNode=interleavedGradientNoise(screenCoordinate.xy).greaterThanEqual(smoothstep(121,154,range))
const fixtures=new Map<boolean,T.BufferGeometry>()
function fixture(lamp:boolean){
 const saved=fixtures.get(lamp)
 if(saved)return saved
 const parts:T.BufferGeometry[]=[]
 function add(g:T.BufferGeometry,colour:number){
  const c=new T.Color(colour),buffer=new Float32Array(g.attributes.position.count*3)
  for(let i=0;i<buffer.length;i+=3)c.toArray(buffer,i)
  g.setAttribute('color',new T.BufferAttribute(buffer,3));parts.push(g)
 }
 const navy=0x273744,ivory=0xe8ddbf
 if(lamp){
  const pole=(r:number,R:number,min:number,max:number,c:number)=>add(new T.CylinderGeometry(R,r,max-min,8).translate(0,(min+max)*.5,0),c)
  pole(.19,.15,-.52,.47,navy)
  pole(.115,.054,.47,6.54,0x48606c)
  pole(.119,.115,.64,.92,ivory)
  pole(.114,.113,1.02,1.13,0xe5a22b)
  for(const y of [5.16,6.22])pole(.105,.102,y,y+.085,0xd8a86c)
  const bracket=new T.CatmullRomCurve3([new T.Vector3(0,6.36,0),new T.Vector3(0,6.87,.33),new T.Vector3(0,7.09,1.12),new T.Vector3(0,7.14,2.2)])
  add(new T.TubeGeometry(bracket,7,.063,6,false),navy)
  add(new T.BoxGeometry(.37,.135,1.11).translate(0,7.1,2.4),navy)
  add(new T.BoxGeometry(.31,.061,.93).translate(0,7.015,2.44),0xfff9e2)
  // A double-sided enamel pennant hanging off the upright.
  for(const y of [3.76,5.13])add(new T.BoxGeometry(.048,.044,1.01).translate(0,y,.49),navy)
  add(new T.BoxGeometry(.034,1.32,.73).translate(0,4.44,.52),0x087c7b)
  for(const y of [3.85,5.04])add(new T.BoxGeometry(.038,.061,.73).translate(0,y,.52),0xeabb61)
  add(new T.BoxGeometry(.043,.41,.41).rotateX(Math.PI/4).translate(0,4.45,.52),ivory)
  add(new T.BoxGeometry(.05,.29,.29).rotateX(Math.PI/4).translate(0,4.45,.52),0xd56338)
 }else{
  add(new T.BoxGeometry(2.15,.58,.85).translate(0,-.05,0),0x824634)
  add(new T.BoxGeometry(2.23,.091,.93).translate(0,.26,0),0xb56042)
  add(new T.BoxGeometry(2.1,.025,.8).translate(0,.31,0),0x342a22)
  add(new T.BoxGeometry(2.165,.052,.864).translate(0,.147,0),0xe0b878)
 }
 const g=mergeGeometries(parts)!
 for(const part of parts)part.dispose()
 g.userData.kind=lamp?'lamp':'planter'
 fixtures.set(lamp,g)
 return g
}

export function streetFurniture(lamp:boolean,matrices:T.Matrix4[]){
 const mesh=new T.InstancedMesh(fixture(lamp),lamp?paint:masonry,matrices.length)
 matrices.forEach((m,i)=>mesh.setMatrixAt(i,m))
 // Reuse the grove's compaction and shadow lists. The material fades at
 // 154 m from the camera, so allow room for the chase camera and lamp arm.
 mesh.userData.radius=180
 mesh.userData.inner=0
 mesh.userData.source={matrices,indices:Uint32Array.from(matrices,(_,i)=>i)}
 mesh.receiveShadow=mesh.castShadow=true
 mesh.name=lamp?'Street lights':'Planters'
 return mesh
}
