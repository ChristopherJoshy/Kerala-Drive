const models=['gt','time','coast','walk','bus','taxi','van','suv','sedan','truck']
export type Peer={id:string,x:number,z:number,a:number,model:string,y?:number,speed?:number,pitch?:number,roll?:number,steer?:number,spin?:number,yaw?:number}

export function snapshot(bytes:ArrayBuffer){
 const v=new DataView(bytes)
 if(bytes.byteLength<8||v.getUint8(0)!==1||v.getUint8(1)>99||bytes.byteLength!==8+28*v.getUint8(1))return
 const peers:Peer[]=[]
 for(let i=8;i<bytes.byteLength;i+=28){
  const model=models[v.getUint8(i+6)]
  if(!model)return
  const id=btoa(String.fromCharCode(...new Uint8Array(bytes,i,6))).replaceAll('+','-').replaceAll('/','_')
  peers.push({id,model,x:v.getInt32(i+7,true)/100,z:v.getInt32(i+11,true)/100,y:v.getUint16(i+15,true)/10-100,
   a:v.getInt16(i+17,true)/10000,speed:v.getInt16(i+19,true)/100,steer:v.getInt8(i+21)/127,
   pitch:v.getInt8(i+22)/100,roll:v.getInt8(i+23)/100,spin:v.getInt16(i+24,true)/10000,yaw:v.getInt16(i+26,true)/1000})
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
 const delta=Math.atan2(Math.sin(b.a-a.a),Math.cos(b.a-a.a))
 out.a=a.a+delta*t
 out.roll=(a.roll??0)*u+(b.roll??0)*t
 out.pitch=(a.pitch??0)*u+(b.pitch??0)*t
 if(b.model==='gt'){
  out.steer=(a.steer??0)*u+(b.steer??0)*t
  // Recover complete turns between packets, including at highway speed.
  const spin=a.spin??0,delta=(b.spin??0)-spin
  const expected=((a.speed??0)+(b.speed??0))*.5*dt/.358
  const turn=Math.PI*2
  out.spin=spin+(delta+turn*Math.round((expected-delta)/turn))*t
 }
}
