import {clamp,project,roadWidth} from './map.ts'
import type {Atlas,Segment} from './map.ts'

// One periodic depression field for the tyres and the material. Samples are
// 25 cm apart. The texture origin stays fixed when the renderer recentres.
export const fieldSize=512
export const period=128
const heights=new Uint8Array(fieldSize*fieldSize)
let seed=51213
for(const [count,weight] of [[18,.39],[38,.33],[85,.19],[201,.09]]){
 const cells=new Float32Array(count*count)
 for(let i=0;i<cells.length;i++){
  seed=(Math.imul(1664525,seed)+1013904223)>>>0
  cells[i]=seed/4294967296
 }
 for(let i=0;i<heights.length;i++){
  const x=(i%fieldSize)*count/fieldSize,z=Math.floor(i/fieldSize)*count/fieldSize
  const a=Math.floor(x),b=Math.floor(z),u=x-a,v=z-b
  const row=(j:number)=>cells[j*count+a]*(1-u)+cells[j*count+(a+1)%count]*u
  heights[i]+=Math.round(weight*254*(row(b)*(1-v)+row((b+1)%count)*v))
 }
}
// Reserve the upper band for small, broken pockets of asphalt. Stamp into
// the existing noise texture so rendering and suspension share one field.
for(let i=0;i<heights.length;i++)heights[i]=Math.min(heights[i],220)
const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)
for(let k=0;k<52;k++){
 const x=Math.floor(random()*fieldSize),z=Math.floor(random()*fieldSize)
 const rx=1.6+random()*1.6,rz=1.9+random()*1.5
 for(let i=-4;i<=4;i++)for(let j=-4;j<=4;j++){
  const n=((z+j)&511)*fieldSize+((x+i)&511)
  const depth=1-((i/rx)**2+(j/rz)**2)*(.77+.5*random())
  if(depth>0)heights[n]=Math.max(heights[n],Math.round(222+33*depth))
 }
}
export const depressions=heights
function sampleField(x:number,z:number){
 const u=x*fieldSize/period,v=z*fieldSize/period,a=Math.floor(u),b=Math.floor(v)
 const at=(i:number,j:number)=>heights[(j&(fieldSize-1))*fieldSize+(i&(fieldSize-1))]
 const row=(j:number)=>at(a,j)*(1-u+a)+at(a+1,j)*(u-a)
 return (row(b)*(1-v+b)+row(b+1)*(v-b))/255
}
export function pitDepth(value:number){
 const t=clamp((value-.885)/.115,0,1)
 return .056*t*t*(3-2*t)
}
export function standingWater(x:number,z:number,amount:number,grade=0){
 return amount<=0?0:poolAt(sampleField(x,z),amount,grade)
}
function poolAt(value:number,amount:number,grade:number){
 const t=clamp((value+.41*amount-.91)/.12,0,1)
 // Hills shed water faster. Match the material's grade falloff.
 const g=clamp((Math.abs(grade)-.018)/.078,0,1)
 return t*t*(3-2*t)*Math.min(1,amount*3)*(1-.88*g*g*(3-2*g))
}
export function traction(off:boolean,dirt:boolean,use:string,wet:number,pool:number){
 const soft=off&&['i','a','e','f'].includes(use)
 const mud=(soft?1:off?.65:dirt?.5:0)*wet
 const base=soft?.6:off?.69:dirt?.81:1.04
 const grip=base*(1-.18*wet-.28*mud-.14*pool)
 const drag=(soft?1.1:off?.74:dirt?.39:0)+mud*1.48+pool*.52
 return {grip,drag}
}

export type TyrePatch={
 height:number
 centre:number
 grade:number
 bank:number
 bump:number
 pool:number
 front:number
 rear:number
 halfTrack:number
 wheels:[number,number,number,number]
 pits?:[number,number,number,number]
 frontGrip?:number
 rearGrip?:number
}
export function wheelRoadContact(road:Segment,p:{x:number,z:number,a:number},wheelbase:number,halfTrack:number,front=wheelbase*.48){
 const sn=Math.sin(p.a),cs=Math.cos(p.a)
 const coverage=(axle:number)=>{
  let share=0
  for(const side of [-halfTrack,halfTrack]){
   const hit=project(road,p.x+axle*sn+side*cs,p.z-axle*cs+side*sn)
   const edge=hit.d-roadWidth(road.road,road.index,hit.t/road.length)*.5
   share+=clamp(.5-edge/.6,0,1)
  }
  return share*.5
 }
 return {front:coverage(front),rear:coverage(front-wheelbase)}
}
// Sample the actual travelled level under each wheel, including on flyovers.
// Use the same periodic surface depression field as the asphalt shader.
export function wheelContact(map:Pick<Atlas,'surface'>,p:{x:number,y:number,z:number,a:number},rain:number,dirt:boolean,wheelbase=2.69,halfTrack=.81,front=wheelbase*.48):TyrePatch{
 const sn=Math.sin(p.a),cs=Math.cos(p.a)
 const rear=wheelbase-front,centre=map.surface(p.x,p.z,p.y)
 const wheels:TyrePatch['wheels']=[0,0,0,0]
 let pits:TyrePatch['pits']
 let water=0,i=0
 // Keep sub-wheel noise broad enough to be resolved at motorway speeds.
 // Wheelbase spans the mapped grade itself and cannot lift a car to an
 // adjacent deck above it.
 for(const axle of [front,-rear])for(const side of [-halfTrack,halfTrack]){
  const x=p.x+axle*sn+side*cs,z=p.z-axle*cs+side*sn
  const surface=map.surface(x,z,p.y)
  const roughness=(dirt?.022:.004)*(Math.sin(x*1.45+z*.78)+.4*Math.sin(x*4.6-z*3.2))
  const sample=rain||!dirt?sampleField(x,z):0
  const depth=dirt?0:pitDepth(sample)
  if(depth>0)(pits??=[0,0,0,0])[i]=depth
  wheels[i++]=centre+clamp(surface-centre,-2.5,2.5)+roughness-depth
  if(rain)water+=poolAt(sample,rain,0)
 }
 const [fl,fr,rl,rr]=wheels
 const fore=(fl+fr)*.5,aft=(rl+rr)*.5
 const height=(fore*rear+aft*front)/wheelbase
 const grade=clamp((fore-aft)/wheelbase,-.90,.90)
 const cross=clamp((fr-fl+rr-rl)/(4*halfTrack),-.90,.90)
 const slope=Math.hypot(grade,cross)
 const drain=clamp((slope-.018)/.078,0,1)
 return {height,centre,bank:Math.atan(cross),grade,bump:height-centre,front,rear,halfTrack,wheels,pits,
  pool:water*.25*(1-.88*drain*drain*(3-2*drain))}
}

export function slipstream(p:{x:number,z:number,a:number,speed:number,y?:number},cars:{id:string,x:number,z:number,a:number,velocity:number,y?:number}[]){
 if(p.speed<10)return 0
 let strength=0
 const sn=Math.sin(p.a),cs=Math.cos(p.a)
 for(const c of cars){
  if(c.velocity<6||Math.cos(p.a-c.a)<.93||p.y!==undefined&&c.y!==undefined&&Math.abs(p.y-c.y)>2.2)continue
  const dx=c.x-p.x,dz=c.z-p.z,d=sn*dx-cs*dz
  if(d<3||d>48)continue
  const alignment=Math.max(0,1-Math.abs(dx*cs+dz*sn)/(1.6+d*.055))
  strength=Math.max(strength,alignment*(1-d/48)*(c.id==='truck'||c.id==='bus'?1:.46))
 }
 return strength
}
