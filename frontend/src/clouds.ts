import * as T from 'three/webgpu'
import {texture,vec2,vec3,uniform,positionWorld,cameraPosition,float,smoothstep,mix,fract,sin,cos,varying,uv} from 'three/tsl'
import {random} from './grove'

// Wrap a horizon of overlapping cumulus towers. Store projected relief,
// not colours, so the lit side follows the actual sun or moon.
function cloudBank(){
 const width=2048,height=512,depth=new Float32Array(width*height),rng=random(7727)
 function puff(x:number,y:number,r:number,stretch:number,z:number){
  const base=Math.max(0,Math.floor(y-r)),top=Math.min(height,Math.ceil(y+r))
  for(let j=base;j<top;j++){
   const span=Math.sqrt(Math.max(0,r*r-(j-y)**2))
   for(let i=Math.ceil(x-span*stretch);i<=x+span*stretch;i++){
    const k=j*width+(i&(width-1)),dx=(i-x)/stretch
    depth[k]=Math.max(depth[k],z+Math.sqrt(Math.max(0,span*span-dx*dx)))
   }
  }
 }
 for(let b=0;b<36;b++){
  const x=b*width/36+rng()*32,y=16+rng()*27,h=12+rng()**2*78
  for(let n=0;n<16;n++){
   const t=rng()*2-1,peak=(1-Math.abs(t))*h
   const px=x+t*(h*.65+20),py=y+rng()*peak,r=6+rng()*(8+peak*.35)
   puff(px,py,r,1.14,1)
   for(let i=0;i<9;i++){
    const angle=rng()*Math.PI*2
    puff(px+Math.cos(angle)*r,py+Math.sin(angle)*r*.91,r*(.14+.32*rng()),1.12,r*.18)
   }
  }
  puff(x,y-6,h*.14+4,5,3)
 }
 for(let i=0;i<85;i++)puff(rng()*width,70+rng()*245,1+rng()*4,3+rng()*7,0)
 const pixels=new Uint8Array(width*height*4)
 for(let j=0;j<height;j++)for(let i=0;i<width;i++){
  const k=j*width+i,index=k*4
  const dx=depth[j*width+((i+2)&(width-1))]-depth[j*width+((i-2)&(width-1))]
  const dy=(depth[k+2*width]??0)-(depth[k-2*width]??0)
  const norm=127/Math.hypot(dx,dy,4)
  pixels[index]=128-dx*norm
  pixels[index+1]=128-dy*norm
  pixels[index+2]=Math.min(255,depth[k]*11)
  // Smooth feathered alpha ramp from projected relief thickness so cloud edges
  // stay fluffy and anti-aliased instead of stair-stepped binary cutouts.
  pixels[index+3]=depth[k]>0?Math.min(255,Math.round(Math.pow(Math.min(1,depth[k]/4.2),.72)*255)):0
 }
 const map=new T.DataTexture(pixels,width,height)
 map.wrapS=T.RepeatWrapping;map.magFilter=T.LinearFilter
 map.generateMipmaps=true;map.minFilter=T.LinearMipmapLinearFilter;map.needsUpdate=true
 return map
}
function weatherMap(){
 const size=256,rng=random(112),noise=Uint8Array.from({length:size*size},()=>rng()*255)
 const map=new T.DataTexture(noise,size,size,T.RedFormat)
 map.wrapS=map.wrapT=T.RepeatWrapping;map.magFilter=T.LinearFilter
 map.generateMipmaps=true;map.minFilter=T.LinearMipmapLinearFilter;map.needsUpdate=true
 return map
}
// Smooth periodic fBM noise for high-altitude cirrus streaks (zero ring artifacts).
function cirrusMap(){
 const size=256,rng=random(449),out=new Float32Array(size*size)
 for(const [grid,weight] of [[6,.45],[12,.30],[24,.17],[48,.08]]){
  const cells=new Float32Array(grid*grid)
  for(let i=0;i<cells.length;i++)cells[i]=rng()
  for(let y=0;y<size;y++){
   const fy=y*grid/size,b=Math.floor(fy),v=fy-b,sv=v*v*(3-2*v)
   const y0=b%grid,y1=(y0+1)%grid
   for(let x=0;x<size;x++){
    const fx=x*grid/size,a=Math.floor(fx),u=fx-a,su=u*u*(3-2*u)
    const x0=a%grid,x1=(x0+1)%grid
    const top=cells[y0*grid+x0]*(1-su)+cells[y0*grid+x1]*su
    const bot=cells[y1*grid+x0]*(1-su)+cells[y1*grid+x1]*su
    out[y*size+x]+=(top*(1-sv)+bot*sv)*weight
   }
  }
 }
 const data=Uint8Array.from(out,v=>Math.max(0,Math.min(255,Math.round(v*255))))
 const map=new T.DataTexture(data,size,size,T.RedFormat)
 map.wrapS=map.wrapT=T.RepeatWrapping;map.magFilter=T.LinearFilter
 map.generateMipmaps=true;map.minFilter=T.LinearMipmapLinearFilter;map.needsUpdate=true
 return map
}
const noise=weatherMap(),cirrusNoise=cirrusMap(),bank=cloudBank(),cover=uniform(.5),drift=uniform(new T.Vector2())
export const cloudOrigin=uniform(new T.Vector2())
const wind=positionWorld.xz.add(cloudOrigin).div(8192).add(drift)
const shade=texture(noise,wind).r
export const cloudLight=varying(float(1).sub(smoothstep(cover,cover.add(.32),shade).mul(.17)))

export function clouds(){
 const mat=new T.MeshBasicNodeMaterial({side:T.BackSide,depthWrite:false,fog:false})
 const sun=uniform(new T.Vector3()),moon=uniform(new T.Vector3())
 const lightLevel=uniform(1),warm=uniform(0),phase=uniform(0),flash=uniform(0),rotation=uniform(0)
 const air=uniform(1),incident=uniform(new T.Vector3(1,1,1)),wet=uniform(0)
 const lightning=uniform(new T.Vector3(0,1,0))
 const ray=positionWorld.sub(cameraPosition).normalize(),angle=ray.dot(sun).max(0)
 const height=smoothstep(-.10,.52,ray.y.mul(air)),west=angle.pow(3)
 const day=mix(vec3(.36,.86,1.42),vec3(.012,.155,.61),height)
 const evening=mix(vec3(1.78,.48,.16),vec3(.095,.092,.38),height)
 const night=mix(vec3(.104,.152,.265),vec3(.008,.021,.088),height)
 const horizon=mix(night,mix(day,evening,warm),lightLevel)
  .add(incident.mul(vec3(1.08,.58,.29)).mul(warm).mul(west.mul(1.55).add(.24)).mul(height.oneMinus()))
 const s=sin(rotation),c=cos(rotation)
 const starsUV=vec3(ray.x.mul(c).sub(ray.y.mul(s)),ray.x.mul(s).add(ray.y.mul(c)),ray.z).mul(160)
 const hash=fract(sin(starsUV.floor().dot(vec3(12.9898,78.233,39.419))).mul(43758.54))
 const stars=smoothstep(.965,1,hash).mul(smoothstep(.04,.25,fract(starsUV).sub(.5).length()).oneMinus())
  .mul(lightLevel.oneMinus()).mul(smoothstep(.04,.22,ray.y))
 const local=ray.sub(moon).div(.022),disk=local.length()
 const limb=float(1).sub(disk.mul(disk)).max(0).sqrt()
 const lit=limb.mul(cos(phase).negate())
  .add(local.dot(vec3(moon.y,moon.x.negate(),0)).mul(sin(phase)))
 // Sample coarse basalt plains and smaller bright highlands in the
 // rotating lunar frame. Cloud thickness controls the transmitted halo.
 const lunarUV=vec2(local.x.mul(moon.y).sub(local.y.mul(moon.x)),local.z).add(.73)
 const maria=texture(noise,lunarUV.mul(.017)).r.mul(.76).add(texture(noise,lunarUV.mul(.056)).r.mul(.24))
 const lunarLight=cos(phase).oneMinus().mul(.5).mul(lightLevel.oneMinus()).mul(smoothstep(-.06,.10,moon.y))
 const lunarAngle=ray.dot(moon).max(0)
 const halo=lunarAngle.pow(21).mul(.12).add(lunarAngle.pow(275).mul(.34)).add(lunarAngle.pow(1550).mul(.52))
 const lunar=vec3(.94,.96,1).mul(smoothstep(.94,1,disk).oneMinus()).mul(lightLevel.oneMinus())
  .mul(smoothstep(-.05,.1,lit).mul(limb.mul(1.12).add(.71)).mul(smoothstep(.28,.67,maria).mul(.62).add(.38)).add(.018))
 const sunbeam=incident.mul(mix(vec3(1),vec3(1.06,.71,.38),warm))
 const solar=sunbeam.mul(angle.pow(14).mul(.52).add(angle.pow(290).mul(2.45))
  .add(smoothstep(.99933,.99942,angle).mul(26))).mul(smoothstep(-.07,.01,sun.y))
  .mul(smoothstep(.14,.8,wet).oneMinus())
 // Subtle elongated high-altitude trade-wind cirrus wisps (smooth fBM, zero self-warp rings).
 const highUV=ray.xz.div(ray.y.max(0).add(.24)).mul(.018).add(vec2(drift.x.mul(.45),drift.y.mul(-.25)))
 const cirrusA=texture(cirrusNoise,highUV.mul(vec2(.95,.28))).r
 const cirrusB=texture(cirrusNoise,highUV.mul(vec2(2.3,.68)).add(vec2(.37,.19))).r
 const cirrusMask=smoothstep(.46,.88,cirrusA.mul(.68).add(cirrusB.mul(.32))).mul(smoothstep(.08,.30,ray.y)).mul(.28)
 const cirrusCol=mix(mix(vec3(.24,.34,.52),vec3(1.42,1.46,1.42),lightLevel),vec3(2.05,.96,.58),warm.mul(.75))
 const skyWithCirrus=mix(horizon.add(stars).add(lunar),cirrusCol.add(sunbeam.mul(angle.pow(8).mul(.36))),cirrusMask.mul(wet.oneMinus()))
 // Sphere UVs give continuous texture derivatives even at longitude zero.
 const sheet=vec2(uv().x.add(drift.x.mul(.2)),uv().y.sub(.5).mul(2))
 const wash=texture(noise,sheet.mul(vec2(2.8,.68))).r.sub(.5)
 const fleck=texture(noise,sheet.mul(vec2(9.6,2.4))).r.sub(.5)
 const curl=wash.mul(.006).add(fleck.mul(.0023))
 const cloud=texture(bank,sheet.add(vec2(curl.mul(.37),curl)))
 const side=ray.z.mul(sun.x).sub(ray.x.mul(sun.z))
 const relief=cloud.g.sub(.5).mul(1.32).add(cloud.r.sub(.5).mul(side)).add(sheet.y.mul(1.46)).sub(cloud.b.mul(.29)).add(wash.mul(.19)).add(fleck.mul(.1))
 const shine=smoothstep(-.06,.20,relief).mul(.5).add(smoothstep(.27,.55,relief).mul(.5))
 const sunny=mix(vec3(.36,.48,.76),vec3(1.62,1.58,1.42),shine)
 const blush=mix(vec3(.24,.17,.42),vec3(3.05,1.02,.48),shine)
 const rim=cloud.b.oneMinus().mul(angle.pow(11).mul(3.1).add(west.mul(.78)))
 const lining=mix(sunny,blush,warm).mul(lightLevel.mul(.94).add(.071))
  .add(sunbeam.mul(rim).mul(lightLevel))
 const edgeSoft=smoothstep(.06,.66,cloud.a.add(wash.mul(.42)).add(fleck.mul(.24)))
 const opacity=edgeSoft.mul(smoothstep(-.06,.05,ray.y)).mul(smoothstep(.98,1,angle).mul(.62).oneMinus())
 const clear=mix(skyWithCirrus,lining,opacity).add(solar.mul(opacity.mul(.96).oneMinus()))
 // A low shelf and a deeper, independently drifting broken ceiling.
 // A lightning pulse illuminates a local patch behind the shelf.
 const ceiling=ray.xz.div(ray.y.max(0).add(.24)).mul(.019).add(drift)
 const squall=texture(noise,ceiling).r.mul(.63).add(texture(noise,ceiling.mul(3)).r.mul(.26))
  .add(texture(noise,ceiling.mul(8)).r.mul(.11))
 const shelf=smoothstep(.19,.80,squall)
 const curtain=mix(vec3(.034,.062,.126),vec3(.27,.39,.54),shelf)
 const storm=mix(curtain,vec3(.36,.53,.62),height.oneMinus().mul(.58))
  .mul(lightLevel.mul(.89).add(.096))
 const veil=smoothstep(.17,.88,squall).mul(wet).max(opacity.mul(.86))
 const silver=vec3(.39,.62,1).mul(lunarLight).mul(halo).mul(veil.mul(.87).oneMinus())
 const strike=ray.dot(lightning).max(0).pow(11).mul(5.2).add(.22)
  .mul(shelf.mul(.86).add(.32)).mul(vec3(.74,.86,1)).mul(flash)
 mat.colorNode=mix(clear,storm,smoothstep(.02,1,wet).mul(.97)).add(silver).add(strike)
 const mesh=new T.Mesh(new T.SphereGeometry(12000,80,48),mat)
 mesh.renderOrder=100
 return {mesh,wet,cover,drift,sun,moon,phase,rotation,lightLevel,warm,flash,air,incident,lightning}
}
