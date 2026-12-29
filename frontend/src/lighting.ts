import * as T from 'three/webgpu'
import {uniform,mix,normalWorldGeometry} from 'three/tsl'

// Diffuse irradiance of the panorama, integrated once for each pole. The
// cosine weights include the solid angle of an equirectangular pixel.
// Rough leaves and distant slopes need no per-fragment cube-map lookup.
const sky=uniform(new T.Vector3()),ground=uniform(new T.Vector3())
export const roughSky=mix(ground,sky,normalWorldGeometry.y.mul(.5).add(.5))
export function prepareSky(hdr:T.DataTexture,low:boolean){
 const {width,height,data}=hdr.image
 if(!data||hdr.type!==T.HalfFloatType)throw Error('Expected decoded half-float sky')
 const weights=[0,0],poles=[sky.value,ground.value]
 for(const p of poles)p.setScalar(0)
 for(let y=0;y<height;y+=4){
  const theta=Math.PI*(y+.5)/height,i=theta<Math.PI/2?0:1
  const w=Math.abs(Math.cos(theta))*Math.sin(theta),p=poles[i]
  for(let x=(y/4)%4;x<width;x+=4){
   const k=(y*width+x)*4
   p.x+=T.DataUtils.fromHalfFloat(data[k])*w
   p.y+=T.DataUtils.fromHalfFloat(data[k+1])*w
   p.z+=T.DataUtils.fromHalfFloat(data[k+2])*w
   weights[i]+=w
  }
 }
 for(const [i,p] of poles.entries())p.divideScalar(weights[i]||1)
 // Build the first mip in linear HDR before Three creates the reflection
 // probe. A 1024-wide panorama uses 256-wide cube faces on small devices.
 if(!low||width!==2048||height!==1024)return
 const half=new Uint16Array(width*height)
 const {fromHalfFloat:read,toHalfFloat:write}=T.DataUtils
 const stride=width*4
 let dst=0
 for(let y=0;y<height;y+=2)for(let x=0;x<width;x+=2){
  const offset=y*stride+x*4
  for(let i=offset;i<offset+3;i++){
   const a=read(data[i])+read(data[i+4])
   const b=read(data[i+stride])+read(data[i+stride+4])
   half[dst++]=write((a+b)*.25)
  }
  half[dst++]=data[offset+3]
 }
 hdr.image={data:half,width:width/2,height:height/2}
 hdr.needsUpdate=true
}
