import {vehicleScale} from './vehicleCatalog.ts'

type Position={x:number,y:number,z:number}
type MovingVehicle=Position&{a:number,speed:number,length?:number,width?:number}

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
