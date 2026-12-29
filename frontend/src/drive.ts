export const step=1/120
export type Controls={gas:number,brake:number,turn:number,slide:boolean,boost:boolean}
export type Mode='gt'|'coast'|'time'|'walk'|'bus'|'taxi'|'auto'|'sedan'|'truck'|'suv'|'van'
const limited=(v:number,max:number)=>Math.min(max,Math.max(-max,v))
const damp=(a:number,b:number,rate:number)=>a+(b-a)*(1-Math.exp(-step*rate))
export class Driver {
 x=0;z=0;a=0;y=0
 speed=0;side=0;yaw=0;steer=0;pitch=0;roll=0;weight=0
 rpm=850;gear=1;odo=0;spin=0;manual=false;mode:Mode='gt'
 power:'petrol'|'turbo'|'electric'='petrol'
 boost=0;regen=0;intake=28;rotor=28;tread=35;core=35
 aquaplane=0;compression=0;private bounce=0
 damage=0
 private shiftTime=0
 private reverseDelay=0
 private previousGear=1
 place(x:number,z:number,a:number){
  this.x=x;this.z=z;this.a=a
  this.speed=this.side=this.yaw=this.steer=this.pitch=this.roll=this.weight=0
  this.gear=1;this.rpm=850
  this.previousGear=1;this.reverseDelay=this.shiftTime=this.boost=this.regen=this.compression=this.bounce=this.aquaplane=0
  this.damage=0
 }
 submerge(){
  // Integrate linear + quadratic water resistance with no tyre forces.
  // The exact step can't reverse the car even at high entry speed.
  const retain=Math.exp(-step*1.9)
  const drag=retain/(1+.14*Math.hypot(this.speed,this.side)*(1-retain)/1.9)
  this.speed*=drag;this.side*=drag;this.yaw*=retain
  this.a+=this.yaw*step
  this.x+=(Math.sin(this.a)*this.speed+Math.cos(this.a)*this.side)*step
  this.z+=(-Math.cos(this.a)*this.speed+Math.sin(this.a)*this.side)*step
  this.pitch=damp(this.pitch,-.18,5)
  this.rpm=damp(this.rpm,0,9)
 }
 move(input:Controls,grip:number,grade:number,offroad:boolean,surfaceDrag=0,pool=0,draft=0,bank=0,bump=0){
  const walk=this.mode==='walk',van=this.mode==='coast',v=this.speed,s=Math.abs(v)
  const oldA=this.a
  if(walk){
   this.a+=input.turn*step*2.4
   this.speed=damp(v,(input.gas-input.brake)*(input.boost?6.8:3.2),14)
   this.spin=(this.spin+this.speed*step*4.85)%(2*Math.PI)
   this.side=this.yaw=this.roll=this.pitch=0
  }else{
   // A held pedal must first arrest forward motion. Releasing and pressing
   // again at rest selects reverse immediately, as does starting from rest.
   if(!input.brake)this.reverseDelay=0
   else if(v>0||input.gas||input.slide)this.reverseDelay=.75
   else this.reverseDelay=Math.max(0,this.reverseDelay-step)
   const reverse=input.brake>0&&this.reverseDelay===0
   const electric=this.power==='electric'
   const brake=reverse?0:Math.max(input.brake,v<0?input.gas:0)
   const throttle=reverse?-input.brake:brake||input.slide?0:input.gas
   const top=van?38:this.mode==='time'?54:82
   const range=[0,.23,.36,.51,.67,.84,1.04]
   if(electric)this.gear=1
   else if(!this.manual){
    if(s>range[this.gear]*top*.98&&this.gear<6)this.gear++
    if(this.gear>1&&s<range[this.gear-1]*top*.75)this.gear--
   }
   if(this.previousGear!==this.gear){this.previousGear=this.gear;this.shiftTime=.09}
   this.shiftTime=Math.max(0,this.shiftTime-step)
   const pct=s/((electric?1:range[this.gear])*top)
   this.rpm=damp(this.rpm,electric?Math.min(15500,pct*15500):Math.min(8400,Math.max(850,pct*8200+Math.abs(throttle)*400)),electric?28:12)
   const spool=this.power==='turbo'?Math.max(0,throttle)*Math.min(1,this.rpm/3400):0
   this.boost=damp(this.boost,spool,spool>this.boost?2.8:9)
   this.intake=damp(this.intake,28+this.boost*65,.047+s*.001*(1-draft))
   const torque=electric?11.1*Math.min(1,26/Math.max(1,s)):
    (van?5.6:9.95)*(1-.15*(pct-.52)**2)*(1+this.boost*(.32-.002*(this.intake-28)))/(1+.245*(this.gear-1))
   const clutch=electric?1:1-this.shiftTime*4.6
   const drive=reverse?(s>10?0:-4*input.brake):pct>1?0:throttle*torque*clutch*(input.boost?1.15:1)
   // Regen supplies the first part of pedal braking and fades near rest.
   const demand=brake*(1.25-.25*brake)*14
   this.regen=electric&&v>0?Math.min(1,v*.42)*Math.max(1.95*(1-throttle),Math.min(3.4,demand)):0
   const friction=Math.max(0,demand-this.regen)
   this.rotor+=step*(friction*s*.092-(this.rotor-28)*(.012+.001*s*(1-draft)))
   const fade=limited(Math.max(0,this.rotor-390)/580,.4)
   const heat=Math.abs(this.side)*s*.13+Math.abs(this.weight)*.68+(input.slide?2.3*s:0)
   this.tread+=step*(heat+(this.core-this.tread)*.38+(28-this.tread)*(.043+.8*pool))
   this.core+=step*((this.tread-this.core)*.068+(28-this.core)*.013)
   this.aquaplane=damp(this.aquaplane,pool*limited(Math.max(0,s-17)/15,1),pool>0?29:7)
   const thermal=1-Math.min(.24,Math.max(0,this.tread-94)*.003+Math.max(0,32-this.tread)*.002)
   grip*=thermal*(1-.59*this.aquaplane)*(1+.000044*s*s*Math.max(.4,1-2*Math.abs(this.pitch)))
   const rolling=.24+s*(offroad?.086:.013)+.00052*s*s*(1-.34*draft)+surfaceDrag*Math.min(s*.6,1)
   // Peak straight-line grip is higher than lateral grip on tarmac. Reserve
   // some tyre force for steering under braking. Water still reduces both.
   const brakeLimit=grip*(offroad?9.81:11.65)*(1-.11*Math.abs(input.turn))
   const braking=Math.min(brakeLimit,this.regen+friction*grip*(1-fade)+(input.slide?7.6*grip:0))
   // Leave steering headroom as the driver turns under power. At full
   // throttle the old friction circle left only 20% lateral force in rain.
   const steeringLoad=Math.min(1,s/7)*Math.abs(input.turn)
   const longitudinal=limited(drive,grip*9.81*(1-.25*steeringLoad))
   const acc=longitudinal-grade*8
   const drag=(rolling+braking)*step
   const next=v+acc*step
   this.speed=Math.sign(next)*Math.max(0,Math.abs(next)-drag)
   if(s<.25&&!throttle)this.speed=0
   this.weight=damp(this.weight,(this.speed-v)/step,7)
   const steerLimit=.68/(1+.011*s+.00365*s*s)
   const turn=input.turn*(1.14-.14*Math.abs(input.turn))
   const requested=turn*steerLimit
   const returning=requested*this.steer<0||Math.abs(requested)<Math.abs(this.steer)
   this.steer=damp(this.steer,requested,returning?24:21-5*Math.min(1,s/30))
   // Two-axle bicycle model. Lateral tire force saturates at the grip limit.
   const front=1.19,rear=1.5,low=Math.min(1,s/5)
   const angleF=this.steer*Math.sign(v)-Math.atan2(this.side+front*this.yaw,Math.max(s,3))
   const angleR=-Math.atan2(this.side-rear*this.yaw,Math.max(s,3))
   const load=limited(this.weight*.016,.15)
   // The driven rear axle carries most of the launch torque. A shared
   // friction circle used to starve the front tyres at full throttle.
   const utilisation=braking>0?.94*braking/Math.max(.01,brakeLimit):Math.min(.98,Math.abs(longitudinal)/Math.max(.01,grip*9.81))
   const frontUse=braking>0?utilisation:utilisation*.64
   const rearUse=braking>0?utilisation:utilisation*.8
   const frontGrip=grip*Math.sqrt(1-frontUse**2)
   const rearGrip=grip*Math.sqrt(1-rearUse**2)
   const f=Math.tanh(10.5*angleF)*frontGrip*10.6*(.56-load)
   const r=Math.tanh(12*angleR)*rearGrip*11.4*(.44+load)*(input.slide?.28:1)
   const yaw=limited(this.yaw+((front*f-rear*r)/1.64-this.yaw*(input.slide?.42:1.5))*step,1.7)
   this.yaw=damp(yaw,Math.tan(this.steer)*v/2.69,(1-low)*32)
   this.side=damp(this.side+(f+r-this.yaw*v)*step,0,(1-low)*30+(input.slide?.6:2.95))
   this.a+=this.yaw*step
   const damper=this.bounce>0?12:17
   this.bounce+=((limited(bump,.13)-this.compression)*163-this.bounce*damper)*step
   this.compression+=this.bounce*step
   this.roll=damp(this.roll,limited(this.yaw*v*.006+bank,.19),9)
   this.pitch=damp(this.pitch,Math.atan(grade)+limited(this.weight*.003,.035),13)
   this.spin=(this.spin+this.speed*step/.358)%(2*Math.PI)
   this.odo+=Math.abs(this.speed)*step
  }
  const mid=(oldA+this.a)*.5
  this.x+=(Math.sin(mid)*this.speed+Math.cos(mid)*this.side)*step
  this.z+=(-Math.cos(mid)*this.speed+Math.sin(mid)*this.side)*step
 }
}
