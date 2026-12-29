import {buildTile,buildTerrain,type Chunk,type Surface} from './worldGeometry'
import {Archive} from './archive'
import {cloudLight,cloudOrigin} from './clouds'
import {Barriers} from './contact'
import {streetBoards} from './wayfinding'
import {dispose,splitBlocks,onlySoil} from './districtGeometry'
import {WallCuller,wallFaces} from './visibility'
import {finishes} from './materials'
import {vehicleLights} from './vehicles'
import * as T from 'three/webgpu'
import {KTX2Loader} from 'three/addons/loaders/KTX2Loader.js'
import {Atlas,cell,signalPhase} from './map'

import {viewer,reach,setPlantRange,plantWetness,grove,trimGrove,random,woods,meadow} from './grove'
import {roughSky} from './lighting'
import {depressions,fieldSize,period} from './surface'
import {bands,tileDistance} from './terrain'
import {screenUV,cameraPosition,normalWorld,vec2,positionLocal,modelPosition,varying,fwidth,uv,texture as sample,normalView,positionWorld,vec3,vec4,cameraViewMatrix,sin,uniform,reflector,smoothstep,mix,attribute,float,normalMap,fract,abs} from 'three/tsl'
import {worldClock} from './clock'
import {download} from './downloads'
const time=uniform(0)
const textures=new T.LoadingManager()
const texture=new T.TextureLoader(textures)
// Albedo is sRGB. Normal and packed ambient occlusion / roughness /
 // metalness are data, sampled in linear space. Reuse maps across batches.
const maps=new Map<string,T.Texture>()
export async function prepareMaps(renderer:T.WebGPURenderer,low:boolean,adaptive:boolean){
 const compact=import.meta.glob('../textures/*.ktx2',{query:'?url',import:'default',eager:true})
 const full=import.meta.glob('../textures/2k/*.ktx2',{query:'?url',import:'default',eager:true})
 // In adaptive modes keep the road directly below the camera at 2K.
 // Other surfaces keep the same scanned material and complete mip chain.
 const sources=low||adaptive||!Object.keys(full).length?compact:full
 if(!Object.keys(sources).length)return
 const loader=new KTX2Loader().setTranscoderPath('/basis/').setWorkerLimit(2).detectSupport(renderer)
 try{
  // Keep a bounded number of downloads and transcodes in flight. In
  // particular, avoid a burst of all 25 large maps on a mobile connection.
  const queue=Object.entries(sources).map(([file,url])=>{
   const name=file.split('/').at(-1)!
   const road=!low&&adaptive&&name.startsWith('asphalt_02')
   return {file,url:road?full['../textures/2k/'+name]??url:url,job:download()}
  }).values()
  async function load(){
   for(const {file,url,job} of queue){
    const name=file.split('/').at(-1)!.slice(0,-5)
    const data=/_(arm|Rough|nor_gl)$/.test(name)
    try{
     const map=await loader.loadAsync(url as string,job.progress).catch(()=>{
      // Retry the compact version of the same PBR scan before using JPEG.
      const alt=compact['../textures/'+name+'.ktx2']
      return loader.loadAsync((alt??url) as string,job.progress)
     })
     map.colorSpace=data?T.NoColorSpace:T.SRGBColorSpace
     map.wrapS=map.wrapT=T.RepeatWrapping
     map.anisotropy=data?4:low?8:16
     renderer.initTexture(map)
     maps.set(name,map)
    }catch{console.warn('Using source texture',name)}finally{job.finish()}
   }
  }
  await Promise.all(Array.from({length:low?3:5},load))
 }finally{loader.dispose()}
}
function materialMap(name:string,albedo=false){
 let map=maps.get(name)
 if(!map){
  map=texture.load('/'+name+'.jpg')
  if(albedo)map.colorSpace=T.SRGBColorSpace
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.anisotropy=albedo?8:4
  maps.set(name,map)
 }
 return map
}
function surface(name:string){
 const map=materialMap(name==='gravel_road'?name:name+'_Diffuse',true)
 const arm=materialMap(name+'_arm')
 const normalMap=materialMap(name+'_nor_gl')
 // The gravel ARM file has an empty green channel. Keep its occlusion
 // and sample the standalone roughness scan.
 const roughnessMap=name==='gravel_road'?materialMap('gravel_road_Rough'):arm
 return new T.MeshStandardMaterial({map,normalMap,aoMap:arm,roughnessMap,
  normalScale:new T.Vector2(.62,.62),vertexColors:true,side:T.DoubleSide})
}
function facade(){
 const t=texture.load('/facades.png')
 t.colorSpace=T.SRGBColorSpace;t.anisotropy=8
 return t
}
const waterOrigin=uniform(new T.Vector2())
const moisture=uniform(0),runoff=uniform(0)
const lightsOn=uniform(0),rainfall=uniform(0)
const ripple=uniform(new T.Vector4(0,0,0,0))
function illuminatedFacades(){
 const atlas=facade()
 const mat=new T.MeshStandardNodeMaterial({map:atlas,side:T.DoubleSide,vertexColors:true})
 const texel=sample(atlas)
 const local=fract(uv().mul(vec2(2,4)))
 const panes=smoothstep(.08,.14,local.y).mul(smoothstep(.61,.7,local.y).oneMinus())
  .mul(smoothstep(.028,.07,local.x)).mul(smoothstep(.93,.98,local.x).oneMinus())
 const wallUV=uv().mul(vec2(4,5))
 const plaster=sample(materialMap('concrete_wall_004_arm'),wallUV)
 const windows=smoothstep(.014,.074,texel.g).oneMinus().mul(panes)
 mat.roughnessNode=mix(plaster.g.mul(float(.99).sub(moisture.mul(.28))),.13,windows)
 mat.aoNode=plaster.r
 mat.normalNode=normalMap(sample(materialMap('concrete_wall_004_nor_gl'),wallUV),vec2(.21).mul(windows.oneMinus()))
 const occupied=smoothstep(.38,.62,sample(fieldMap,worldXZ.div(64).add(positionWorld.y.mul(.006))).r)
 const blinds=sin(local.y.mul(102)).mul(.11).add(.89)
 mat.emissiveNode=vec3(1.18,.57,.21).mul(windows).mul(lightsOn).mul(occupied).mul(blinds)
 return mat
}
const fieldMap=new T.DataTexture(depressions,fieldSize,fieldSize,T.RedFormat)
fieldMap.wrapS=fieldMap.wrapT=T.RepeatWrapping
fieldMap.generateMipmaps=true;fieldMap.magFilter=T.LinearFilter;fieldMap.minFilter=T.LinearMipMapLinearFilter;fieldMap.needsUpdate=true
const worldXZ=positionWorld.xz.add(waterOrigin)
const basins=sample(fieldMap,worldXZ.div(period).add(.5/fieldSize)).r
const pooling=smoothstep(.91,1.03,basins.add(runoff.mul(.41))).mul(runoff.mul(3).min(1))
function soil(distant=false,rural=false){
 // Scale-independent granular detail over the coloured WorldCover mesh.
 const noise=new Uint8Array(256*256),rng=random(392)
 for(let i=0;i<noise.length;i++)noise[i]=Math.floor(rng()*255)
 const map=new T.DataTexture(noise,256,256,T.RedFormat)
 map.wrapS=map.wrapT=T.RepeatWrapping
 map.generateMipmaps=true;map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipMapLinearFilter;map.needsUpdate=true
 const m=new T.MeshStandardNodeMaterial({roughness:1})
 const parent=attribute('parentGrid','vec4'),data=attribute('crop','vec4')
 const distance=positionLocal.xz.add(modelPosition.xz).sub(viewer.xz).length()
 const range=distance.div(data.y)
 const blend=smoothstep(.64,.94,range)
 // Recess each coarser layer under the closer one until the two grids
 // converge on the same heights, tints and UVs in the overlap.
 const recess=smoothstep(.15,.24,range).oneMinus().mul(data.y).mul(.13).mul(smoothstep(320,1280,data.y))
 m.positionNode=positionLocal.add(vec3(0,parent.w.mul(blend).sub(recess),0))
 m.maskNode=positionWorld.xz.sub(viewer.xz).length().lessThan(data.y.mul(.98))
 const grain=sample(map,uv().mul(.41)).r
 const clump=sample(map,uv().mul(.037)).r
 const soilTint=sample(map,uv().mul(.0043)).r
 const base=vec3(grain.mul(.58).add(clump.mul(.65)).add(soilTint.mul(.88)).add(.03)).mul(mix(vec3(.88,1,.72),vec3(1.22,.92,.76),soilTint))
 const v=varying(mix(attribute('color','vec3'),parent.rgb,blend))
 const relief=sample(map,uv().mul(.0015)).r.mul(.64).add(sample(map,uv().mul(.0074)).r.mul(.36))
 const broken=mix(vec3(.7,.85,.77),vec3(1.31,1.29,1.13),relief)
 const hillside=base.mul(v).mul(broken).mul(cloudLight)
 const drySoil=grain.mul(.12).add(clump.mul(.08)).add(.79).sub(moisture.mul(.22))
 if(distant){
  m.envNode=roughSky
  m.colorNode=hillside
  m.roughnessNode=drySoil
  return m
 }
 const pavement=materialMap('concrete_pavement_02_Diffuse',true)
 const beach=materialMap('red_sand_Diffuse',true)
 const flat=smoothstep(.91,.991,normalWorld.y.abs())
 const town=smoothstep(.27,.74,data.z).mul(flat)
 const sand=smoothstep(.25,.68,data.w).mul(flat)
 const pavingUV=uv().mul(2.6),sandUV=uv().mul(3.8)
 const urban=sample(pavement,pavingUV).rgb.mul(2.1).add(.24)
 const hard=town.max(sand)
 // Rural soil uses its own scan at a 3.6 m repeat. Macro tint and mapped
 // cover still control the biome, with matching relief through the blend.
 const earthUV=uv().mul(3.05)
 const earth=sample(materialMap('brown_mud_02_Diffuse',true),earthUV).rgb
 const earthNormal=sample(materialMap('brown_mud_02_nor_gl'),earthUV)
 const earthArm=sample(materialMap('brown_mud_02_arm'),earthUV)
 const earthTint=base.mul(earth.g.mul(3.6).add(.68))
 // Uniform rural tiles never blend pavement or sand. Keep those six
 // texture reads out of their compiled shader entirely.
 const reliefMap=rural?earthNormal:mix(mix(earthNormal,
  sample(materialMap('concrete_pavement_02_nor_gl'),pavingUV),town),sample(materialMap('red_sand_nor_gl'),sandUV),sand)
 const arm=rural?earthArm:mix(mix(earthArm,
  sample(materialMap('concrete_pavement_02_arm'),pavingUV),town),sample(materialMap('red_sand_arm'),sandUV),sand)
 const ground=rural?earthTint:mix(mix(earthTint,urban,town),sample(beach,sandUV).rgb.mul(1.74).add(.08),sand)
 const field=smoothstep(.22,.78,data.x).mul(varying(blend).oneMinus()).mul(flat)
 const y=uv().y.mul(11),x=uv().x.mul(11),a=x.add(y.mul(.24)),b=y.sub(x.mul(.24))
 const across=abs(fract(a.div(43)).sub(.5)).mul(43)
 const along=abs(fract(b.div(68)).sub(.5)).mul(68)
 // Suppress rice rows before their spacing becomes subpixel at grazing angles.
 const footprint=fwidth(a).max(fwidth(b))
 const resolved=smoothstep(.4,2.8,footprint).oneMinus()
 const bund=smoothstep(.22,.54,across.min(along)).oneMinus().mul(resolved)
 const channel=smoothstep(.64,1.41,across.min(along)).oneMinus().mul(resolved).sub(bund).max(0)
 const leaf=sin(a.mul(12.3).add(clump.mul(2))).mul(.22).mul(smoothstep(.07,.32,fwidth(a)).oneMinus()).add(.8).add(grain.mul(.42))
 const wet=channel.add(smoothstep(.77,1.19,leaf).oneMinus().mul(.42)).mul(field).clamp()
 const rice=mix(vec3(.92,1.22,.53).mul(leaf),vec3(.47,.32,.14),bund)
 const mud=smoothstep(.38,.77,basins.add(clump.mul(.16))).mul(moisture).mul(smoothstep(50,190,positionWorld.xz.sub(viewer.xz).length()).oneMinus()).mul(field.oneMinus()).mul(town.oneMinus())
 const far=smoothstep(178,293,positionWorld.xz.sub(viewer.xz).length())
 // Use the two vertical projections of the scanned cliff texture on
 // steep slopes. World UVs keep the cut continuous across terrain tiles.
 const rockMap=materialMap('rock_face_03_Diffuse',true)
 const stone=mix(sample(rockMap,vec2(uv().x.mul(11),positionWorld.y).div(5.2)).rgb,
  sample(rockMap,vec2(uv().y.mul(11),positionWorld.y).div(5.2)).rgb,smoothstep(.3,.78,normalWorld.x.abs()))
 const cliff=smoothstep(.61,.91,normalWorld.y.abs()).oneMinus()
 const bank=mix(mix(ground.mul(v),earth.mul(grain.add(.48)),mud.mul(.84)),stone.mul(vec3(.93,.83,.71)),cliff)
 const damp=mix(bank.mul(cloudLight),hillside,far)
 const water=wet.max(pooling.mul(smoothstep(.986,.999,abs(normalWorld.y)))).mul(smoothstep(130,265,positionWorld.xz.sub(viewer.xz).length()).oneMinus())
 m.colorNode=mix(damp,mix(rice,vec3(.19,.33,.73),wet).mul(v),field).mul(float(1).sub(water.mul(.55)))
 const detail=far.oneMinus().mul(field.oneMinus())
 m.aoNode=mix(float(1),arm.r,detail)
 m.normalNode=normalMap(reliefMap,vec2(.28).add(hard.mul(.36)).mul(far.oneMinus()).mul(water.oneMinus()))
 m.roughnessNode=mix(mix(drySoil,arm.g.sub(moisture.mul(.23)),detail).max(.32),.09,water)
 return m
}
// Expanding capillary waves from individual raindrops. Screen derivatives
// fade them before their crests become subpixel glints.
function rainRipples(){
 const grid=worldXZ.mul(2)
 const seed=sample(fieldMap,grid.floor().add(.5).div(fieldSize)).r
 const phase=fract(time.mul(2.4).add(seed.mul(43)))
 const center=fract(grid).sub(.5)
 const r=center.length()
 const ring=phase.mul(.45).sub(r)
 const strength=smoothstep(0,.13,ring.abs()).oneMinus().mul(phase.oneMinus())
  .mul(smoothstep(.04,.22,fwidth(grid).length()).oneMinus()).mul(rainfall)
 return center.mul(sin(ring.mul(43))).mul(strength)
}
function waves(){
 const sea=new T.MeshStandardNodeMaterial({roughness:.19,side:T.DoubleSide})
 const mirror=reflector({resolutionScale:.32,bounces:false,samples:0})
 const plane=uniform(-9999)
 // Use the same 128 m period as the floating origin, including wind drift.
 const swell=sample(fieldMap,worldXZ.mul(5/128).add(vec2(time.mul(.012),time.mul(.006)))).r
 const riffle=sample(fieldMap,worldXZ.mul(26/128).sub(vec2(time.mul(.031),time.mul(.017)))).r
 const detail=sample(fieldMap,worldXZ.mul(63/128).add(vec2(time.mul(.075),time.mul(.035)))).r
 const wind=rainfall.mul(.68).add(.72)
 const wave=vec2(riffle.sub(.5).mul(.29).add(swell.sub(.5).mul(.24)),
  detail.sub(.5).mul(.24).add(riffle.sub(.5).mul(.17))).mul(wind)
 const d=positionWorld.xz.sub(ripple.xy),radius=d.length()
 const front=radius.sub(ripple.z.mul(5.4))
 const wake=smoothstep(0,1.4,front.abs()).oneMinus().mul(ripple.w)
 // Directional gravity waves. Quantized wave numbers keep phase continuous
 // across the 128 m origin wrap. Use the analytic height gradient for normals.
 const train=(x:number,z:number,amplitude:number)=>{
  const k=2*Math.PI/128,length=k*Math.hypot(x,z)
  const phase=worldXZ.dot(vec2(x*k,z*k)).sub(time.mul(Math.sqrt(9.81*length)))
  return vec2(x*k,z*k).mul(sin(phase)).mul(amplitude)
 }
 const swash=train(9,4,.109).add(train(22,-7,.046)).add(train(52,11,.012))
 const slope=wave.add(swash.mul(wind)).add(rainRipples().mul(.57)).add(d.div(radius.max(.05)).mul(sin(front.mul(10))).mul(wake).mul(.31))
 const crest=smoothstep(.75,.91,swell.mul(.53).add(riffle.mul(.47))).mul(wind)
 const foam=crest.add(wake.mul(riffle.add(.35))).clamp()
 const view=cameraPosition.sub(positionWorld).normalize()
 const grazing=float(1).sub(view.y.abs()).pow(4)
 const tint=mix(vec3(.012,.055,.058),vec3(.024,.13,.122),swell)
 sea.colorNode=mix(tint,vec3(.62,.74,.72),foam)
 sea.roughnessNode=riffle.mul(.09).add(.11).add(rainfall.mul(.11)).add(foam.mul(.42))
 sea.normalNode=normalView.add(cameraViewMatrix.mul(vec4(slope.x,0,slope.y,0)).xyz).normalize()
 // Match only the actual body at this elevation. Other planes keep sky
 // reflections from the environment, as do all surfaces on lower presets.
 const match=smoothstep(.09,.47,positionWorld.y.sub(plane).abs()).oneMinus()
 const distortion=cameraViewMatrix.mul(vec4(slope.x,0,slope.y,0)).xz.mul(vec2(.12,.24))
 mirror.uvNode=screenUV.flipX().add(distortion).clamp(.002,.998)
 sea.emissiveNode=mirror.rgb.mul(vec3(.57,.78,.86)).mul(match).mul(grazing.mul(.31).add(.135)).mul(foam.oneMinus())
 return {sea,mirror,plane}
}
function whitewater(){
 const foam=new T.MeshStandardNodeMaterial({side:T.DoubleSide,roughness:.34,vertexColors:true})
 const rush=sample(fieldMap,uv().mul(vec2(.25,.08)).sub(vec2(0,time.mul(.58)))).r
 const streak=sample(fieldMap,uv().mul(vec2(.11,.012)).sub(vec2(0,time.mul(.13)))).r
 const mist=smoothstep(.22,.82,rush.mul(.38).add(streak.mul(.62)))
 foam.colorNode=mix(vec3(.053,.17,.175),vec3(.95,1,1),mist)
 foam.roughnessNode=mist.mul(.45).add(.16)
 foam.emissiveNode=vec3(.15,.18,.19).mul(mist)
 return foam
}
function signTexture(){
 const canvas=document.createElement('canvas')
 canvas.width=1024;canvas.height=4096
 const ctx=canvas.getContext('2d')!
 for(let i=14;i<16;i++){
  const y=i*256,ad=i>=14
  ctx.fillStyle=i===15?'#ecad32':i===14?'#902d21':'#07503d'
  ctx.fillRect(0,y,1024,256)
  ctx.strokeStyle='#fff';ctx.lineWidth=7;ctx.strokeRect(13,y+13,998,230)
  ctx.fillStyle=i===15?'#2c2617':'#fff'
  ctx.font='600 78px "Noto Sans Malayalam"';ctx.textAlign='center'
  ctx.fillText(ad?(i===14?'മലനാട് ചായ':'നാടൻ രുചി'):'',512,y+110,930)
  ctx.font='800 84px Manrope'
  ctx.fillText(ad?(i===14?'MALANAD TEA':'WAYSIDE CAFÉ'):'',512,y+207,936)
 }
 const t=new T.CanvasTexture(canvas);t.colorSpace=T.SRGBColorSpace;t.anisotropy=8;return t
}
export class Scenery{
 archive=new Archive()
 terrain=soil()
 rural=soil(false,true)
 hillside=soil(true)
 ready=new Promise<void>((resolve,reject)=>{
  textures.onLoad=()=>resolve()
  textures.onError=url=>reject(Error('Could not load '+url))
 })
 gravel=surface('gravel_road')
 rock=surface('rock_face_03')
 roof=surface('clay_roof_tiles_02')
 marking=new T.MeshStandardNodeMaterial({vertexColors:true,side:T.DoubleSide})
 asphalt=new T.MeshStandardNodeMaterial({vertexColors:true,side:T.DoubleSide})
 private reflection=reflector({resolutionScale:.32,bounces:false,samples:0})
 private reflected=uniform(0)
 vegetation=new Map<string,T.Group>()
 woodland=new Map<string,T.Group>()
 grasses=new Map<string,T.Group>()
 signs=new T.MeshStandardMaterial({map:signTexture(),roughness:.49,roughnessMap:finishes.paint.roughnessMap})
 detail=surface('concrete_wall_004')
 plaster=surface('concrete_wall_004')
 steel=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,metalness:.78,roughness:.46,
  ...finishes.metal,normalScale:new T.Vector2(.12,.12)})
 glazing=new T.MeshStandardNodeMaterial({vertexColors:true,side:T.DoubleSide,roughness:.12,
  ...finishes.glass,normalScale:new T.Vector2(.026,.026),envMapIntensity:2.1})
 lamps=[0,1].map(()=>[0xff2520,0xffaf19,0x27f799].map(color=>new T.MeshStandardMaterial({
  color:0x151919,emissive:color,roughness:.2,roughnessMap:finishes.glass.roughnessMap,side:T.DoubleSide})))
 buildings=illuminatedFacades()
 private water=waves()
 private ocean=new T.Mesh(new T.CircleGeometry(11900,64),this.water.sea)
 cascade=whitewater()
 chunks=new Map<string,T.Group>()
 tiles=new Map<string,T.Group>()
 origin={x:0,z:0}
 constructor(public scene:T.Scene,public atlas:Atlas){
  // Neutralise the warm concrete scan for painted walls. The vertex
  // colours carry the local paint while the maps retain aggregate detail.
  // Keep glass dielectric. Vary the light behind it by room and floor
  // without adding a reflection camera or one light per window.
  const floor=positionWorld.y.div(3.35).floor()
  const room=fract(worldXZ.div(period)).mul(40).floor().add(floor.mul(vec2(7,13)))
  const shade=sample(fieldMap,room.add(.5).div(40)).r
  const blinds=sin(positionWorld.y.mul(36)).mul(.12).add(.88)
  this.glazing.colorNode=vec3(shade.mul(.53).add(.49))
  this.glazing.emissiveNode=vec3(.82,.45,.18).mul(lightsOn).mul(smoothstep(.32,.61,shade)).mul(blinds)
  this.plaster.color.setRGB(5.05,5.37,7.18)
  this.plaster.normalScale.setScalar(.24)
  this.detail.color.setScalar(2.15)
  this.detail.normalScale.setScalar(.26)
  this.rock.normalScale.setScalar(.72)
  const asphalt=this.asphalt
  const tar=materialMap('asphalt_02',true)
  const normal=materialMap('asphalt_02_nor_gl')
  const asphaltArm=sample(materialMap('asphalt_02_arm'))
  const paintUV=worldXZ.mul(.25)
  const chips=sample(tar,paintUV).r.mul(1.86).add(.35)
  this.marking.colorNode=vec3(chips.mul(float(.91).sub(moisture.mul(.28))))
  this.marking.normalNode=normalMap(sample(normal,paintUV),vec2(.36))
  this.marking.roughnessNode=sample(materialMap('asphalt_02_arm'),paintUV).g.mul(float(1).sub(moisture.mul(.66)))
  const n=sample(normal)
  const road=sample(tar)
  const repairs=sample(tar,worldXZ.mul(19/128)).rgb
  const scuff=sample(fieldMap,worldXZ.mul(23/128)).r
  const patched=mix(road.rgb,repairs,smoothstep(.27,.69,basins).mul(.72))
  // Paint and tar share a depth sample. Filter in road metres using the
  // pixel footprint so a stripe narrower than one pixel retains coverage.
  const profile=attribute('roadProfile','vec4'),strip=profile.x
  const across=uv().x.mul(5).sub(strip),along=uv().y.mul(5)
  const lateral=across.abs(),pixel=fwidth(across).max(.001)
  const stripe=(d:typeof across)=>{
   const half=pixel.mul(.5)
   return d.add(half).min(.07).sub(d.sub(half).max(-.07)).div(pixel).clamp()
  }
  const side=across.lessThan(0).select(profile.z,profile.w)
  const edge=stripe(lateral.sub(strip).add(.39)).mul(side.min(1))
  const lanes=profile.z.max(profile.w).add(1).max(2)
  const laneWidth=strip.mul(2).div(lanes)
  const divider=across.sub(across.add(strip).div(laneWidth).round().max(1).min(lanes.sub(1)).mul(laneWidth).sub(strip))
  const span=fwidth(along).mul(profile.y).max(.001)
  const phase=fract(along.mul(profile.y).div(9)).sub(.5).abs().mul(9)
  const dash=mix(float(2).sub(phase).div(span).add(.5).clamp(),4/9,smoothstep(3,9,span))
  const paint=edge.max(stripe(divider).mul(profile.y.greaterThan(0).select(dash,0)))

  const grit=smoothstep(-.48,.15,lateral.sub(strip).add(scuff.sub(.5).mul(.93)))
  const track=smoothstep(.09,.46,lateral.sub(strip.mul(.5)).abs().sub(.79).abs()).oneMinus()
  const wear=float(.88).add(scuff.mul(.31)).add(basins.sub(.5).mul(.49)).sub(track.mul(.099))
  const stained=mix(patched,vec3(.265,.152,.092).mul(scuff.add(.64)),grit.mul(.74))
  const grade=normalWorld.xz.length().div(normalWorld.y.abs().max(.01))
  const standing=pooling.mul(float(1).sub(smoothstep(.018,.096,grade).mul(.88)))
  const film=moisture.mul(.34).add(standing.mul(.66))
  const aggregate=stained.mul(wear).mul(float(.49).sub(film.mul(.26)))
  const pigment=vec3(.98,.95,.81).mul(road.r.mul(1.7).add(.42)).mul(float(1).sub(film.mul(.29)))
  asphalt.colorNode=mix(aggregate,pigment,paint).mul(cloudLight)
  const drops=rainRipples().mul(film).mul(.48)
  const wave=cameraViewMatrix.mul(vec4(drops.x,0,drops.y,0)).xyz
  asphalt.normalNode=normalMap(n,vec2(.49,.49).mul(float(1).sub(film.mul(.96)))).add(wave).normalize()
  asphalt.aoNode=asphaltArm.r
  asphalt.roughnessNode=mix(asphaltArm.g.mul(.88).add(.13).sub(track.mul(.057)).sub(paint.mul(.15)),.083,film)
  asphalt.metalnessNode=asphaltArm.b
  const micro=n.xy.sub(.5).mul(float(.064).sub(standing.mul(.054)))
  asphalt.emissiveNode=this.reflection.rgb.mul(film.mul(film).mul(.42)).mul(this.reflected)
  this.reflection.uvNode=screenUV.flipX().add(wave.xz.mul(.11)).add(micro).clamp(.002,.998)
  this.ocean.rotation.x=-Math.PI/2
  this.ocean.renderOrder=90
  this.scene.add(this.reflection.target,this.water.mirror.target,this.ocean)
  this.asphalt.polygonOffset=true;this.asphalt.polygonOffsetFactor=-1
 }
 impact(x:number,z:number,age:number,power:number){
  ripple.value.set(x-this.origin.x,z-this.origin.z,age,power)
 }
 private visibleWater(x:number,z:number,forward:T.Vector3){
  // Probe the mapped polygons inside the forward field of view. A canal
  // behind the camera must not commandeer the wet-road pass.
  for(const range of [0,12,38,95,190])for(const side of [0,-.62,.62]){
   const area=this.atlas.waterArea(x+range*(forward.x-side*forward.z),z+range*(forward.z+side*forward.x))
   if(area)return this.atlas.waterSurface(x+range*(forward.x-side*forward.z),z+range*(forward.z+side*forward.x))
   if(!range)break
  }
 }
 weather(pos:T.Vector3,x:number,z:number,wet:number,pools:number,reflect:boolean,lamps:number,rain:number,forward:T.Vector3){
  time.value=worldClock.now()*.001%10000
  rainfall.value=rain;plantWetness.value=wet
  this.ocean.visible=this.atlas.coastDistance(x,z)<14000
  this.ocean.position.set(pos.x,-.16,pos.z)
  lightsOn.value=lamps
  vehicleLights(lamps)
  viewer.value.copy(pos)
  for(let axis=0;axis<2;axis++){
   const lit=signalPhase(axis,1-axis)
   this.lamps[axis].forEach((mat,index)=>mat.emissiveIntensity=lit===index?3:.035)
  }
  moisture.value=wet;runoff.value=pools
  this.gravel.roughness=1-.41*wet
  this.detail.roughness=1-.34*wet
  this.plaster.roughness=.93-.23*wet
  this.steel.roughness=.46-.21*wet
  this.rock.roughness=1-.54*wet
  this.roof.roughness=1-.48*wet
  this.gravel.color.setRGB(.98-.42*wet,1.11-.55*wet,1.17-.62*wet)
  const s=this.atlas.road(x,z,pos.y).s
  const target=this.reflection.target
  const roadWet=reflect&&Math.max(wet,pools)>.1&&!!s
  const waterY=reflect?this.visibleWater(x,z,forward):undefined
  const useWater=waterY!==undefined&&(!roadWet||!!(s.road[2]&4)||this.atlas.road(x,z).edge>0)
  const mirror=this.water.mirror.target
  mirror.position.set(pos.x,useWater?waterY:pos.y-50,pos.z)
  mirror.rotation.x=useWater?-Math.PI/2:Math.PI/2
  mirror.updateMatrixWorld()
  this.water.plane.value=useWater?waterY:-9999
  const active=roadWet&&!useWater
  this.reflected.value=active?1:0
  target.position.copy(pos)
  if(active&&s){
   const grade=(this.atlas.surface(x+s.dx*3,z+s.dz*3,pos.y)-this.atlas.surface(x-s.dx*3,z-s.dz*3,pos.y))/6
   target.rotation.set(-Math.PI/2+Math.atan(grade),-Math.atan2(s.dx,-s.dz),0,'YXZ')
  }else {target.position.y-=50;target.rotation.set(Math.PI/2,0,0)}
  target.updateMatrixWorld()
 }
 position(g:T.Group,x:number,z:number){
  g.userData.x=x;g.userData.z=z;g.position.set(x-this.origin.x,0,z-this.origin.z)
  // Static local transforms are unchanged by wind (a vertex shader) or
  // rebasing. Only the parent moves when we change floating origin.
  g.traverse(object=>{object.updateMatrix();object.matrixAutoUpdate=false})
  this.scene.add(g)
 }
 shift(x:number,z:number){
  this.origin={x,z}
  waterOrigin.value.set(x%period,z%period)
  cloudOrigin.value.set(x%8192,z%8192)
  for(const g of [...this.grasses.values(),...this.woodland.values(),...this.vegetation.values(),...this.chunks.values(),...this.tiles.values()]){
   g.position.set((g.userData.x??x)-x,0,(g.userData.z??z)-z)
   g.updateMatrix()
  }
  this.lastEye.x=Infinity
 }
 private *mesh(key:string,ox:number,oz:number,work:Generator<void,Chunk>,band?:typeof bands[number]){
  const chunk=this.archive.take(key)??(yield* work)
  const group=new T.Group()
  if(band)group.userData.band=band
  else{
   group.userData.barriers=new Barriers(chunk.barriers)
   group.userData.walls=[]
   yield* streetBoards(this.atlas,key,ox,oz,group)
  }
  for(const [kind,geometry] of chunk.parts){
   if(!band&&(kind==='buildings'||kind==='detail'||kind==='plaster'))yield* wallFaces(geometry,group.userData.walls)
   const material=kind==='terrain'&&onlySoil(geometry)?this.rural:kind==='water'?this.water.sea:kind.startsWith('lamp')?
    this.lamps[+kind[4]][+kind[5]]:this[kind as Exclude<Surface,`lamp${number}${number}`|'water'>]
   const blocks=band?[geometry]:yield* splitBlocks(geometry)
   for(const block of blocks){
    const mesh=new T.Mesh(block,material)
    mesh.castShadow=['steel','rock','detail','plaster','buildings','roof'].includes(kind)
    mesh.receiveShadow=kind!=='hillside'&&!kind.startsWith('lamp')
    if(band)mesh.renderOrder=Math.log2(band.step)
    group.add(mesh)
   }
  }
  // A late range may arrive while the local generator is yielding.
  this.archive.discard(key)
  this.position(group,ox,oz)
  return group
 }
 blocked=(x:number,z:number,r:number,y?:number)=>{
  if(this.atlas.blocked(x,z,true)||this.atlas.blocked(x-r,z,true)||this.atlas.blocked(x+r,z,true)||this.atlas.blocked(x,z-r,true)||this.atlas.blocked(x,z+r,true))return true
  for(const group of this.tiles.values())if(group.userData.barriers.hits(x,z,r,y))return true
  for(const group of this.vegetation.values()){
   if(Math.abs(x-group.userData.x-64)>67||Math.abs(z-group.userData.z-64)>67)continue
   if(group.userData.barriers.hits(x,z,r))return true
  }
  return false
 }
 clearPlants(){
  this.settled=undefined
  this.growing=undefined
  for(const family of [this.grasses,this.woodland,this.vegetation]){
   for(const g of family.values())dispose(g)
   family.clear()
  }
 }
 private pending?:{key:string,work:Generator<void,T.Group>,target:Map<string,T.Group>}
 private growing?:{key:string,x:number,z:number,low:boolean,work:Generator<void,T.Group>}
 private settled?:{x:number,z:number,low:boolean}
 private frustum=new T.Frustum()
 private walls=new WallCuller()
 private reflectedView=new T.Frustum()
 private mirrorNormal=new T.Vector3()
 private lastMirrorNormal=new T.Vector3()
 private lastPlane=Infinity
 private clip=new T.Matrix4()
 private lastEye=new T.Vector3(Infinity,0,0)
 private lastRotation=new T.Quaternion()
 private lastFov=0
 private lastAspect=0
 private mirrorActive=false
 private refreshMirror?:typeof this.reflection
 private lastMirror?:typeof this.reflection
 private mirrorTime=-1
 private mirrorEye=new T.Vector3()
 private mirrorRotation=new T.Quaternion()
 private bounds=new T.Sphere()
 // Reuse the camera and reflected frusta for moving meshes. Keep near
 // shadow casters and allow for motion between padded view updates.
 visible(x:number,y:number,z:number,radius:number){
  const b=this.bounds
  b.center.set(x,y,z)
  if(this.sunShadows&&b.center.distanceToSquared(this.lastEye)<55*55)return true
  b.radius=radius+3+b.center.distanceTo(this.lastEye)*.035
  return (this.frustum.intersectsSphere(b)||this.mirrorActive&&this.reflectedView.intersectsSphere(b))&&
    (this.mirrorActive||!this.walls.hidden(b))
 }
 private sunShadows=false
 cullPlants(camera:T.PerspectiveCamera,x:number,z:number,time:number,adaptive:boolean,pressured:boolean,shadows:boolean){
  this.sunShadows=shadows
  // Reuse the selection until the view moves outside the padded bounds.
  // Reflections can see offscreen instances. Keep the complete distance
  // selection for those passes, and always retain nearby shadow casters.
  const mirror=this.reflected.value>0||this.water.plane.value!==-9999
  const surface=this.reflected.value>0?this.reflection.target:this.water.mirror.target
  const n=this.mirrorNormal.set(0,0,1).applyQuaternion(surface.quaternion)
  const height=n.dot(surface.position)
  // A reflector renders the whole world again. Reuse its last texture on
  // intervening frames, but invalidate on a turn, plane change or travel.
  const active=this.reflected.value>0?this.reflection:this.water.mirror
  const reuse=adaptive&&mirror&&active===this.lastMirror&&active.reflector.hasOutput&&time-this.mirrorTime<(pressured?1/15:1/24)&&
   this.mirrorEye.distanceToSquared(camera.position)<(pressured?2:1.45)**2&&
   Math.abs(this.mirrorRotation.dot(camera.quaternion))>(pressured?.99992:.99998)&&
   this.lastMirrorNormal.dot(n)>.99996&&Math.abs(height-this.lastPlane)<.18
  this.refreshMirror=mirror&&!reuse?active:undefined
  this.lastMirror=mirror?active:undefined
  if(!reuse){
   this.mirrorTime=time;this.mirrorEye.copy(camera.position);this.mirrorRotation.copy(camera.quaternion)
  }
  if(this.lastEye.distanceToSquared(camera.position)<(this.walls.active?.12:4)&&
     Math.abs(this.lastRotation.dot(camera.quaternion))>.99996&&
     Math.abs(camera.fov-this.lastFov)<.45&&camera.aspect===this.lastAspect&&
     this.mirrorActive===mirror&&(!mirror||this.lastMirrorNormal.dot(n)>.99996&&Math.abs(height-this.lastPlane)<1))return
  this.lastMirrorNormal.copy(n);this.lastPlane=height
  this.lastEye.copy(camera.position)
  this.lastRotation.copy(camera.quaternion)
  this.lastFov=camera.fov;this.lastAspect=camera.aspect;this.mirrorActive=mirror
  this.clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
  this.frustum.setFromProjectionMatrix(this.clip,camera.coordinateSystem)
  this.walls.begin(camera.position)
  if(!mirror)for(const group of this.tiles.values()){
   if(tileDistance(x,z,group.userData.x,group.userData.z,1024)<150)this.walls.add(group.userData.walls,group.position)
  }
  // Reflect the frustum planes around the same plane as the render pass.
  // This keeps trees visible in the water without submitting the whole forest.
  if(mirror){
   this.reflectedView.copy(this.frustum)
   for(const plane of this.reflectedView.planes){
    const k=2*n.dot(plane.normal)
    plane.normal.addScaledVector(n,-k)
    plane.constant+=height*k
   }
  }
  for(const group of this.vegetation.values())trimGrove(group,x,z,this.frustum,mirror?this.reflectedView:undefined,this.walls)
  // Grass clusters receive shadows and stay out of planar passes. Leave
  // the parent visibility to the streaming radius and cull only its meshes.
  for(const group of this.grasses.values())for(const mesh of group.children){
   if(!(mesh instanceof T.InstancedMesh))continue
   if(!mesh.boundingSphere)mesh.computeBoundingSphere()
   const b=this.bounds.copy(mesh.boundingSphere!)
   b.center.add(group.position)
   b.radius+=4+this.lastEye.distanceTo(b.center)*.035
   mesh.visible=this.frustum.intersectsSphere(b)&&!this.walls.hidden(b)
  }
 }
 setupLayers(camera:T.PerspectiveCamera){
  // Individual grass blades project to less than a pixel in the 0.32x
  // planar views. Keep terrain, tree silhouettes, buildings and vehicles.
  camera.layers.enable(1)
  for(const node of [this.reflection,this.water.mirror]){
   node.reflector.getVirtualCamera(camera).layers.disable(1)
   // Keep updateBeforeType registered during shader compilation, even if
   // the first frame is dry. Only gate the per-frame runtime query.
   node.reflector.getUpdateBeforeType=()=>this.refreshMirror===node?'frame':'none'
  }
 }
 reset(x:number,z:number){
  this.settled=undefined
  this.mirrorTime=-1
  this.pending=undefined
  this.clearPlants()
  for(const g of [...this.chunks.values(),...this.tiles.values()])dispose(g)
  this.chunks.clear();this.tiles.clear();this.shift(x,z)
 }
 update(x:number,z:number,low:boolean,driving=false){
  // Once the preload rings are complete, a sub-metre move cannot expose
  // another tile. Keep drawing and culling while the camera rotates.
  const prev=this.settled
  if(prev&&prev.low===low&&(x-prev.x)**2+(z-prev.z)**2<1)return false
  this.settled=undefined
  if(Math.abs(x-this.origin.x)>800||Math.abs(z-this.origin.z)>800)this.shift(x,z)
  for(const [k,g] of this.chunks){
   const {size,radius}=g.userData.band
   const distance=tileDistance(x,z,g.userData.x,g.userData.z,size)
   g.visible=distance<radius*.98
   if(distance>Math.min(14000,radius)+size*.6){
    dispose(g);this.chunks.delete(k)
   }
  }
  for(const [k,g] of this.tiles)if(Math.max(Math.abs(g.userData.x+512-x),Math.abs(g.userData.z+512-z))>1460){dispose(g);this.tiles.delete(k)}
  // Streets and terrain share the same per-frame budget. Publish a tile
  // only once its surfaces, markings and barriers are ready together.
  for(let i=cell(x-750);!this.pending&&i<=cell(x+750);i++)for(let j=cell(z-750);j<=cell(z+750);j++){
   const k=i+'_'+j,arr=this.atlas.cells.get(k)
   if(!this.tiles.has(k)&&arr){this.pending={key:k,work:this.mesh(k,i*1024,j*1024,buildTile(this.atlas,i,j,arr)),target:this.tiles};break}
  }
  for(const band of bands){
   if(this.pending)break
   const {size,step,radius}=band,range=Math.min(radius,14000)+size*.25
   let nearest=range,bx=0,bz=0,key=''
   for(let i=Math.floor((x-range)/size);i<=Math.floor((x+range)/size);i++)for(let j=Math.floor((z-range)/size);j<=Math.floor((z+range)/size);j++){
    const ox=i*size,oz=j*size,k=step+'_'+i+'_'+j
    if(this.chunks.has(k))continue
    const d=tileDistance(x,z,ox,oz,size)
    if(d<nearest){nearest=d;bx=ox;bz=oz;key=k}
   }
   if(key){this.pending={key,work:this.mesh(key,bx,bz,buildTerrain(this.atlas,bx,bz,band),band),target:this.chunks};break}
  }
  const preparing=!!this.pending
  if(this.pending){
   const end=performance.now()+1.45
   do{
    const next=this.pending.work.next()
    if(next.done){
     this.pending.target.set(this.pending.key,next.value)
     this.pending=undefined
     break
    }
   }while(!driving||performance.now()<end)
   if(!driving)return true
  }
  setPlantRange(low)
  if(this.growing?.low!==low)this.growing=undefined
  // Prioritise metres left until a block is visible. A string of 16 m
  // grass tiles must never starve the larger grove and canopy rings.
  let next:{key:string,x:number,z:number,kind:string,tiles:Map<string,T.Group>,margin:number}|undefined
  for(const [tiles,kind,size,visible,lead] of [
   [this.grasses,'grass',16,low?28:41,20],
   [this.vegetation,'near',128,90,44],
   [this.vegetation,'far',128,reach.value+13,54],
   [this.woodland,'woods',512,reach.value*7,85]
  ] as const){
   const limit=visible+lead
   for(const [key,g] of tiles){
    if(!key.startsWith(kind))continue
    const range=tileDistance(x,z,g.userData.x,g.userData.z,size)
    if(kind==='grass'||kind==='woods')g.visible=range<visible
    if(kind==='woods')for(const mesh of g.children)
     if(mesh instanceof T.InstancedMesh)mesh.visible=range<reach.value*3.5+9
    if(range>limit+size*.31){
     dispose(g);tiles.delete(key)
    }
   }
   if(this.growing&&tiles===this.vegetation)continue
   for(let i=Math.floor((x-limit)/size);i<=Math.floor((x+limit)/size);i++)for(let j=Math.floor((z-limit)/size);j<=Math.floor((z+limit)/size);j++){
    const ox=i*size,oz=j*size,k=kind+i+'_'+j
    if(tiles.get(k)?.userData.low===low)continue
    const d=tileDistance(x,z,ox,oz,size)
    if(d<limit&&(!next||d-visible<next.margin))next={key:k,x:ox,z:oz,kind,tiles,margin:d-visible}
   }
  }
  const publish=(tiles:Map<string,T.Group>,key:string,bx:number,bz:number,block:T.Group)=>{
   const old=tiles.get(key)
   if(old)dispose(old)
   block.userData.low=low
   this.position(block,bx,bz);tiles.set(key,block)
  }
  const end=performance.now()+1.15
  if(next){
   const {key,x:bx,z:bz,tiles,kind,margin}=next
   if(tiles===this.vegetation){
    this.growing={key,x:bx,z:bz,low,work:grove(this.atlas,bx,bz,kind==='near',low)}
   }else{
    const block=kind==='grass'?meadow(this.atlas,bx,bz,low):woods(this.atlas,bx,bz,low)
    block.visible=margin<0
    publish(tiles,key,bx,bz,block)
   }
  }
  if(this.growing){
   const job=this.growing
   do{
    const part=job.work.next()
    if(part.done){
     publish(this.vegetation,job.key,job.x,job.z,part.value)
     this.growing=undefined
     this.lastEye.x=Infinity
     break
    }
   }while(!driving||performance.now()<end)
   return true
  }
  if(next)return true
  if(!preparing)this.settled={x,z,low}
  return preparing
 }
}
