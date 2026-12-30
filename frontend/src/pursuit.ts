import {clamp,dist,project,roadWidth,type Atlas,type Point} from './map.ts'
import type {Driver} from './drive.ts'

type TrailPoint=Point&{y:number}
export const pursuitSlots=['lead','backup','support'] as const
export function pursuitRange(p:TrailPoint,q:TrailPoint){return Math.hypot(p.x-q.x,p.z-q.z,p.y-q.y)}
export function dispatch(atlas:Atlas,driver:Driver,slot=0,active:Pursuit[]=[]){
 const {x,z,a,y}=driver
 for(const behind of slot===0?[47,60,37,78,27]:slot===1?[88,72,108,60]:[112,105,90,75]){
  const X=x-Math.sin(a)*behind,Z=z+Math.cos(a)*behind
  const road=atlas.road(X,Z,y).s
  if(!road||road.road[2]&40||road.road[1]<4)continue
  const point=project(road,X,Z)
  const options=slot===0?[0,-.22,.22]:slot===1?[-.24,0,.24]:[.24,0,-.24]
  const width=roadWidth(road.road,road.index,point.t/road.length)
  for(const fraction of options){
   const spawn={x:point.x-road.dz*width*fraction,z:point.z+road.dx*width*fraction,y:0}
   spawn.y=atlas.surface(spawn.x,spawn.z,y)
   const flatDist=dist(spawn,driver)
   if(Math.abs(spawn.y-y)>12||flatDist<(slot===0?25:38)||flatDist>(slot===0?80:122)
    ||atlas.blocked(spawn.x,spawn.z)||atlas.water(spawn.x,spawn.z)
    ||active.some(unit=>pursuitRange(unit,spawn)<16))continue
   return new Pursuit(spawn,driver,slot)
  }
 }
}

// Follow a spatial trail through the same turns and underpasses the player took.
// A stopped suspect is boxed in instead of being rammed through the checkpoint.
export class Pursuit{
 id='police'
 x:number;y:number;z:number;a:number
 readonly slot:number
 velocity=0;spin=0;steer=0;stopped=0;slideX=0;slideZ=0
 private trail:TrailPoint[]=[]
 private jam=0
 constructor(start:TrailPoint,target:TrailPoint,slot=0){
  this.x=start.x;this.y=start.y;this.z=start.z
  this.slot=slot
  this.a=Math.atan2(target.x-start.x,start.z-target.z)
 }
 advance(target:TrailPoint&{speed:number,a?:number},dt:number,ground:(x:number,z:number,y:number)=>number,
  blocked:(x:number,z:number,r:number,y:number)=>boolean,all:readonly Pursuit[]=[],receding=false){
  const range=pursuitRange(this,target)
  const last=this.trail.at(-1)
  if(!last||dist(last,target)>=3)this.trail.push({x:target.x,z:target.z,y:target.y})
  if(this.trail.length>180)this.trail.shift()
  const look=clamp(this.velocity*.31,4,13)
  while(this.trail.length>1&&dist(this.trail[0],this)<look)this.trail.shift()
  const aim=this.trail.length===1||range<13&&Math.abs(target.y-this.y)<2.5?target:this.trail[0]
  const desired=Math.atan2(aim.x-this.x,this.z-aim.z)
  const turn=Math.atan2(Math.sin(desired-this.a),Math.cos(desired-this.a))
  const pace=[38,43,46][this.slot]??38
  const lateralGap=range<19&&target.a!==undefined&&this.slot!==0?this.slot*.27:0
  const goal=Math.min(receding?16:pace,8+Math.abs(target.speed)*.94+range*.075,
   Math.max(0,range-5.3-lateralGap)*1.65,36/(.6+Math.abs(turn)*3))
  this.velocity=Math.max(0,this.velocity+clamp(goal-this.velocity,-17*dt,8.8*dt))
  this.steer=clamp(turn,-.56,.56)
  const rate=clamp(4-this.velocity*.128,1.1,3.1)
  this.a+=clamp(turn,-rate*dt,rate*dt)
  const step=Math.min(this.velocity*dt,Math.max(0,range-5.25))
  const signs=this.jam>.32?[0,this.slot%2?-1:1,this.slot%2?1:-1]:[0]
  let moved=false
  for(const side of signs){
   const h=this.a+side*Math.min(1.2,.32+this.jam*.45)
   const x=this.x+Math.sin(h)*step,z=this.z-Math.cos(h)*step,y=ground(x,z,this.y)
   if(blocked(x,z,1,y)||Math.abs(this.y-y)>=2.5||
    all.some(unit=>unit!==this&&Math.abs(unit.y-y)<2.7&&(unit.x-x)**2+(unit.z-z)**2<25))continue
   this.x=x;this.z=z;this.y=y;this.spin=(this.spin+step/.41)%(2*Math.PI)
   this.a=h;this.jam=0;moved=true;break
  }
  if(!moved){this.velocity*=Math.max(0,1-dt*12);this.jam+=dt}
  this.stopped=range<8&&Math.abs(target.y-this.y)<2.9&&Math.abs(target.speed)<2?this.stopped+dt:0
 }
}
