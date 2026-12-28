import {clamp} from './map.ts'
import type {Atlas} from './map.ts'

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
export const depressions=heights
export function standingWater(x:number,z:number,amount:number,grade=0){
 if(amount<=0)return 0
 const u=x*fieldSize/period,v=z*fieldSize/period,a=Math.floor(u),b=Math.floor(v)
 const at=(i:number,j:number)=>heights[(j&(fieldSize-1))*fieldSize+(i&(fieldSize-1))]
 const row=(j:number)=>at(a,j)*(1-u+a)+at(a+1,j)*(u-a)
 const value=(row(b)*(1-v+b)+row(b+1)*(v-b))/255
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

// Sample the actual travelled level under each wheel, including on flyovers.
// Use the same periodic surface depression field as the asphalt shader.
export function wheelContact(map:Atlas,p:{x:number,y:number,z:number,a:number},rain:number,dirt:boolean){
 const sn=Math.sin(p.a),cs=Math.cos(p.a)
 let water=0,bank=0,rise=0,h=0
 for(const axle of [-1,1])for(const side of [-1,1]){
  const x=p.x+1.345*axle*sn+.81*side*cs,z=p.z-1.345*axle*cs+.81*side*sn
  const depth=map.surface(x,z,p.y)-p.y
  const roughness=(dirt?.021:.0035)*(Math.sin(x*5.6+z*8.2)+Math.sin(x*13.7-z*7.2))
  const y=clamp(depth,-.32,.32)+roughness
  h+=y;bank+=side*y;rise+=axle*y
  if(rain)water+=standingWater(x,z,rain)
 }
 const slope=Math.hypot(rise/5.38,bank/3.24)
 const drain=clamp((slope-.018)/.078,0,1)
 return {bank:Math.atan(bank/3.24),grade:rise/5.38,bump:h*.25,pool:water*.25*(1-.88*drain*drain*(3-2*drain))}
}

export function slipstream(p:{x:number,z:number,a:number,speed:number},cars:{id:string,x:number,z:number,a:number,velocity:number}[]){
 if(p.speed<10)return 0
 let strength=0
 const sn=Math.sin(p.a),cs=Math.cos(p.a)
 for(const c of cars){
  if(c.velocity<6||Math.cos(p.a-c.a)<.93)continue
  const dx=c.x-p.x,dz=c.z-p.z,d=sn*dx-cs*dz
  if(d<3||d>48)continue
  const alignment=Math.max(0,1-Math.abs(dx*cs+dz*sn)/(1.6+d*.055))
  strength=Math.max(strength,alignment*(1-d/48)*(c.id==='truck'||c.id==='bus'?1:.46))
 }
 return strength
}
