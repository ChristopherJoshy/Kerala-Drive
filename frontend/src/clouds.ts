import * as T from 'three/webgpu'
import {texture3D,vec3,vec4,uniform,positionWorld,cameraPosition,float,smoothstep,mix,fract,sin,cos,varying} from 'three/tsl'
import {random} from './grove'
import {horizonCurvature,rayleighDepth} from './daylight'

// Tileable 3D value noise, prepared once. March a slab above the camera and
// accumulate front-to-back transmittance. Opaque terrain rejects covered pixels.
function density(){
 const size=64,field=new Uint8Array(size**3)
 const r=random(93)
 for(let i=0;i<field.length;i++)field[i]=r()*255
 const t=new T.Data3DTexture(field,size,size,size)
 t.format=T.RedFormat;t.minFilter=t.magFilter=T.LinearFilter
 t.wrapS=t.wrapT=t.wrapR=T.RepeatWrapping;t.needsUpdate=true
 return t
}
const cover=uniform(.5),drift=uniform(new T.Vector2()),map=density()
export const cloudOrigin=uniform(new T.Vector2())
// Use the same moving density field for ground shade and sky. Sample the
// broad shadow once per vertex to avoid another per-pixel cloud march.
const uv=positionWorld.xz.add(cloudOrigin).div(8192).add(drift)
const shade=texture3D(map,vec3(uv.x,.138,uv.y)).r
export const cloudLight=varying(float(1).sub(smoothstep(cover,cover.add(.26),shade).mul(.23)))
export function clouds(low:boolean){
 const mat=new T.MeshBasicNodeMaterial({side:T.BackSide,depthWrite:false,fog:false})
 const sun=uniform(new T.Vector3()),moon=uniform(new T.Vector3())
 const lightLevel=uniform(1),warm=uniform(0),phase=uniform(0),flash=uniform(0),rotation=uniform(0)
 const ray=positionWorld.sub(cameraPosition).normalize()
 // A curved shell keeps cloud detail finite and round at the horizon.
 const inv=ray.y.max(0).mul(.73).add(.27).reciprocal()
 const wet=uniform(0)
 const angle=ray.dot(sun)
 const azimuth=angle.max(0)
 let opacity=float(0).add(0),light=float(0).add(0)
 // Integrate the same cloud volume with wider steps on small devices.
 // Preserve transmittance instead of halving the apparent cloud density.
 const steps=low?4:7
 for(let j=0;j<steps;j++){
  const t=(j+.5)/steps,i=t*7-.5
  const p=ray.mul(inv.mul(.079+.0022*i)).add(vec3(drift.x,.13+i*.0027,drift.y))
  const a=texture3D(map,p).r
  const n=a.mul(.64).add(texture3D(map,p.mul(2.8)).r.mul(.25)).add(texture3D(map,p.mul(7.6)).r.mul(.11))
  const alpha=1-Math.pow(1-Math.sin(t*Math.PI)*.66,7/steps)
  const integral=smoothstep(cover,cover.add(.22),n).mul(alpha)
  const weight=opacity.oneMinus().mul(integral)
  light=light.add(weight.mul(.18+i*.17))
  opacity=opacity.add(weight)
 }
 const height=smoothstep(-.04,.49,ray.y)
 const silver=azimuth.pow(7).mul(.65).add(.17).mul(opacity.oneMinus())
 const depth=light.div(opacity.max(.01)).add(silver).clamp()
 const clouds=mix(vec3(.145,.204,.289),vec3(1.62,1.55,1.46),depth)
 const night=mix(vec3(.017,.034,.065),vec3(.0018,.004,.015),height)
 // Single scattering with Beer-Lambert extinction. Integrate optical
 // depth on the sky vertices and evaluate the angular phase per pixel.
 const air=uniform(1),incident=uniform(new T.Vector3(1,1,1))
 const elevation=ray.y.max(0)
 const mass=air.div(elevation.mul(elevation).add(horizonCurvature).sqrt())
 const scatter=varying(vec3(...rayleighDepth).mul(mass.negate()).exp().oneMinus())
 const angular=angle.mul(angle).add(1).mul(3/(16*Math.PI))
 const daylight=scatter.mul(angular.mul(21)).mul(incident)
 const sunset=incident.mul(warm).mul(height.oneMinus()).mul(azimuth.mul(1.55).add(.23))
 const horizon=mix(night,mix(daylight,vec3(.36,.44,.54),wet.mul(.78)),lightLevel).add(sunset)
 // Sample a sky-fixed star field. Rotate around the celestial pole instead
 // of putting points on the camera or generating new speckles per frame.
 const s=sin(rotation),c=cos(rotation)
 const sphere=vec3(ray.x.mul(c).sub(ray.y.mul(s)),ray.x.mul(s).add(ray.y.mul(c)),ray.z).mul(165)
 const hash=fract(sin(sphere.floor().dot(vec3(12.9898,78.233,39.419))).mul(43758.54))
 const stars=smoothstep(.972,1,hash).mul(smoothstep(.05,.225,fract(sphere).sub(.5).length()).oneMinus())
  .mul(lightLevel.oneMinus()).mul(smoothstep(.03,.24,ray.y))
 const glare=incident.mul(azimuth.pow(24).mul(.26).add(azimuth.pow(540).mul(2.1))
  .add(smoothstep(.99988,.99993,azimuth).mul(24))).mul(smoothstep(-.07,.01,sun.y))
 const local=ray.sub(moon).div(.019)
 const disk=local.length()
 const lit=float(1).sub(disk.mul(disk)).max(0).sqrt().mul(cos(phase).negate())
  .add(local.dot(vec3(moon.y,moon.x.negate(),0)).mul(sin(phase)))
 const lunar=vec3(.8,.9,1).mul(smoothstep(.92,1,disk).oneMinus()).mul(smoothstep(-.06,.04,lit).mul(2.7).add(.032))
  .mul(smoothstep(-.02,.06,moon.y)).mul(lightLevel.oneMinus())
 const sky=horizon.add(stars.add(lunar).add(glare).mul(wet.oneMinus()))
 const lining=mix(clouds,vec3(.18,.235,.29).add(depth.mul(.39)),wet)
  .mul(lightLevel.mul(.98).add(.02)).add(sunset.mul(.49)).add(flash.mul(1.45))
 mat.colorNode=mix(sky,lining,opacity.mul(smoothstep(-.035,.15,ray.y))).add(flash.mul(.5))
 const mesh=new T.Mesh(new T.SphereGeometry(12000,48,64),mat)
 mesh.renderOrder=100
 return {mesh,wet,cover,drift,sun,moon,phase,rotation,lightLevel,warm,flash,air,incident}
}
