import {clamp,type Atlas,type Point} from './map.ts'
import {wheelContact} from './surface.ts'

type Body=Point&{a:number,velocity:number,steer?:number,lean?:number,nod?:number}
export type Chassis={frontAxle:number,wheelbase:number,track:number,nose:number}

// A bicycle steering model with heading and cross-track feedback. The
// route is a reference. Steering, braking and collision impulses move
// the actual car, including while it returns to its lane after a hit.
export function steerTraffic(c:Body,aim:Point&{angle:number},wheelbase:number,heavy:boolean,wet:number,dt:number){
 const sn=Math.sin(aim.angle),cs=Math.cos(aim.angle)
 const cross=(aim.x-c.x)*cs+(aim.z-c.z)*sn
 const lead=Math.max(wheelbase*.73,1.7+c.velocity*.33)
 const yaw=aim.angle-c.a+Math.atan2(cross,lead)
 const delta=Math.atan2(Math.sin(yaw),Math.cos(yaw))
 const desired=clamp(Math.atan(wheelbase*delta/lead),-.64,.64)
 const rate=(heavy?.94:1.55)*dt
 c.steer=(c.steer??0)+clamp(desired-(c.steer??0),-rate,rate)
 const turn=Math.min(.93,(heavy?5.6:7.3)*(1-.25*wet)/Math.max(1,c.velocity))
 const arc=clamp(c.velocity*Math.tan(c.steer)/wheelbase,-turn,turn)*dt
 const middle=c.a+arc*.5
 c.x+=Math.sin(middle)*c.velocity*dt
 c.z-=Math.cos(middle)*c.velocity*dt
 c.a+=arc
}

// Anticipate the near-side corner of a merging or crossing car. Ignore
// traffic on a different deck and vehicles that will clear in time.
export function closingTraffic(c:Body&{y?:number},tx:number,tz:number,nose:number,halfWidth:number,
 other:Point&{y?:number},heading:number,speed:number,extent:number,width:number){
 if(other.y!==undefined&&c.y!==undefined&&Math.abs(c.y-other.y)>2.8)return
 const x=other.x-c.x,z=other.z-c.z,range=x*tx+z*tz
 if(range<0||range>75)return
 const sx=Math.sin(heading),sz=-Math.cos(heading),dot=sx*tx+sz*tz,normal=sz*tx-sx*tz
 const along=speed*dot,side=z*tx-x*tz,across=speed*normal
 const clearance=range-nose-Math.abs(dot)*extent-Math.abs(normal)*width
 const limit=halfWidth+Math.abs(dot)*width+Math.abs(normal)*extent+.34
 const contact=clamp(clearance/Math.max(1,c.velocity-along),0,2.2)
 const crossing=Math.abs(dot)<.66
 if(Math.abs(side)>limit&&Math.abs(side+across*contact)>limit)return
 if(crossing&&contact>.5&&Math.abs(side+across*contact)>limit+.8)return
 return {clearance,leader:Math.max(0,along),crossing,side,oncoming:dot<-.7}
}

// Sample the real axle spacing and overhang, including the longer KSRTC
// chassis. The incoming y selects the correct road on stacked flyovers.
export function settleTraffic(map:Pick<Atlas,'surface'>,c:Body&{y?:number},size:Chassis,dt:number,acceleration:number,turnRate:number,dirt:boolean){
 const {wheelbase,track,nose,frontAxle}=size
 const patch=wheelContact(map,{x:c.x,z:c.z,a:c.a,y:c.y??map.surface(c.x,c.z)},0,dirt,wheelbase,track,frontAxle)
 const {front,rear,grade,centre,wheels}=patch
 const heavy=wheelbase>4
 const ease=1-Math.exp(-dt*(heavy?4.5:7.8))
 c.lean=(c.lean??0)+(clamp(c.velocity*turnRate*(heavy?.009:.005),-.05,.05)-(c.lean??0))*ease
 c.nod=(c.nod??0)+(clamp(acceleration*.003,-.029,.018)-(c.nod??0))*ease
 const pitch=Math.atan(grade)+(c.nod??0),roll=Math.atan(Math.tan(patch.bank)*Math.cos(pitch))+c.lean
 const slope=Math.sin(pitch),bank=Math.sin(roll)*Math.cos(pitch)
 let y=Math.max(centre-.042,patch.height)
 if(heavy){
  const sn=Math.sin(c.a),cs=Math.cos(c.a)
  for(const d of [-nose,nose]){
   const h=map.surface(c.x+sn*d,c.z-cs*d,centre)
   const correction=h-y-d*slope-.26
   if(correction>0&&correction<.75)y+=correction
  }
 }
 const up=Math.cos(roll)*Math.cos(pitch)
 for(let i=0;i<4;i++){
  const plane=y+(i<2?front:-rear)*slope+(i%2?track:-track)*bank
  wheels[i]=clamp((wheels[i]-plane)/up,-.26,.21)
 }
 return {y,pitch,roll,travel:wheels}
}
