import type {Driver,Controls} from './drive.ts'

// 12 checkpoints/s, including controls and world-space centimetres. Playback
// cannot wander off-course when traffic, weather or the origin has changed.
const stride=21,rate=12
export class Replay{
 private bytes=new Uint8Array(rate*180*stride)
 private data=new DataView(this.bytes.buffer)
 count=0
 record(d:Driver,input:Controls){
  const v=this.data,i=this.count*stride
  if(i>=v.byteLength)return false
  v.setInt32(i,Math.round(d.x*100),true)
  v.setInt32(i+4,Math.round(d.z*100),true)
  v.setInt32(i+8,Math.round(d.y*100),true)
  v.setInt16(i+12,Math.round(Math.atan2(Math.sin(d.a),Math.cos(d.a))*10000),true)
  v.setInt8(i+14,Math.round(d.pitch*100));v.setInt8(i+15,Math.round(d.roll*100))
  v.setInt8(i+16,Math.round(input.turn*127));v.setUint8(i+17,Math.round(input.gas*255))
  v.setUint8(i+18,Math.round(input.brake*255));v.setUint8(i+19,Number(input.slide)+2*Number(input.boost))
  v.setUint8(i+20,d.gear)
  this.count++
  return true
 }
 sample(seconds:number){
  const frame=seconds*rate,i=Math.floor(frame),t=frame-i
  if(i<0||i>=this.count)return
  const a=i*stride,b=Math.min(i+1,this.count-1)*stride,v=this.data
  const position=(k:number)=>(v.getInt32(a+k,true)*(1-t)+v.getInt32(b+k,true)*t)/100
  const tilt=(k:number)=>(v.getInt8(a+k)*(1-t)+v.getInt8(b+k)*t)/100
  const yaw=v.getInt16(a+12,true)/10000,delta=v.getInt16(b+12,true)/10000-yaw
  return {x:position(0),y:position(8),z:position(4),a:yaw+t*Math.atan2(Math.sin(delta),Math.cos(delta)),pitch:tilt(14),roll:tilt(15)}
 }
 pack(){return this.bytes.slice(0,this.count*stride)}
 restore(bytes:Uint8Array){
  if(bytes.length>this.bytes.length||bytes.length%stride)throw Error('Invalid replay')
  this.bytes.set(bytes);this.count=bytes.length/stride
 }
}
