import {clamp} from './map.ts'

// Sample the swept near plane from the driver's roof. The old test began
// 2.6 m behind the car, so a wall closer than that could hide the camera.
export class CameraBoom{
 distance=Infinity
 height=0
 fovBoost=0
 driftSwing=0
 squat=0
 reset(){this.distance=Infinity;this.height=0;this.fovBoost=0;this.driftSwing=0;this.squat=0}
 update(x:number,y:number,z:number,dx:number,dz:number,length:number,rise:number,dt:number,
  surface:(x:number,z:number)=>number,blocked:(x:number,z:number,r:number,y:number)=>boolean){
  const pitch=(rise-1.25)/length
  let available=length,lift=0
  const count=Math.ceil(length/.42)
  for(let i=1;i<=count;i++){
   const t=length*i/count,X=x-dx*t,Z=z-dz*t
   const level=y+1.25+pitch*t
   const clearance=surface(X,Z)+.44-level
   // Raise the boom over shallow slopes, retract in front of tall banks.
   if(clearance>1.15||blocked(X,Z,.34,level+Math.max(0,clearance))){
    available=Math.max(.15,t-.54)
    break
   }
   lift=Math.max(lift,clearance*length/t)
  }
  if(this.distance>available)this.distance=available
  else this.distance+=(available-this.distance)*(1-Math.exp(-dt*5))
  const floor=surface(x-dx*this.distance,z-dz*this.distance)+.48-y
  const desired=Math.max(floor,1.25+(pitch+clamp(lift,0,2)/length)*this.distance)
  this.height=Math.max(desired,this.height+(desired-this.height)*(1-Math.exp(-dt*11)))
  return this.distance
 }
 // Dynamic NFS chase feel: drift yaw swing (shows side profile around corners),
 // speed/nitro FOV kick, and gentle acceleration squat / braking dive.
 feel(dt:number,slipAngle:number,driftRatio:number,weight:number,boosting:boolean,exitTurbo:number){
  const targetSwing=clamp(slipAngle*.46*Math.min(1,driftRatio*1.35),-.30,.30)
  this.driftSwing+=(targetSwing-this.driftSwing)*(1-Math.exp(-dt*(Math.abs(targetSwing)>Math.abs(this.driftSwing)?5.5:4.2)))
  const targetFov=(boosting?11:0)+exitTurbo*4.2+driftRatio*2.4
  this.fovBoost+=(targetFov-this.fovBoost)*(1-Math.exp(-dt*(boosting?7.5:4.8)))
  const targetSquat=clamp(-weight*.014,-.24,.22)
  this.squat+=(targetSquat-this.squat)*(1-Math.exp(-dt*7))
 }
}
export function chaseFov(base:number,speed:number,fovBoost=0){
 return clamp(base+speed*.27+fovBoost,52,92)
}
export function releaseOrbit(value:number,seconds:number){
 const next=value*Math.exp(-seconds*4.8)
 return Math.abs(next)<.001?0:next
}
