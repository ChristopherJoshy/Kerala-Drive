import * as T from 'three/webgpu'
import {Assembly,type Vec} from './vehicleSurfaces.ts'
import {finishes} from './materials.ts'

const reflector=new T.MeshStandardMaterial({
 color:0xa4bad1,metalness:.88,roughness:.075,roughnessMap:finishes.glass.roughnessMap,envMapIntensity:1.22
})

type Kind='mirror_left'|'mirror_right'|'mirror_rear'
const oval=[[-.48,-.18],[-.41,-.38],[-.16,-.48],[.31,-.43],[.49,-.23],[.49,.21],[.29,.44],[-.15,.47],[-.40,.32],[-.50,.10]]
const interior=[[-.50,-.23],[-.44,-.44],[-.27,-.49],[.34,-.49],[.47,-.36],[.50,-.17],[.48,.28],[.38,.45],[-.35,.48],[-.47,.36]]

function shellProfile(shape:number[][],w:number,h:number,depth:number,taper:number){
 return [
  ...shape.map(([x,y])=>[x*w*taper,y*h*taper,-depth] as Vec),
  ...shape.map(([x,y])=>[x*w,y*h,-depth*.15] as Vec),
  ...shape.map(([x,y])=>[x*w*.954,y*h*.927,0] as Vec)
 ]
}

function bezel(kind:Kind,w:number,h:number,depth:number,tint:T.ColorRepresentation){
 const central=kind==='mirror_rear'
 const curve=central?interior:oval
 const silhouette=curve.map(([x,y])=>[kind==='mirror_left'?-x:x,y])
 if(kind==='mirror_left')silhouette.reverse()
 const n=curve.length
 const points=shellProfile(silhouette,w,h,depth,central?.85:.66)
 const assembly=new Assembly(),unit=new T.Group()
 for(let i=0;i<n;i++){
  const j=(i+1)%n
  const outward:Vec=[points[n+i][0]+points[n+j][0],points[n+i][1]+points[n+j][1],0]
  assembly.panel(central?'rubber':'paint',tint,[points[i],points[j],points[n+j],points[n+i]],outward)
  assembly.panel('rubber',0x232630,[points[n+i],points[n+j],points[n*2+j],points[n*2+i]],outward)
  const lip=(i:number):Vec=>[silhouette[i][0]*w*.896,silhouette[i][1]*h*.85,0]
  assembly.panel('rubber',0x232630,[points[2*n+i],points[2*n+j],lip(j),lip(i)],[0,0,1])
 }
 assembly.panel(central?'rubber':'paint',tint,points.slice(0,n),[0,0,-1])
 assembly.mount(unit,false)
 const positions:number[]=[0,0,.002],uv:number[]=[.5,.5],indices:number[]=[]
 for(let i=0;i<n;i++){
  const [x,y]=silhouette[i]
  positions.push(x*w*.90,y*h*.855,.002)
  uv.push(x+.5,y+.5)
  indices.push(0,i+1,(i+1)%n+1)
 }
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
 geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 geometry.setIndex(indices);geometry.computeVertexNormals()
 const mirror=new T.Mesh(geometry,reflector)
 mirror.name=kind
 mirror.userData={width:w*.90,height:h*.855}
 unit.add(mirror)
 return unit
}

export function placeMirror(where:T.Group,kind:Kind,position:Vec,w:number,h:number,depth:number,tint:T.ColorRepresentation,
 yaw=0,pitch=0){
 // Double glass and housing in-plane together. Keep the mounting depth and UV crop.
 const mirror=bezel(kind,w*2,h*2,depth,tint)
 mirror.position.set(...position);mirror.rotation.set(pitch,yaw,0,'YXZ')
 where.add(mirror)
}
