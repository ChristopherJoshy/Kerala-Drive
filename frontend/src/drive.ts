import {carHandling,selectedCar,type PlayerCarId} from './vehicleCatalog.ts'
import type {TyrePatch} from './surface.ts'

export const step=1/120
export type Controls={gas:number,brake:number,turn:number,slide:boolean,boost:boolean}
export type Mode=PlayerCarId|'gt'|'coast'|'time'|'walk'|'bus'|'taxi'|'auto'|'sedan'|'truck'|'suv'|'van'
export type DriftKind='none'|'trail'|'ebrake'|'drift'|'handbrake'
export type DriveTelemetry={
 speedKmh:number
 slipAngle:number
 driftRatio:number
 driftKind:DriftKind
 ebrakeTap:number
 trailBrake:number
 nitro:number
 boosting:boolean
 exitTurbo:number
 airborne:boolean
 airTime:number
 landingImpact:number
 nearMiss:number
}
const limited=(v:number,max:number)=>Math.min(max,Math.max(-max,v))
const damp=(a:number,b:number,rate:number)=>a+(b-a)*(1-Math.exp(-step*rate))
const ease=(a:number,b:number,v:number)=>Math.min(1,Math.max(0,(v-a)/(b-a)))
const gravity=9.81
function tyreForce(angle:number,stiffness:number,drop=.26){
 const slip=Math.abs(angle)
 return Math.tanh(stiffness*angle)*(1-drop*ease(.16,.68,slip))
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
 // Arcade NFS telemetry (direct zero-alloc fields read by VFX, camera, audio & HUD)
 nitro=.65
 boosting=false
 driftRatio=0
 slipAngle=0
 driftKind:DriftKind='none'
 ebrakeTap=0
 trailBrake=0
 exitTurbo=0
 airTime=0
 landingImpact=0
 nearMiss=0
 get airborne(){return !this.grounded&&this.supportHeight!==undefined}
 get handbrake(){return this.wasSliding}
 get speedKmh(){return Math.abs(this.speed)*3.6}
 get telemetry():DriveTelemetry{
  return {
   speedKmh:this.speedKmh,slipAngle:this.slipAngle,driftRatio:this.driftRatio,
   driftKind:this.driftKind,ebrakeTap:this.ebrakeTap,trailBrake:this.trailBrake,
   nitro:this.nitro,boosting:this.boosting,exitTurbo:this.exitTurbo,
   airborne:this.airborne,airTime:this.airTime,landingImpact:this.landingImpact,
   nearMiss:this.nearMiss,
  }
 }
 private supportHeight?:number
 private supportSpeed=0
 private pitchSpeed=0
 private rollSpeed=0
 private frontSlip=0
 private rearSlip=0
 private frontBrake=new AxleBrake()
 private rearBrake=new AxleBrake()
 private absTime=0
 private wasSliding=false
 private slideTime=0
 private peakDrift=0
 private boostLock=false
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
 addNearMiss(strength=1){
  const amount=limited(Math.max(0,strength),1)
  this.nearMiss=Math.max(this.nearMiss,amount)
  this.nitro=Math.min(1,this.nitro+.18*amount)
 }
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
  this.nitro=.65;this.boosting=false;this.boostLock=false
  this.driftRatio=this.slipAngle=this.ebrakeTap=this.trailBrake=this.exitTurbo=this.airTime=this.landingImpact=this.nearMiss=0
  this.driftKind='none';this.wasSliding=false;this.slideTime=this.peakDrift=0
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
  this.boosting=false;this.driftRatio=0;this.driftKind='none';this.ebrakeTap=0
 }
 private ride(contact:TyrePatch,heavy:boolean){
  const {centre,front,rear,halfTrack,wheels}=contact
  const wasGrounded=this.grounded
  const preVertical=this.verticalSpeed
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
  if(!this.grounded){
   this.airTime+=step
   this.nitro=Math.min(1,this.nitro+step*.16*ease(6,18,Math.abs(this.speed)))
  }else{
   if(!wasGrounded&&this.airTime>.16&&preVertical<-1.6){
    const hit=Math.min(1,Math.max(0,(-preVertical-1.2)/9.5))
    this.landingImpact=Math.max(this.landingImpact,hit)
    this.compression=Math.min(.085,this.compression+.058*hit)
    this.nitro=Math.min(1,this.nitro+.08*hit)
   }
   this.airTime=0
  }
  this.normalLoad=damp(this.normalLoad,Math.min(1.48,force/gravity),force?23:38)
  this.compression=damp(this.compression,limited((force-gravity)*-.0028,.065),this.landingImpact>.2?10:15)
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
  this.landingImpact=Math.max(0,this.landingImpact-step*2.6)
  this.nearMiss=Math.max(0,this.nearMiss-step*2.2)
  this.exitTurbo=Math.max(0,this.exitTurbo-step*1.15)
  this.ebrakeTap=Math.max(0,this.ebrakeTap-step*4.2)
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
   this.boosting=false;this.driftRatio=this.slipAngle=this.trailBrake=0;this.driftKind='none'
  }else{
   if(contact)this.ride(contact,van)
   const turnAbs=Math.abs(input.turn)
   const slidingInput=input.slide&&s>2.2
   if(slidingInput){
    if(!this.wasSliding){
     this.slideTime=0
     if(turnAbs>.08||Math.abs(this.side)>1.5)this.ebrakeTap=1
    }
    this.slideTime+=step
   }else{
    if(this.wasSliding&&this.peakDrift>.20&&v>5){
     // NFS drift-exit turbo kick when releasing handbrake out of a slide.
     this.exitTurbo=Math.max(this.exitTurbo,Math.min(1,this.peakDrift*1.25))
    }
    this.slideTime=0
   }
   this.wasSliding=slidingInput
   // Classic NFS Brake-to-Drift activates when steering + holding gas & tapping brake.
   // Straight-line gas+brake still acts as pure full braking (stops cleanly before reverse).
   const brakeToDrift=input.brake>0&&input.gas>0&&turnAbs>.16&&v>6&&!input.slide
   // Smoothly blend straight-line emergency lock brake vs turning rally e-brake pivot.
   const steerSlide=ease(.04,.28,Math.max(turnAbs,Math.abs(this.rearSlip)*2.5))
   const ebrakePivot=input.slide&&s>1.8?steerSlide:0
   const ebrakeTapPhase=ebrakePivot*(1-ease(.20,.46,this.slideTime))
   // A held pedal must first arrest forward motion. Releasing and pressing
   // again at rest selects reverse immediately, as does starting from rest.
   if(!input.brake||brakeToDrift)this.reverseDelay=0
   else if(v>0||input.gas||input.slide)this.reverseDelay=.75
   else this.reverseDelay=Math.max(0,this.reverseDelay-step)
   const reverse=input.brake>0&&!brakeToDrift&&this.reverseDelay===0
   const electric=this.power==='electric'
   const brake=reverse||brakeToDrift?0:Math.max(input.brake,v<0?input.gas:0)
   const throttle=reverse?-input.brake:brake?0:input.slide?(ebrakePivot>0?input.gas*(.62+.12*(1-ebrakeTapPhase)):0):brakeToDrift?input.gas*.88:input.gas
   const spec=selectedCar(this.mode)
   const tune=carHandling(this.mode)
   // Nitro tank logic (Shift). Straight-line brakes always override boost.
   if(!input.boost)this.boostLock=false
   const wantsNitro=input.boost&&!this.boostLock&&!brake&&!reverse&&throttle>0
   if(wantsNitro&&this.nitro>(this.boosting?.005:.03)){
    this.boosting=true
    this.nitro=Math.max(0,this.nitro-step*.26)
    if(this.nitro<=.002)this.boostLock=true
   }else{
    this.boosting=false
   }
   const baseTop=this.mode==='bus'?25:spec&&this.mode===spec.id?spec.topSpeed/3.6:van?38:this.mode==='time'?54:82
   const top=baseTop*(this.boosting?1.2:this.exitTurbo>0?1+.08*this.exitTurbo:1)
   const range=[0,.22,.35,.50,.66,.83,1.04]
   if(electric)this.gear=1
   else if(!this.manual){
    if(s>range[this.gear]*baseTop*.97&&this.gear<6)this.gear++
    if(this.gear>1&&s<range[this.gear-1]*baseTop*.74)this.gear--
   }
   if(this.previousGear!==this.gear){this.previousGear=this.gear;this.shiftTime=.055}
   this.shiftTime=Math.max(0,this.shiftTime-step)
   const pct=s/((electric?1:range[this.gear])*top)
   this.rpm=damp(this.rpm,electric?Math.min(15500,pct*15500):Math.min(8400,Math.max(850,pct*8200+Math.abs(throttle)*460)),electric?30:15)
   const spool=this.power==='turbo'?Math.max(0,throttle)*Math.min(1,this.rpm/3000):0
   this.boost=damp(this.boost,this.boosting?1:spool,spool>this.boost||this.boosting?4.2:9)
   this.intake=damp(this.intake,28+this.boost*58,.047+s*.001*(1-draft))
   // Punchy arcade torque curve: strong off-the-line launch + fat mid-range pull.
   const launchPunch=this.gear<=2?1+.14*(1-ease(0,22,s)):1
   const torque=electric?14.6*tune.accel*Math.min(1,30/Math.max(1,s)):
    (van?7.8:13.2)*tune.accel*launchPunch*(1-.11*(pct-.46)**2)*(1+this.boost*(.34-.0018*(this.intake-28)))/(1+.155*(this.gear-1))
   const clutch=electric?1:1-this.shiftTime*2.1
   const exitBoost=1+.28*this.exitTurbo
   const baseDrive=reverse?(s>10?0:-4.4*input.brake):pct>1?0:throttle*torque*clutch*exitBoost
   const damageScale=1-.37*this.damage
   const drive=baseDrive*damageScale
   // Regen supplies the first part of pedal braking and fades near rest.
   const demand=brake*(1.36-.36*brake)*15.5
   this.regen=electric&&v>0?Math.min(1,v*.42)*Math.max(1.95*(1-throttle),Math.min(3.4,demand)):0
   const friction=Math.max(0,demand-this.regen)
   const fade=limited(Math.max(0,this.rotor-390)/580,.4)
   const heat=Math.abs(this.side)*s*.13+Math.abs(this.weight)*.68+(input.slide?2.3*s:0)
   this.tread+=step*(heat+(this.core-this.tread)*.38+(28-this.tread)*(.043+.8*pool))
   this.core+=step*((this.tread-this.core)*.068+(28-this.core)*.013)
   this.aquaplane=damp(this.aquaplane,pool*limited(Math.max(0,s-17)/15,1),pool>0?29:7)
   const thermal=1-Math.min(.22,Math.max(0,this.tread-98)*.0028+Math.max(0,32-this.tread)*.002)
   const tyreFactor=(loose?tune.loose:tune.road)*thermal*(1-.59*this.aquaplane)*(1+.000046*s*s*Math.max(.4,1-2*Math.abs(this.pitch)))
   grip*=tyreFactor
   const loadScale=!contact?1:this.grounded?Math.pow(Math.max(0,this.normalLoad),.86):0
   const onGround=Math.min(1,loadScale)
   const rolling=(.24+s*(offroad?.082:.013)+surfaceDrag*Math.min(s*.6,1))*onGround+.0005*s*s*(1-.34*draft)
   const front=contact?.front??1.19,rear=contact?.rear??1.5,wheelbase=front+rear
   const frontSurface=(contact?.frontGrip===undefined?grip:contact.frontGrip*tyreFactor)*loadScale
   const rearSurface=(contact?.rearGrip===undefined?grip:contact.rearGrip*tyreFactor)*loadScale
   // Trail braking shifts extra load forward during light/moderate brake+turn.
   // Full ABS panic braking (brake>=0.9) stays balanced so every car stops straight & safe.
   const trailWindow=brake>0&&brake<.92?ease(0,.18,brake)*(1-ease(.72,.92,brake)):0
   const trailBrakeLoad=v>4?trailWindow*ease(.08,.35,turnAbs)*ease(4,12,s):0
   this.trailBrake=damp(this.trailBrake,trailBrakeLoad,24)
   const brakeBiasShift=limited(this.weight*(van?.012:.008)-this.trailBrake*.06,.11)
   const brakeFrontShare=rear/wheelbase-brakeBiasShift
   // Lateral balance uses a nimble arcade CG (~50/50 nominal) so front and rear
   // have matched yaw authority instead of the old 2.4× rear-heavy understeer plow.
   const latFrontShare=limited(.52-this.weight*(van?.003:.0025)+this.trailBrake*.06,.58)
   // Leave room in the friction ellipse for cornering. Hold that reserve
   // until the chassis straightens, even if the driver releases the key.
   const corner=ease(.4,6,s)*Math.min(1,Math.max(turnAbs,Math.abs(this.yaw*v)/12,Math.abs(this.rearSlip)*6))
   const lateral=corner*(.81-.21*corner)
   const peak=offroad?9.81:11.95
   const request=this.regen+friction*(1-fade)
   const brakeF=this.frontBrake.apply(s,request,frontSurface*peak*Math.sqrt(1-lateral*lateral))
   const brakeR=this.rearBrake.apply(s,request,rearSurface*peak*Math.sqrt(1-1.24*lateral*lateral))
   const service=brakeF*brakeFrontShare+brakeR*(1-brakeFrontShare)
   // Straight-line Space acts as a rear lock brake; turning + Space performs
   // a momentum-preserving rally e-brake pivot instead of a linear parking brake!
   const slideBrake=input.slide?(7.8*(1-ebrakePivot)+(.85+.85*(1-ebrakeTapPhase))*ebrakePivot)*grip*loadScale:0
   const btdBrake=brakeToDrift?1.05*input.brake*grip*loadScale:0
   const braking=Math.min(grip*loadScale*peak,service+slideBrake+btdBrake)
   if(!brake||s<1.8||!onGround)this.absTime=0
   else if(this.frontBrake.releasing||this.rearBrake.releasing)this.absTime=.14
   else this.absTime=Math.max(0,this.absTime-step)
   this.regen=Math.min(this.regen,service)
   this.rotor+=step*(Math.max(0,service-this.regen)*s*.092-(this.rotor-28)*(.012+.001*s*(1-draft)))
   // Leave generous steering headroom and let Nitro punch cleanly past normal wheel-spin cap.
   const steeringLoad=Math.min(1,s/8)*turnAbs
   const gripCap=grip*loadScale*gravity*(1-(brakeToDrift||ebrakePivot>0?.08:.22)*steeringLoad)*(1-.22*this.damage)
   const nitroSurge=this.boosting?5.6*tune.accel*(1-.3*this.damage)*onGround:0
   const longitudinal=(this.boosting?limited(drive,gripCap*1.25)+nitroSurge:limited(drive,gripCap))
   const acc=longitudinal-gravity*grade/Math.hypot(1,grade)*onGround
   const drag=(rolling+braking)*step
   const next=v*(1-.004*this.roadHit)+acc*step
   this.speed=Math.sign(next)*Math.max(0,Math.abs(next)-drag)
   if(s<.25&&!throttle)this.speed=0
   this.weight=damp(this.weight,(this.speed-v)/step,8)
   // Much tighter, nimbler turning circle at low-to-mid speeds while staying
   // calm and controllable at highway speeds.
   const steerLimit=Math.min(.88,.94*tune.steering/(1+.0042*s+.0020*s*s))*(1-.16*this.damage)
   const turn=input.turn*(1.05-.05*turnAbs)
   const requested=turn*steerLimit
   const returning=requested*this.steer<0||Math.abs(requested)<Math.abs(this.steer)
   this.steer=damp(this.steer,requested,returning?44:tune.steering*(38-6*Math.min(1,s/42)))
   // Two-axle bicycle model tuned for responsive NFS turn-in, high-angle oversteer,
   // crisp e-brake pivot, trail braking rotation, and forgiving drift recovery.
   const low=ease(.4,5,s)
   const angleF=this.steer*Math.sign(v)-Math.atan2(this.side+front*this.yaw,Math.max(s,3))
   const angleR=-Math.atan2(this.side-rear*this.yaw,Math.max(s,3))
   this.frontSlip=damp(this.frontSlip,angleF,42+Math.min(34,s*1.7))
   this.rearSlip=damp(this.rearSlip,angleR,26+Math.min(28,s*1.5))
   const frontLoad=contact?Math.max(0,1+Math.min(0,(this.wheelTravel[0]+this.wheelTravel[1])*.5)*2.6):1
   const rearLoad=contact?Math.max(0,1+Math.min(0,(this.wheelTravel[2]+this.wheelTravel[3])*.5)*2.6):1
   const utilisation=Math.min(.98,Math.abs(limited(drive,gripCap))/Math.max(.01,grip*loadScale*gravity))
   const frontUse=service>0?Math.min(.98,brakeF/Math.max(.01,frontSurface*peak)):utilisation*.46
   const rearUse=service>0?Math.min(.98,brakeR/Math.max(.01,rearSurface*peak)):utilisation*.74
   // During e-brake pivot / BTD, front tyres bite harder while rear static friction breaks immediately.
   const btd=brakeToDrift?1:0
   const frontBite=1+.22*ebrakePivot+.16*btd+.18*this.trailBrake
   // High-angle turn-in oversteer: aggressive lock at speed progressively kicks the rear out.
   const highAngleOversteer=brake>0?0:ease(.55,1,turnAbs)*ease(10,24,s)*ease(.2,.52,Math.abs(this.steer))
   const rearEbrakeScale=1-ebrakePivot*(.68+.16*ebrakeTapPhase)
   const rearBtdScale=brakeToDrift?.42:1
   const rearTrailScale=1-.42*this.trailBrake
   const rearOversteerScale=1-limited(.34*highAngleOversteer*tune.driftBias,.42)
   // Recover fast & smoothly (no threshold buzz) when straightening out after a drift.
   const recovering=!input.slide&&!brakeToDrift&&turnAbs<.2&&onGround>0
    ?ease(.002,.045,Math.max(Math.abs(this.rearSlip),Math.abs(this.yaw),Math.abs(this.side)*.04)):0
   const recoveryGrip=1+.45*recovering
   const frontGrip=frontSurface*frontLoad*Math.sqrt(1-frontUse**2)*frontBite
   const rearGrip=rearSurface*rearLoad*Math.sqrt(1-rearUse**2)*rearEbrakeScale*rearBtdScale*rearTrailScale*rearOversteerScale*recoveryGrip
   // Front keeps biting past peak slip angle (arcade agility); rear breaks away progressively.
   const frontStiff=loose?13.5:18.5
   const rearStiff=(loose?11.5:14.2)*(1-.28*highAngleOversteer-.34*ebrakePivot)
   const f=tyreForce(this.frontSlip,frontStiff,.07)*frontGrip*13.8*latFrontShare
   const r=tyreForce(this.rearSlip,rearStiff,ebrakePivot>0||brakeToDrift?.36:.28)*rearGrip*12.2*(1-latFrontShare)
   // Crisp instant rear-kick yaw impulse on the initial e-brake tap / brake-to-drift entry.
   const ebrakeKick=ebrakeTapPhase*Math.sign(this.steer||input.turn)*Math.max(.35,Math.min(1,s/12))*10.5*grip*loadScale*(1-ease(.42,.68,Math.abs(this.slipAngle)))
   const btdKick=btd*Math.sign(this.steer||input.turn)*Math.max(.3,Math.min(1,s/16))*4.2*grip*loadScale*(1-ease(.40,.64,Math.abs(this.slipAngle)))
   const lever=wheelbase/2.69
   // Equalized nominal half-wheelbase leverage lets front steer authority actually rotate the chassis.
   const rotation=(1.345*f-1.345*r)/(1.32*lever*lever)+(ebrakeKick+btdKick)*onGround
   // Forgiving arcade countersteer & yaw-damping assist (chassis torque only — never touches d.steer!):
   // Keeps huge stylish drifts controllable and stops unintentional 360° spinouts.
   const brakingLoad=Math.min(1,service/Math.max(.01,grip*loadScale*peak))
   const driftIntent=ebrakePivot>.2||brakeToDrift||highAngleOversteer>.35||this.trailBrake>.2
   const trailActive=this.trailBrake>.2&&brake<.92
   const yawBonus=trailActive?6.2:brake>0?0.7:(ebrakePivot>.2||brakeToDrift?7.5:highAngleOversteer>.35?5.2:3.6)
   const yawLoad=trailActive?0:brakingLoad
   const yawLimit=(grip*loadScale*gravity+yawBonus)*Math.sqrt(1-.68*yawLoad**2)/Math.max(3.0,s)
   const excess=this.yaw-limited(this.yaw,yawLimit)
   const maxSlip=ebrakePivot>.2||brakeToDrift?.48:highAngleOversteer>.35?.40:trailActive?.28:.042
   const slideAngle=this.rearSlip-limited(this.rearSlip,maxSlip)
   const slipCap=ebrakePivot>.2?.48:brakeToDrift?.44:.38
   // Smoothly damp excess yaw past sweet-spot drift angle without kicking yaw backwards.
   // NOTE: turning right => yaw > 0 => side < 0 => slipAngle < 0, so restoring torque matches sign(slipAngle).
   const overAngleExcess=Math.abs(this.slipAngle)-slipCap
   const overAngleAssist=(ebrakePivot>.2||brakeToDrift||highAngleOversteer>.35)&&overAngleExcess>0&&this.yaw*this.slipAngle<0
    ?limited(overAngleExcess*20,Math.min(12,Math.abs(this.yaw)*8.0))*Math.sign(this.slipAngle):0
   const recoveryDamp=this.yaw*14.5*recovering
   const looseBrake=driftIntent&&(brake===0||trailActive)
   const correction=limited(
    excess*((looseBrake?7.5:18)+20*brakingLoad)+
    slideAngle*((looseBrake?9.5:16)+18*brakingLoad)+
    recoveryDamp-overAngleAssist,
    (looseBrake?14:12)*grip
   )*onGround
   const yawCap=ebrakePivot>.2||brakeToDrift?2.45:highAngleOversteer>.35?2.45:2.25
   const yaw=limited(this.yaw+(rotation-correction-this.yaw*(onGround*(looseBrake?.52:.72)+.12))*step,yawCap)
   this.yaw=damp(yaw,Math.tan(this.steer)*v/wheelbase,(1-low)*26*onGround)
   const turnStep=this.yaw*step
   this.a+=turnStep
   // Rotate the velocity basis with the chassis. World-space momentum
   // survives a change of heading until the tyres can redirect it.
   const crossSlope=gravity*Math.sin(bank)*onGround*ease(.4,4,Math.hypot(v,this.side))
   const side=this.side+(f+r-crossSlope)*step
   // Soften cornering scrub during active arcade slides so drifts carry thrilling speed.
   const scrub=f*Math.tan(this.steer)*low*(driftIntent&&brake===0?.12:.62)
   const nextForward=(this.speed-scrub*step)*Math.cos(turnStep)+side*Math.sin(turnStep)
   this.side=damp(side*Math.cos(turnStep)-this.speed*Math.sin(turnStep),0,(1-low)*23*onGround+recovering*10.5)
   if(this.speed!==0)this.speed=nextForward
   // Stabilize mid-air attitude slightly for heroic, readable arcade jumps.
   const airPitch=this.airborne?limited(Math.atan(grade)*.35+.05,-.22):.0
   const targetRoll=this.airborne?0:limited(bank+limited((f+r)*.0082*tune.roll,.15),.44)
   const targetPitch=this.airborne?airPitch:Math.atan(grade)+limited(this.weight*(van?.008:.0062),.095)
   if(!contact)this.compression=damp(this.compression,limited(bump,.10),12)
   this.rollSpeed+=((targetRoll-this.roll)*(van?75:125)*(onGround||.22)-this.rollSpeed*(van?10:12))*step
   this.pitchSpeed+=((targetPitch-this.pitch)*(van?85:138)*(onGround||.26)-this.pitchSpeed*(van?11:13))*step
   this.roll=limited(this.roll+this.rollSpeed*step,.49)
   this.pitch=limited(this.pitch+this.pitchSpeed*step,.85)
   this.spin=(this.spin+this.speed*(1-this.brakeSlip)*step/this.tyreRadius)%(2*Math.PI)
   this.odo+=Math.abs(this.speed)*step
   // Update drift telemetry & Drift-to-Boost nitro charging.
   const totalSpeed=Math.hypot(this.speed,this.side)
   this.slipAngle=totalSpeed>1.5?Math.atan2(this.side,Math.max(1.5,this.speed)):0
   const absSlip=Math.abs(this.slipAngle)
   const rawDrift=onGround>0&&totalSpeed>4?ease(.07,.45,absSlip)*ease(4,12,totalSpeed):0
   this.driftRatio=damp(this.driftRatio,Math.max(rawDrift,ebrakePivot*.68*ease(4,12,totalSpeed)),rawDrift>this.driftRatio?20:8)
   if(this.driftRatio>.14){
    this.peakDrift=Math.max(this.peakDrift,this.driftRatio)
    this.nitro=Math.min(1,this.nitro+step*.24*this.driftRatio)
   }else if(!slidingInput&&!brakeToDrift){
    if(this.peakDrift>.28&&v>6){
     this.exitTurbo=Math.max(this.exitTurbo,Math.min(1,this.peakDrift*1.1))
    }
    this.peakDrift=0
   }
   // Gentle clean high-speed highway cruise refill.
   if(onGround>0&&!offroad&&!this.boosting&&!input.slide&&s>26){
    this.nitro=Math.min(1,this.nitro+step*.03*ease(26,48,s))
   }
   this.driftKind=ebrakeTapPhase>.2?'ebrake':ebrakePivot>.2?'handbrake':(brakeToDrift||this.driftRatio>.22)?'drift':this.trailBrake>.22?'trail':'none'
  }
  const nowSin=Math.sin(this.a),nowCos=Math.cos(this.a),oldSin=Math.sin(oldA),oldCos=Math.cos(oldA)
  this.x+=(oldSin*v+oldCos*oldSide+nowSin*this.speed+nowCos*this.side)*step*.5
  this.z+=(-oldCos*v+oldSin*oldSide-nowCos*this.speed+nowSin*this.side)*step*.5
 }
}
