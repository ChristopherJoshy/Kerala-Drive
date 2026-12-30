import {selectedCar,regional,type PlayerCarId} from './vehicleCatalog.ts'
import type {TyrePatch} from './surface.ts'

export const step=1/120
export type Controls={gas:number,brake:number,turn:number,slide:boolean,boost:boolean}
export type Mode=PlayerCarId|'gt'|'coast'|'time'|'walk'|'bus'|'taxi'|'auto'|'sedan'|'truck'|'suv'|'van'
const limited=(v:number,max:number)=>Math.min(max,Math.max(-max,v))
const damp=(a:number,b:number,rate:number)=>a+(b-a)*(1-Math.exp(-step*rate))
const ease=(a:number,b:number,v:number)=>Math.min(1,Math.max(0,(v-a)/(b-a)))
const gravity=9.81
// Relative game tuning. Steering is rack response and lock, not a yaw assist.
// The two grip columns scale both axles, including the ABS slip threshold force.
type Tune={steering:number,road:number,loose:number,roll:number}
const tunes:Record<Exclude<PlayerCarId,(typeof regional)[number]['id']>|'bus',Tune>={
 sundown: {steering:1.06,road:1.06,loose:1.14,roll:.94},
 lagoon:  {steering:1.12,road:1.08,loose:1,   roll:.85},
 kaveri:  {steering:1.01,road:1.08,loose:1,   roll:.90},
 monsoon: {steering:1.02,road:1.01,loose:1.24,roll:1.17},
 scarlet: {steering:1.10,road:1.13,loose:.96, roll:.69},
 pepper:  {steering:1.10,road:1.01,loose:1.09,roll:1.13},
 coconut: {steering:.95, road:1,   loose:1.05,roll:1.2},
 backwater:{steering:.98,road:1.02,loose:1.01,roll:1.15},
 neelam:  {steering:1.04,road:1.07,loose:1.02,roll:.90},
 firefly: {steering:1.09,road:1.09,loose:1,   roll:.81},
 thumba:  {steering:1.13,road:1.03,loose:1.03,roll:1},
 ponmudi: {steering:1.03,road:1.06,loose:1.11,roll:.95},
 periyar: {steering:.99, road:1.02,loose:1.21,roll:1.12},
 anila:   {steering:1.10,road:1.11,loose:.98, roll:.76},
 kadal:   {steering:1.04,road:1.10,loose:1.01,roll:.84},
 nilgiri: {steering:1.12,road:1.16,loose:.94, roll:.58},
 bus:     {steering:.94, road:.96, loose:.98, roll:1.32},
}
const regionalTunes=new Map(regional.map(v=>[v.id,{
 steering:2.61/v.base,road:1.09-.1*(v.height-1.4),loose:v.body==='trail'?1.24:1.04,roll:v.height/v.width*1.07
}]))
function tyreForce(angle:number,stiffness:number){
 const slip=Math.abs(angle)
 return Math.tanh(stiffness*angle)*(1-.28*ease(.14,.58,slip))
}
// The bicycle model has two rolling speeds. Track the tread speed deficit
// of each axle independently so a rear wheel on gravel can release its
// brake while the front still grips. Pressure is in equivalent m/s².
class AxleBrake {
 slip=0
 pressure=0
 releasing=false
 reset(){this.slip=this.pressure=0;this.releasing=false}
 apply(speed:number,demand:number,capacity:number){
  if(!demand||capacity<=0||speed<1.8){
   this.reset()
   return Math.min(demand,capacity)
  }
  // Four short wheel steps resolve the tyre spring even near walking
  // pace. The tyre force peaks at 12% slip then falls towards lockup.
  let force=0
  const dt=step/4
  for(let i=0;i<4;i++){
   if(this.slip>.145)this.releasing=true
   else if(this.slip<.097)this.releasing=false
   // A pedal lift can drop the request straight to regenerative braking.
   // Don't retain hydraulic pressure above the new command during release.
   if(this.releasing)this.pressure=Math.min(demand,Math.max(0,Math.min(this.pressure,capacity)-dt*68))
   else this.pressure=Math.min(demand,this.pressure+dt*340)
   const reaction=capacity*Math.min(1,this.slip/.12)*(1-.31*ease(.16,1,this.slip))
   // Effective wheel inertia divided by tyre radius squared and axle mass.
   this.slip=Math.max(0,Math.min(1,this.slip+(this.pressure-reaction)*dt/(.055*speed)))
   force+=reaction*.25
  }
  return force
 }
}
export class Driver {
 x=0;z=0;a=0;y=0
 speed=0;side=0;yaw=0;steer=0;pitch=0;roll=0;weight=0
 rpm=850;gear=1;odo=0;spin=0;manual=false;mode:Mode='gt'
 power:'petrol'|'turbo'|'electric'='petrol'
 boost=0;regen=0;intake=28;rotor=28;tread=35;core=35
 aquaplane=0;compression=0;normalLoad=1;grounded=true;verticalSpeed=0
 wheelTravel:[number,number,number,number]=[0,0,0,0]
 tyreRadius=.358
 roadOffset=0;roadPitch=0;roadRoll=0
 private supportHeight?:number
 private supportSpeed=0
 private pitchSpeed=0
 private rollSpeed=0
 private frontSlip=0
 private rearSlip=0
 private frontBrake=new AxleBrake()
 private rearBrake=new AxleBrake()
 private absTime=0
 get absActive(){return this.absTime>0}
 get brakeSlip(){return (this.frontBrake.slip+this.rearBrake.slip)*.5}
 damage=0
 swimming=false
 private pitPeak=[0,0,0,0]
 roadHit=0
 hitSide=0
 hitRear=false
 private shiftTime=0
 private reverseDelay=0
 private previousGear=1
 place(x:number,z:number,a:number){
  this.x=x;this.z=z;this.a=a
  this.speed=this.side=this.yaw=this.steer=this.pitch=this.roll=this.weight=0
  this.gear=1;this.rpm=850
  this.previousGear=1;this.reverseDelay=this.shiftTime=this.boost=this.regen=this.compression=this.aquaplane=0
  this.supportHeight=undefined
  this.frontBrake.reset();this.rearBrake.reset();this.absTime=0
  this.roadOffset=this.roadPitch=this.roadRoll=0
  this.supportSpeed=this.verticalSpeed=this.pitchSpeed=this.rollSpeed=this.frontSlip=this.rearSlip=0
  this.wheelTravel.fill(0);this.normalLoad=1;this.grounded=true
  this.pitPeak.fill(0);this.roadHit=0
  this.swimming=false
 }
 jump(){
  if(this.mode!=='walk'||!this.grounded||this.swimming)return false
  this.grounded=false;this.verticalSpeed=4.2
  return true
 }
 // Walking uses the same vertical state as the suspension, but steps and
 // shore transitions follow the ground directly. Only unsupported drops
 // accumulate enough vertical speed to trigger a hard landing.
 walkFloor(floor:number,shore=false){
  if(this.swimming||(this.grounded&&(shore||floor>=this.y-.42))){
   this.y=floor;this.grounded=true;this.verticalSpeed=0
   return 0
  }
  this.grounded=false
  this.verticalSpeed=Math.max(-53,this.verticalSpeed-9.81*step)
  this.y+=this.verticalSpeed*step
  if(this.y>floor)return 0
  const impact=-this.verticalSpeed
  this.verticalSpeed=0;this.grounded=true;this.y=floor
  return impact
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
 private ride(contact:TyrePatch,heavy:boolean){
  const {centre,front,rear,halfTrack,wheels}=contact
  // The average axle plane drives the springs. Underbody clearance
  // constrains the center only after tyre travel has been exhausted.
  const rest=Math.max(contact.height,centre-.11)
  if(this.supportHeight===undefined){
   this.supportHeight=rest
   this.y=Math.max(this.y,centre-.07)
   this.pitch=Math.atan(contact.grade);this.roll=contact.bank
  }
  const delta=rest-this.supportHeight
  this.supportHeight=rest
  this.supportSpeed=damp(this.supportSpeed,limited(delta/step,15),19)
  const travel=rest-this.y
  const spring=heavy?102:158,damper=heavy?13:16
  const droop=heavy?.33:.25
  const force=travel < -droop?0:Math.min(32,Math.max(0,gravity+spring*travel+damper*(this.supportSpeed-this.verticalSpeed)))
  const previous=this.verticalSpeed
  const next=previous+(force-gravity)*step
  this.verticalSpeed=Math.max(-43,Math.min(force>0?12:7,next))
  this.y+=(previous+this.verticalSpeed)*.5*step
  const floor=Math.max(centre-.115,rest-.22)
  if(this.y<floor){
   this.y=floor
   this.verticalSpeed=Math.max(this.verticalSpeed,Math.min(3,this.supportSpeed))
  }
  this.grounded=force>gravity*.07
  this.normalLoad=damp(this.normalLoad,Math.min(1.48,force/gravity),force?23:38)
  this.compression=damp(this.compression,limited((force-gravity)*-.0026,.04),15)
  this.roadPitch=Math.atan(contact.grade)
  this.roadRoll=Math.atan(Math.tan(contact.bank)*Math.cos(this.roadPitch))
  // Resolve the patch along the strut axis. The contact sample is taken
  // before advancing the chassis, so carry its plane through the step.
  const rise=step*(contact.grade*this.speed+Math.tan(contact.bank)*this.side)
  const body=this.y+this.compression
  this.roadOffset=centre+rise-body
  const p=Math.sin(this.pitch),c=Math.cos(this.pitch)
  const r=Math.sin(this.roll)*c,up=c*Math.cos(this.roll)
  for(let i=0;i<4;i++){
   const height=body+(i<2?front:-rear)*p+(i%2?halfTrack:-halfTrack)*r
   this.wheelTravel[i]=damp(this.wheelTravel[i],limited((wheels[i]+rise-height)/up,.21),48)
   // The drop is already in the wheel height. The sharp lip compresses
   // the tyre on the way out, transmitting an impulse at this corner.
   // Latch until clear so a rough floor cannot retrigger while parked.
   const depth=contact.pits?.[i]??0,peak=this.pitPeak[i]
   if(peak>.006&&depth<peak*.62&&this.grounded){
    const energy=Math.min(1,Math.max(0,(Math.abs(this.speed)-.65)/14))*peak/.056
    const kick=energy*(heavy?.57:1)
    const side=i%2?1:-1
    this.verticalSpeed+=.37*kick
    this.pitchSpeed+=(i<2?.16:-.16)*kick
    this.rollSpeed+=side*.31*kick
    if(energy>this.roadHit){
     this.roadHit=energy;this.hitSide=side;this.hitRear=i>=2
    }
    this.pitPeak[i]=depth>0?-1:0
   }else this.pitPeak[i]=depth<=0?0:peak<0?-1:Math.max(peak,depth)
  }
 }
 move(input:Controls,grip:number,grade:number,offroad:boolean,surfaceDrag=0,pool=0,draft=0,bank=0,bump=0,contact?:TyrePatch,loose=offroad){
  this.roadHit=0
  const walk=this.mode==='walk',van=this.mode==='coast'||this.mode==='coconut'||this.mode==='bus',v=this.speed,s=Math.abs(v)
  const oldA=this.a,oldSide=this.side
  if(walk){
   const pace=this.swimming?(input.boost?2.85:1.82):(input.boost?6.8:3.2)
   const forward=input.gas-input.brake,stride=pace/Math.max(1,Math.hypot(forward,input.turn)),rate=this.swimming?4.8:14
   this.speed=damp(v,forward*stride,rate)
   this.side=damp(this.side,input.turn*stride,rate)
   const travel=Math.hypot(this.speed,this.side)
   this.spin=(this.spin+(this.speed<0?-1:1)*travel*step*(4.35-1.94*Math.min(1,travel/6.8)))%(2*Math.PI)
   this.yaw=this.roll=this.pitch=0
   this.normalLoad=1
  }else{
   if(contact)this.ride(contact,van)
   // A held pedal must first arrest forward motion. Releasing and pressing
   // again at rest selects reverse immediately, as does starting from rest.
   if(!input.brake)this.reverseDelay=0
   else if(v>0||input.gas||input.slide)this.reverseDelay=.75
   else this.reverseDelay=Math.max(0,this.reverseDelay-step)
   const reverse=input.brake>0&&this.reverseDelay===0
   const electric=this.power==='electric'
   const brake=reverse?0:Math.max(input.brake,v<0?input.gas:0)
   const throttle=reverse?-input.brake:brake||input.slide?0:input.gas
   const spec=selectedCar(this.mode)
   const tune=spec&&'base' in spec?regionalTunes.get(spec.id)!:tunes[this.mode==='bus'?'bus':spec?.id??'sundown']
   const top=this.mode==='bus'?25:spec&&this.mode===spec.id?spec.topSpeed/3.6:van?38:this.mode==='time'?54:82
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
   const drive=(reverse?(s>10?0:-4*input.brake):pct>1?0:throttle*torque*clutch*(input.boost?1.15:1))*(1-.37*this.damage)
   // Regen supplies the first part of pedal braking and fades near rest.
   const demand=brake*(1.36-.36*brake)*15.5
   this.regen=electric&&v>0?Math.min(1,v*.42)*Math.max(1.95*(1-throttle),Math.min(3.4,demand)):0
   const friction=Math.max(0,demand-this.regen)
   const fade=limited(Math.max(0,this.rotor-390)/580,.4)
   const heat=Math.abs(this.side)*s*.13+Math.abs(this.weight)*.68+(input.slide?2.3*s:0)
   this.tread+=step*(heat+(this.core-this.tread)*.38+(28-this.tread)*(.043+.8*pool))
   this.core+=step*((this.tread-this.core)*.068+(28-this.core)*.013)
   this.aquaplane=damp(this.aquaplane,pool*limited(Math.max(0,s-17)/15,1),pool>0?29:7)
   const thermal=1-Math.min(.24,Math.max(0,this.tread-94)*.003+Math.max(0,32-this.tread)*.002)
   const tyreFactor=(loose?tune.loose:tune.road)*thermal*(1-.59*this.aquaplane)*(1+.000044*s*s*Math.max(.4,1-2*Math.abs(this.pitch)))
   grip*=tyreFactor
   const loadScale=!contact?1:this.grounded?Math.pow(Math.max(0,this.normalLoad),.86):0
   const onGround=Math.min(1,loadScale)
   const rolling=(.24+s*(offroad?.086:.013)+surfaceDrag*Math.min(s*.6,1))*onGround+.00052*s*s*(1-.34*draft)
   const front=contact?.front??1.19,rear=contact?.rear??1.5,wheelbase=front+rear
   const frontSurface=(contact?.frontGrip===undefined?grip:contact.frontGrip*tyreFactor)*loadScale
   const rearSurface=(contact?.rearGrip===undefined?grip:contact.rearGrip*tyreFactor)*loadScale
   const frontShare=rear/wheelbase-limited(this.weight*(van?.014:.011),.13)
   // Leave room in the friction ellipse for cornering. Hold that reserve
   // until the chassis straightens, even if the driver releases the key.
   const corner=ease(.4,6,s)*Math.min(1,Math.max(Math.abs(input.turn),Math.abs(this.yaw*v)/12,Math.abs(this.rearSlip)*6))
   // Reserve lateral force on the friction ellipse. A small lane correction
   // costs only a few percent of the brake force, even at highway speed.
   const lateral=corner*(.81-.21*corner)
   const peak=offroad?9.81:11.95
   const request=this.regen+friction*(1-fade)
   const brakeF=this.frontBrake.apply(s,request,frontSurface*peak*Math.sqrt(1-lateral*lateral))
   const brakeR=this.rearBrake.apply(s,request,rearSurface*peak*Math.sqrt(1-1.24*lateral*lateral))
   const service=brakeF*frontShare+brakeR*(1-frontShare)
   const braking=Math.min(grip*loadScale*peak,service+(input.slide?7.6*grip*loadScale:0))
   if(!brake||s<1.8||!onGround)this.absTime=0
   else if(this.frontBrake.releasing||this.rearBrake.releasing)this.absTime=.14
   else this.absTime=Math.max(0,this.absTime-step)
   this.regen=Math.min(this.regen,service)
   this.rotor+=step*(Math.max(0,service-this.regen)*s*.092-(this.rotor-28)*(.012+.001*s*(1-draft)))
   // Leave steering headroom as the driver turns under power. At full
   // throttle the old friction circle left only 20% lateral force in rain.
   const steeringLoad=Math.min(1,s/7)*Math.abs(input.turn)
   const longitudinal=limited(drive,grip*loadScale*gravity*(1-.42*steeringLoad))
   const acc=longitudinal-gravity*grade/Math.hypot(1,grade)*onGround
   const drag=(rolling+braking)*step
   const next=v*(1-.004*this.roadHit)+acc*step
   this.speed=Math.sign(next)*Math.max(0,Math.abs(next)-drag)
   if(s<.25&&!throttle)this.speed=0
   this.weight=damp(this.weight,(this.speed-v)/step,7)
   const steerLimit=Math.min(.74,.71*tune.steering/(1+.009*s+.00325*s*s))*(1-.16*this.damage)
   const turn=input.turn*(1.04-.04*Math.abs(input.turn))
   const requested=turn*steerLimit
   const returning=requested*this.steer<0||Math.abs(requested)<Math.abs(this.steer)
   this.steer=damp(this.steer,requested,returning?32:tune.steering*(28-9*Math.min(1,s/36)))
   // Two-axle bicycle model. Lateral tire force saturates at the grip limit.
   const low=ease(.4,5,s)
   const angleF=this.steer*Math.sign(v)-Math.atan2(this.side+front*this.yaw,Math.max(s,3))
   const angleR=-Math.atan2(this.side-rear*this.yaw,Math.max(s,3))
   this.frontSlip=damp(this.frontSlip,angleF,38+Math.min(32,s*1.65))
   this.rearSlip=damp(this.rearSlip,angleR,22+Math.min(26,s*1.45))
   const frontLoad=contact?Math.max(0,1+Math.min(0,(this.wheelTravel[0]+this.wheelTravel[1])*.5)*2.6):1
   const rearLoad=contact?Math.max(0,1+Math.min(0,(this.wheelTravel[2]+this.wheelTravel[3])*.5)*2.6):1
   // The driven rear axle carries most of the launch torque. A shared
   // friction circle used to starve the front tyres at full throttle.
   const utilisation=Math.min(.98,Math.abs(longitudinal)/Math.max(.01,grip*loadScale*gravity))
   const frontUse=service>0?Math.min(.98,brakeF/Math.max(.01,frontSurface*peak)):utilisation*.64
   const rearUse=service>0?Math.min(.98,brakeR/Math.max(.01,rearSurface*peak)):utilisation*.8
   const frontGrip=frontSurface*frontLoad*Math.sqrt(1-frontUse**2)
   const rearGrip=rearSurface*rearLoad*Math.sqrt(1-rearUse**2)
   const f=tyreForce(this.frontSlip,loose?10:14)*frontGrip*11.85*frontShare
   const r=tyreForce(this.rearSlip,loose?13:18)*rearGrip*12.65*(1-frontShare)*(input.slide?.28:1)
   const rotation=(front*f-rear*r)/(1.62*(wheelbase/2.69)**2)
   // A corrective yaw moment resists oversteer once the rear starts
   // sliding. It cannot steer for the player or act in the air.
   const brakingLoad=Math.min(1,service/Math.max(.01,grip*loadScale*peak))
   const yawLimit=(grip*loadScale*gravity+.7)*Math.sqrt(1-.68*brakingLoad**2)/Math.max(4,s)
   const excess=this.yaw-limited(this.yaw,yawLimit)
   const slideAngle=this.rearSlip-limited(this.rearSlip,.034)
   const correction=input.slide?0:limited(excess*(12+16*brakingLoad)+slideAngle*(10+14*brakingLoad),4.5*grip)*onGround
   const yaw=limited(this.yaw+(rotation-correction-this.yaw*(onGround*.66+.12))*step,2.1)
   this.yaw=damp(yaw,Math.tan(this.steer)*v/wheelbase,(1-low)*26*onGround)
   const turnStep=this.yaw*step
   this.a+=turnStep
   // Rotate the velocity basis with the chassis. World-space momentum
   // survives a change of heading until the tyres can redirect it.
   const crossSlope=gravity*Math.sin(bank)*onGround*ease(.4,4,Math.hypot(v,this.side))
   const side=this.side+(f+r-crossSlope)*step
   // The front axle's lateral force acts across the steered wheels. Its
   // rearward component prevents the chassis gaining speed in a tight arc.
   const scrub=f*Math.tan(this.steer)*low
   const nextForward=(this.speed-scrub*step)*Math.cos(turnStep)+side*Math.sin(turnStep)
   this.side=damp(side*Math.cos(turnStep)-this.speed*Math.sin(turnStep),0,(1-low)*23*onGround)
   if(this.speed!==0)this.speed=nextForward
   const targetRoll=limited(bank+limited((f+r)*.0085*tune.roll,.13),.42)
   const targetPitch=Math.atan(grade)+limited(this.weight*(van?.008:.0054),.08)
   if(!contact)this.compression=damp(this.compression,limited(bump,.10),12)
   this.rollSpeed+=((targetRoll-this.roll)*(van?75:125)*onGround-this.rollSpeed*(van?10:12))*step
   this.pitchSpeed+=((targetPitch-this.pitch)*(van?85:138)*onGround-this.pitchSpeed*(van?11:13))*step
   this.roll=limited(this.roll+this.rollSpeed*step,.49)
   this.pitch=limited(this.pitch+this.pitchSpeed*step,.85)
   this.spin=(this.spin+this.speed*(1-this.brakeSlip)*step/this.tyreRadius)%(2*Math.PI)
   this.odo+=Math.abs(this.speed)*step
  }
  const nowSin=Math.sin(this.a),nowCos=Math.cos(this.a),oldSin=Math.sin(oldA),oldCos=Math.cos(oldA)
  this.x+=(oldSin*v+oldCos*oldSide+nowSin*this.speed+nowCos*this.side)*step*.5
  this.z+=(-oldCos*v+oldSin*oldSide-nowCos*this.speed+nowSin*this.side)*step*.5
 }
}
