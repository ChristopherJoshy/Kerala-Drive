import {vehicleScale} from './vehicleCatalog.ts'
import type {Atlas} from './map.ts'

type Position={x:number,y:number,z:number}
type MovingVehicle=Position&{a:number,speed:number,length?:number,width?:number}

// Guardrails sit 44 cm past the asphalt edge. A pedestrian can step
// across a low bank into open water. Bridges and steep drops stay solid.
export function shoreCrossing(map:Atlas,x:number,z:number,y:number){
 const {edge,s}=map.road(x,z,y)
 if(!s||!(s.road[2]&1)||s.road[2]&12||edge<-.65||edge>2.3||!map.waterArea(x,z))return
 const bank=map.surface(x,z,y),level=map.waterSurface(x,z)
 if(level===undefined||Math.abs(bank-level)>2.5)return
 const t=Math.min(1,Math.max(0,(edge-.47)/1.83))
 const rise=Math.max(0,1-((edge-.44)/1.06)**2)
 return {y:bank+.82*rise+(level-1.56-bank)*t*t*(3-2*t),swimming:t>.8}
}

export const flightTime=.68
export function launch(p:Position&{a:number},blocked:(x:number,z:number,r:number,y:number)=>boolean,ground:(x:number,z:number)=>number,distance=4.32){
 distance=Math.min(8,Math.max(1.5,distance))
 // Snapshot launch coordinates. The carrier can move before landing.
 const {x:sx,y:sy,z:sz,a}=p,dx=Math.sin(a),dz=-Math.cos(a)
 let end={x:sx,z:sz,y:ground(sx,sz)}
 const count=Math.ceil(distance/.24)
 for(let i=1;i<=count;i++){
  const u=i/count,x=sx+distance*u*dx,z=sz+distance*u*dz,y=ground(x,z)
  const clearance=sy+1.39+u*(1-u)*4.905*flightTime**2
  if(!Number.isFinite(y)||blocked(x,z,.31,clearance)||y>clearance)break
  end={x,y,z}
 }
 // More airtime on downhill throws, without shortening the aimed distance.
 const drop=Math.max(0,sy-end.y)
 const duration=Math.sqrt(flightTime**2+drop/4.905)
 const sample=(seconds:number)=>{
  const u=Math.min(1,Math.max(0,seconds/duration))
  return {x:sx+(end.x-sx)*u,z:sz+(end.z-sz)*u,
   y:(sy+1.39)*(1-u)+end.y*u+4.905*duration**2*u*(1-u),a}
 }
 return Object.assign(sample,{duration,drop})
}

export function pedestrianContact(car:MovingVehicle,pedestrian:Position,dt:number){
 const speed=Math.abs(car.speed)
 if(speed<.9||Math.abs(car.y-pedestrian.y)>.95)return
 const x=pedestrian.x-car.x,z=pedestrian.z-car.z
 const reach=(car.length??4.4*vehicleScale)*.5+.29,halfWidth=(car.width??1.82*vehicleScale)*.5+.25
 const sweep=Math.min(.7,speed*Math.max(0,dt))
 if(x*x+z*z>(reach+sweep)**2+halfWidth**2)return
 const s=Math.sin(car.a),c=Math.cos(car.a),dir=Math.sign(car.speed)
 const across=x*c+z*s,along=(x*s-z*c)*dir
 if(Math.abs(across)>halfWidth||along>reach||along< -reach-sweep)return
 const side=across!==0?Math.sign(across):1
 const force=Math.min(2.05,.56+speed*.25)
 return {x:(c*side*.64+s*dir*.28)*force,z:(s*side*.64-c*dir*.28)*force,side,speed}
}
