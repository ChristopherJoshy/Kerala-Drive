const models=['gt','time','coast','walk','bus','taxi','van','suv','sedan','truck',
 'sundown','lagoon','kaveri','monsoon','scarlet','pepper','coconut','backwater','neelam','firefly',
 'thumba','ponmudi','periyar','anila','kadal','nilgiri','mini','banyan','mango','swiftlet','malabar','vembanad','kovalam','mala','pulse','pearl']
const rollingModels=new Set(['gt',...models.slice(10)])
export const animatedWheels=(model:string)=>rollingModels.has(model)
export type Peer={id:string,x:number,z:number,a:number,model:string,y?:number,speed?:number,pitch?:number,roll?:number,steer?:number,spin?:number,yaw?:number,age?:number}

export function snapshot(bytes:ArrayBuffer){
 const v=new DataView(bytes)
 if(bytes.byteLength<8)return
 const version=v.getUint8(0),stride=version===2?30:28
 if((version!==1&&version!==2)||v.getUint8(1)>99||bytes.byteLength!==8+stride*v.getUint8(1))return
 const peers:Peer[]=[]
 for(let i=8;i<bytes.byteLength;i+=stride){
  const model=models[v.getUint8(i+6)]
  if(!model)return
  const id=btoa(String.fromCharCode(...new Uint8Array(bytes,i,6))).replaceAll('+','-').replaceAll('/','_')
  peers.push({id,model,x:v.getInt32(i+7,true)/100,z:v.getInt32(i+11,true)/100,y:v.getUint16(i+15,true)/10-100,
   a:v.getInt16(i+17,true)/10000,speed:v.getInt16(i+19,true)/100,steer:v.getInt8(i+21)/127,
   pitch:v.getInt8(i+22)/100,roll:v.getInt8(i+23)/100,spin:v.getInt16(i+24,true)/10000,yaw:v.getInt16(i+26,true)/1000})
  if(version===2)peers[peers.length-1].age=v.getUint16(i+28,true)
 }
 return {peers,online:v.getUint16(2,true),tick:v.getUint32(4,true)}
}

export function interpolate(out:Peer,a:Peer,b:Peer,t:number,dt:number){
 const d=Math.hypot(b.x-a.x,b.z-a.z)
 if(d>25||dt>.25||dt<=0){Object.assign(out,b);return}
 const u=1-t,h=t*t*(3-2*t)
 // Bound tangents by distance travelled. Repeated poses and hard stops
 // must stay still even when their last reported speed is high.
 const travel=2*d
 const tangent=(p:Peer)=>Math.max(-travel,Math.min(travel,(p.speed??0)*dt))
 const start=t*u*u*tangent(a),end=-u*t*t*tangent(b)
 out.x=a.x+(b.x-a.x)*h+Math.sin(a.a)*start+Math.sin(b.a)*end
 out.z=a.z+(b.z-a.z)*h-Math.cos(a.a)*start-Math.cos(b.a)*end
 out.y=(a.y??0)*u+(b.y??0)*t
 out.speed=(a.speed??0)*u+(b.speed??0)*t
 const delta=Math.atan2(Math.sin(b.a-a.a),Math.cos(b.a-a.a))
 out.a=a.a+delta*t
 out.roll=(a.roll??0)*u+(b.roll??0)*t
 out.pitch=(a.pitch??0)*u+(b.pitch??0)*t
 if(b.model==='walk'){
  const spin=a.spin??0,turn=(b.spin??0)-spin
  out.spin=spin+Math.atan2(Math.sin(turn),Math.cos(turn))*t
 }
 if(animatedWheels(b.model)){
  out.steer=(a.steer??0)*u+(b.steer??0)*t
  // Recover complete turns between packets, including at highway speed.
  const spin=a.spin??0,delta=(b.spin??0)-spin
  const expected=((a.speed??0)+(b.speed??0))*.5*dt/.358
  const turn=Math.PI*2
  out.spin=spin+(delta+turn*Math.round((expected-delta)/turn))*t
 }
}

// Keep a short timeline for each moving object. Bursts of late packets
// cannot restart the current animation or replay the same simulation tick.
export class MotionTrack{
 private samples:{stamp:number,p:Peer}[]=[]
 private lastTime=-Infinity
 private correction?:{x:number,z:number,y:number,a:number}
 private predicted=false
 push(p:Peer,stamp:number){
  const s=this.samples,last=s.at(-1)
  if(last){
   if(stamp<=last.stamp)return
   if(stamp-last.stamp>250||last.p.model!==p.model||Math.hypot(last.p.x-p.x,last.p.z-p.z)>25){
    s.length=0;this.correction=undefined;this.predicted=false
   }
  }
  if(s.length===10)s.shift()
  s.push({stamp,p})
 }
 sample(out:Peer,at:number){
  const s=this.samples
  if(!s.length)return
  at=Math.max(at,this.lastTime)
  const dt=at-this.lastTime
  this.lastTime=at
  while(s.length>2&&s[1].stamp<=at)s.shift()
  const a=s[0],b=s[1]
  const predicted=!!b&&at>b.stamp
  const x=out.x,z=out.z,y=out.y??0,angle=out.a
  if(!b||at<=a.stamp)Object.assign(out,a.p)
  else if(!predicted)interpolate(out,a.p,b.p,(at-a.stamp)/(b.stamp-a.stamp),(b.stamp-a.stamp)/1000)
  else{
   Object.assign(out,b.p)
   // A short gap can be covered using the last measured velocity. Brake
   // to a hold after 120 ms instead of driving on through a lost link.
   const duration=b.stamp-a.stamp
   const ms=Math.min(at-b.stamp,120)
   const t=ms*(1-Math.max(0,ms-65)**2/(110*ms))/duration
   const moving=Math.abs(b.p.speed??0)>.05
   if(moving){
    out.x+=(b.p.x-a.p.x)*t;out.z+=(b.p.z-a.p.z)*t
    out.y=(b.p.y??0)+((b.p.y??0)-(a.p.y??0))*t
    out.a+=(b.p.yaw??0)*duration*t*.001
    if(animatedWheels(out.model))out.spin=(out.spin??0)+(out.speed??0)*duration*t*.001/.358
   }
  }
  if(this.predicted&&!predicted&&b&&at-dt>=a.stamp-120&&dt<200){
   // Compare against the corrected pose at the previous render instant.
   // Comparing different instants would also ease away one frame of travel.
   const prev={...a.p}
   interpolate(prev,a.p,b.p,(at-dt-a.stamp)/(b.stamp-a.stamp),(b.stamp-a.stamp)/1000)
   if(Math.hypot(prev.x-x,prev.z-z)<25){
    this.correction={x:x-prev.x,z:z-prev.z,y:y-(prev.y??0),a:Math.atan2(Math.sin(angle-prev.a),Math.cos(angle-prev.a))}
   }
  }
  this.predicted=predicted
  const c=this.correction
  if(c){
   const fade=Math.exp(-dt/110)
   out.x+=c.x*=fade;out.z+=c.z*=fade;out.y=(out.y??0)+(c.y*=fade);out.a+=c.a*=fade
   if(Math.abs(c.x)+Math.abs(c.z)+Math.abs(c.y)+Math.abs(c.a)<.002)this.correction=undefined
  }
 }
}
