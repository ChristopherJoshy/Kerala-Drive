import {buildTile,buildTerrain,type Chunk,type Surface} from './worldGeometry'
import {Archive} from './archive'
import {cloudLight,cloudOrigin} from './clouds'
import {Barriers,breakKmh} from './contact'
import {Windfall} from './windfall'
import type {Driver} from './drive'
import {streetLight} from './streetscape'
import {streetBoards,StreetSigns} from './wayfinding'
import {Roadblock} from './roadblock'
import {dressFronts} from './frontage'
import {paintShops} from './shopArt'
import {dispose,splitBlocks,onlySoil,streetDetail,surfacePatches} from './districtGeometry'
import {WallCuller,wallFaces} from './visibility'
import {LandscapeBatch} from './landscapeBatch'
import {finishes} from './materials'
import {vehicleLights} from './vehicles'
import * as T from 'three/webgpu'
import {KTX2Loader} from 'three/addons/loaders/KTX2Loader.js'
import {Atlas,cell,signalPhase} from './map'

import {viewer,reach,setPlantRange,plantWetness,grove,trimGrove,batchGroves,type GroveBatches,random,woods,meadow} from './grove'
import {roughSky} from './lighting'
import {depressions,fieldSize,period} from './surface'
import {bands,coveredRadius,ricePlot,supportRoadBanks,tileDistance} from './terrain'
import {screenUV,cameraPosition,normalWorld,vec2,positionLocal,modelPosition,varying,fwidth,uv,texture as sample,normalView,positionWorld,vec3,vec4,cameraViewMatrix,sin,uniform,reflector,smoothstep,mix,attribute,float,normalMap,fract,abs,output} from 'three/tsl'
import {worldClock} from './clock'
import {download,loadTexture} from './downloads'
import {streamCells,streamRank,type StreamPoint} from './driveStreaming'
const time=uniform(0)
const textures=new T.LoadingManager()
const texture=new T.TextureLoader(textures)
let sourceLoads:Promise<void>|undefined
// Albedo is sRGB. Normal and packed ambient occlusion / roughness /
 // metalness are data, sampled in linear space. Reuse maps across batches.
const maps=new Map<string,T.Texture>()
export async function prepareMaps(renderer:T.WebGPURenderer,low:boolean,adaptive:boolean){
 const compact=import.meta.glob('../textures/*.ktx2',{query:'?url',import:'default',eager:true})
 const full=import.meta.glob('../textures/2k/*.ktx2',{query:'?url',import:'default',eager:true})
 // In adaptive modes keep the road directly below the camera at 2K.
 // Other surfaces keep the same scanned material and complete mip chain.
 const sources=low||adaptive||!Object.keys(full).length?compact:full
 const connection=(navigator as Navigator&{connection?:{saveData?:boolean,downlink?:number}}).connection
 // Use the complete 1K mip chain on metered or slow Auto connections.
 const compactRoad=low||connection?.saveData||(connection?.downlink??Infinity)<4
 if(!Object.keys(sources).length)return
 const loader=new KTX2Loader().setTranscoderPath('/basis/').setWorkerLimit(2).detectSupport(renderer)
 try{
  // Keep a bounded number of downloads and transcodes in flight. In
  // particular, avoid a burst of all 25 large maps on a mobile connection.
  const queue=Object.entries(sources).map(([file,url])=>{
   const name=file.split('/').at(-1)!
   const road=!compactRoad&&adaptive&&name.startsWith('asphalt_02')
   return {file,url:road?full['../textures/2k/'+name]??url:url,job:download()}
  }).values()
  async function load(){
   for(const {file,url,job} of queue){
    const name=file.split('/').at(-1)!.slice(0,-5)
    const data=/_(arm|Rough|nor_gl)$/.test(name)
    try{
      const map=await loadTexture(loader,url as string,job.progress).catch(()=>{
      // Retry the compact version of the same PBR scan before using JPEG.
      const alt=compact['../textures/'+name+'.ktx2']
       if(!alt||alt===url)throw Error('Texture unavailable')
       return loadTexture(loader,alt as string,job.progress)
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
  sourceLoads??=new Promise<void>((resolve,reject)=>{
   textures.onLoad=()=>resolve()
   textures.onError=url=>reject(Error('Could not load '+url))
  })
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
const waterOrigin=uniform(new T.Vector2())
const moisture=uniform(0),runoff=uniform(0)
const lightsOn=uniform(0),rainfall=uniform(0)
const ripple=uniform(new T.Vector4(0,0,0,0))
const fieldMap=new T.DataTexture(depressions,fieldSize,fieldSize,T.RedFormat)
fieldMap.wrapS=fieldMap.wrapT=T.RepeatWrapping
fieldMap.generateMipmaps=true;fieldMap.magFilter=T.LinearFilter;fieldMap.minFilter=T.LinearMipMapLinearFilter;fieldMap.needsUpdate=true
const worldXZ=positionWorld.xz.add(waterOrigin)
const basins=sample(fieldMap,worldXZ.div(period).add(.5/fieldSize)).r
const pooling=smoothstep(.91,1.03,basins.add(runoff.mul(.41))).mul(runoff.mul(3).min(1))
const coverage=uniform(new T.Vector3())
function soil(distant=false,rural=false,compact=false){
 // Scale-independent granular detail over the coloured WorldCover mesh.
 const noise=new Uint8Array(256*256),rng=random(392)
 for(let i=0;i<noise.length;i++)noise[i]=Math.floor(rng()*255)
 const map=new T.DataTexture(noise,256,256,T.RedFormat)
 map.wrapS=map.wrapT=T.RepeatWrapping
 map.generateMipmaps=true;map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipMapLinearFilter;map.needsUpdate=true
 const m=new T.MeshStandardNodeMaterial({roughness:1})
 const parent=attribute('parentGrid','vec4'),data=attribute('crop','vec4')
 const distance=positionLocal.xz.add(modelPosition.xz).sub(viewer.xz).length()
 // Fade to the next available grid before a late tile, even if the car
 // outruns streaming. A fixed recess used to open a 166 m void below
 // missing 4 m tiles, with even larger drops in the hills beyond.
 const radius=distant?data.y.lessThan(2048).select(coverage.y,
  data.y.lessThan(8192).select(coverage.z,data.y)):coverage.x
 const blend=smoothstep(.64,.94,distance.div(radius.max(1)))
 const child=data.y.lessThan(2048).select(coverage.x,
  data.y.lessThan(8192).select(coverage.y,coverage.z))
 // End displacement one parent diagonal before the child mask ends.
 const inner=child.mul(.98).sub(data.y.mul(.018)).max(0)
 const recess=distant?smoothstep(.60,1,distance.div(inner.max(1))).oneMinus().mul(inner).mul(.42):float(0)
 m.positionNode=positionLocal.add(vec3(0,parent.w.mul(blend).sub(recess),0))
 m.maskNode=positionWorld.xz.sub(viewer.xz).length().lessThan(radius.mul(.98))
 const grain=sample(map,uv().mul(.41)).r
 const clump=sample(map,uv().mul(.037)).r
 const soilTint=sample(map,uv().mul(.0043)).r
 // Broad washes of warm grass and cool shade. Keep micro detail in the
 // roughness and normal maps, so highlights track the moving sun.
 const patch=smoothstep(.36,.62,soilTint.mul(.78).add(clump.mul(.22)))
 const base=mix(vec3(.72,.9,1.18),vec3(1.24,1.07,.76),patch).mul(grain.mul(.22).add(clump.mul(.29)).add(.76))
 const v=varying(mix(attribute('color','vec3'),parent.rgb,blend))
 const relief=sample(map,uv().mul(.0015)).r.mul(.64).add(sample(map,uv().mul(.0074)).r.mul(.36))
 const broken=mix(vec3(.59,.83,1.14),vec3(1.28,1.18,.93),smoothstep(.24,.76,relief))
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
 const urban=sample(pavement,pavingUV).rgb.mul(1.85).add(.105)
 const hard=town.max(sand)
 // Rural soil uses its own scan at a 3.6 m repeat. Macro tint and mapped
 // cover still control the biome, with matching relief through the blend.
 const earthUV=uv().mul(3.05)
 const earth=sample(materialMap('brown_mud_02_Diffuse',true),earthUV).rgb
 const earthNormal=sample(materialMap('brown_mud_02_nor_gl'),earthUV)
 const earthArm=sample(materialMap('brown_mud_02_arm'),earthUV)
 const earthTint=base.mul(earth.g.mul(2.3).add(.81))
 // Uniform rural tiles never blend pavement or sand. Keep those six
 // texture reads out of their compiled shader entirely. On mobile, share
 // the scanned relief across mixed ground and keep each biome's albedo.
 // This leaves room for lights and shadows on 16-sampler devices.
 const reliefMap=rural||compact?earthNormal:mix(mix(earthNormal,
  sample(materialMap('concrete_pavement_02_nor_gl'),pavingUV),town),sample(materialMap('red_sand_nor_gl'),sandUV),sand)
 const arm=rural||compact?earthArm:mix(mix(earthArm,
  sample(materialMap('concrete_pavement_02_arm'),pavingUV),town),sample(materialMap('red_sand_arm'),sandUV),sand)
 const ground=rural?earthTint:mix(mix(earthTint,urban,town),sample(beach,sandUV).rgb.mul(1.74).add(.08),sand)
 const field=smoothstep(.22,.78,data.x).mul(varying(blend).oneMinus()).mul(flat)
 const {width,length,skew,row}=ricePlot
 const y=uv().y.mul(11),x=uv().x.mul(11),a=x.add(y.mul(skew)),b=y.sub(x.mul(skew))
 const across=fract(a.div(width)).sub(.5).mul(width)
 const along=fract(b.div(length)).sub(.5).mul(length)
 // Suppress rice rows before their spacing becomes subpixel at grazing angles.
 const footprint=fwidth(a).max(fwidth(b))
 const resolved=smoothstep(.4,2.8,footprint).oneMinus()
 const boundary=abs(across).min(abs(along))
 const bund=smoothstep(.22,.54,boundary).oneMinus().mul(resolved)
 const channel=smoothstep(.64,1.41,boundary).oneMinus().mul(resolved).sub(bund).max(0)
 const rows=sin(a.mul(2*Math.PI/row).sub(Math.PI/2).add(clump.sub(.5).mul(.74)))
  .mul(smoothstep(.09,row*.5,fwidth(a)).oneMinus())
 const leaf=rows.mul(.24).add(.73).add(grain.mul(.32)).add(clump.mul(.2))
 const film=smoothstep(.66,1.08,leaf).oneMinus().mul(bund.oneMinus()).mul(.45)
 const flooded=channel.add(film).clamp(),wet=flooded.mul(field)
 const rice=mix(mix(v.mul(leaf).mul(vec3(.52,.62,.61)),earth.mul(.75),bund),vec3(.043,.103,.091),flooded)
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
 m.colorNode=mix(damp,rice.mul(cloudLight),field).mul(float(1).sub(water.mul(.55)))
 const detail=far.oneMinus().mul(field.oneMinus())
 m.aoNode=mix(float(1),arm.r,detail)
 // Sloped earthen ridges beside the channels, expressed in the soil's
 // tangent frame. Keep the flooded strip smooth for sky reflections.
 const ridge=vec2(across,along).clamp(-.5,.5).mul(smoothstep(vec2(.18),vec2(.58),abs(vec2(across,along))).oneMinus())
 const bankNormal=vec2(ridge.x.sub(ridge.y.mul(skew)),ridge.y.add(ridge.x.mul(skew))).mul(field).mul(resolved)
 const reliefScale=vec2(.28).add(hard.mul(.36)).mul(far.oneMinus()).mul(water.oneMinus())
 m.normalNode=normalMap(reliefMap.xyz.add(vec3(bankNormal,0)),reliefScale)
 m.roughnessNode=mix(mix(drySoil,arm.g.sub(moisture.mul(.23)),detail).max(.32),.09,water)
 m.metalnessNode=float(0)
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
 const mirror=reflector({bounces:false,samples:0})
 const plane=uniform(-9999)
 // Use the same 128 m period as the floating origin, including wind drift.
 const swell=sample(fieldMap,worldXZ.mul(5/128).add(vec2(time.mul(.012),time.mul(.006)))).r
 const riffle=sample(fieldMap,worldXZ.mul(26/128).sub(vec2(time.mul(.031),time.mul(.017)))).r
 const detail=sample(fieldMap,worldXZ.mul(63/128).add(vec2(time.mul(.075),time.mul(.035)))).r
 const wind=rainfall.mul(.61).add(.68)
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
 const kind=attribute('color','vec3'),openSea=kind.r,channel=kind.g
 // OSM canals have signed downstream metre coordinates. The quieter
 // backwater polygons keep their reflections even at Arabian Sea level.
 const footprint=fwidth(worldXZ).length()
 const current=sin(uv().y.mul(3.4).sub(time.mul(1.8)).add(riffle.mul(5))).mul(channel)
  .mul(smoothstep(.18,.91,footprint).oneMinus())
 const swash=train(9,4,.109).add(train(22,-7,.046)).add(train(52,11,.012))
  .mul(smoothstep(.52,2.4,footprint).oneMinus()).mul(openSea.mul(.93).add(.07))
 const slope=wave.mul(openSea.mul(.62).add(.38)).add(swash.mul(wind)).add(vec2(.014,.009).mul(current))
  .add(rainRipples().mul(.57)).add(d.div(radius.max(.05)).mul(sin(front.mul(10))).mul(wake).mul(.31))
 const crest=smoothstep(.71,.89,swell.mul(.54).add(riffle.mul(.46))).mul(wind).mul(openSea)
 const foam=crest.add(wake.mul(riffle.add(.35))).clamp()
 const view=cameraPosition.sub(positionWorld).normalize()
 const grazing=float(1).sub(view.y.abs()).pow(5)
 const tide=smoothstep(.24,.81,basins.mul(.69).add(swell.mul(.31)))
 const tint=mix(vec3(.009,.055,.061),vec3(.057,.158,.102),tide).mul(current.mul(.084).add(1))
 const blue=mix(vec3(.006,.061,.193),vec3(.014,.233,.374),tide)
 const body=mix(tint,blue,openSea).mul(cloudLight)
 sea.colorNode=mix(body,vec3(.76,.96,.94),foam)
 sea.roughnessNode=riffle.mul(.077).add(.084).add(openSea.mul(.052)).add(rainfall.mul(.11)).add(foam.mul(.42))
 sea.metalnessNode=float(0)
 sea.normalNode=normalView.add(cameraViewMatrix.mul(vec4(slope.x,0,slope.y,0)).xyz).normalize()
 // Match only the actual body at this elevation. Other planes keep sky
 // reflections from the environment. The probe supplies the near-normal
 // reflection, with the local planar view strongest at grazing angles.
 const match=smoothstep(.09,.47,positionWorld.y.sub(plane).abs()).oneMinus()
 const radial=screenUV.sub(.5).abs()
 const edge=smoothstep(.42,.5,radial.x.max(radial.y)).oneMinus()
 const distortion=cameraViewMatrix.mul(vec4(slope.x,0,slope.y,0)).xz.mul(vec2(.08,.16)).mul(edge)
 mirror.uvNode=screenUV.flipX().add(distortion).clamp(.002,.998)
 // Blend away the environment probe under the planar reflection to
 // avoid counting the bright sky twice on low-angle lagoon views.
 const reflectance=match.mul(grazing.mul(.74).add(.045)).mul(foam.oneMinus()).mul(edge)
 sea.outputNode=vec4(mix(output.rgb,mirror.rgb.mul(vec3(.81,.96,.98)),reflectance),output.a)
 return {sea,mirror,plane}
}
function whitewater(){
 const foam=new T.MeshStandardNodeMaterial({side:T.DoubleSide,roughness:.34,vertexColors:true})
 // Metre-based flow coordinates run downhill on both sloping streams
 // and surveyed falls. Break white foam into isolated, moving crests.
 const roll=sample(fieldMap,uv().mul(vec2(.021,.008)).sub(vec2(0,time.mul(.016)))).r
 const rush=sample(fieldMap,uv().mul(vec2(.084,.039)).sub(vec2(0,time.mul(.124)))).r
 const mist=smoothstep(.52,.82,rush.mul(.41).add(roll.mul(.59)))
 foam.colorNode=mix(vec3(.023,.111,.112),vec3(.64,.83,.86),mist)
 foam.roughnessNode=mist.mul(.42).add(.17).add(roll.mul(.085))
 foam.metalnessNode=float(0)
 foam.normalNode=normalView.add(vec3(rush.sub(.5),roll.sub(.5),0).mul(.19)).normalize()
 return foam
}
function signTexture(){
 const canvas=document.createElement('canvas')
 canvas.width=1024;canvas.height=4096
 const ctx=canvas.getContext('2d')!
 paintShops(ctx)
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
 terrain:ReturnType<typeof soil>
 rural=soil(false,true)
 hillside=soil(true)
 // KTX2 textures are already available. The source loader receives no
 // events at all unless a fallback map was requested during construction.
 get ready(){return sourceLoads}
 gravel=surface('gravel_road')
 rock=surface('rock_face_03')
 roof=surface('clay_roof_tiles_02')
 marking=new T.MeshStandardNodeMaterial({vertexColors:true,side:T.DoubleSide})
 asphalt=new T.MeshStandardNodeMaterial({vertexColors:true,side:T.DoubleSide})
 private reflection=reflector({bounces:false,samples:0})
 private roadProjection=uniform(new T.Matrix4())
 private reflected=uniform(0)
 vegetation=new Map<string,T.Group>()
 private groveBatchRoot=new T.Group()
 private groveBatches:GroveBatches=new Map()
 private windfall=new Windfall()
 private boards=new StreetSigns()
 roadblock=new Roadblock()
 breakFixtures(car:Driver,time:number){
  if(Math.hypot(car.speed,car.side)*3.6<breakKmh.sign)return 0
  let impact=0
  for(const tile of this.tiles.values()){
   const {x,z,hitSign}=tile.userData
   if(!hitSign||Math.abs(car.x-x-512)>590||Math.abs(car.z-z-512)>590)continue
   impact=Math.max(impact,hitSign(car,performance.now()*.001))
  }
  if(impact){car.speed*=.95;car.side*=.95}
  return Math.max(impact*.22,this.roadblock.strike(car,time)*.36)
 }
 private treeGround=(x:number,z:number)=>this.atlas.surface(x,z,-Infinity)
 breakPosts(car:Driver){
  return this.windfall.strike(car,this.vegetation,performance.now()*.001,this.treeGround)
 }
 woodland=new Map<string,T.Group>()
 grasses=new Map<string,T.Group>()
 signs=new T.MeshStandardMaterial({map:signTexture(),roughness:.39,metalness:.06,
  roughnessMap:finishes.paint.roughnessMap,normalMap:finishes.paint.normalMap,
  normalScale:new T.Vector2(.045,.045),emissive:0xffffff})
 detail=new T.MeshStandardNodeMaterial({vertexColors:true,side:T.DoubleSide})
 plaster=new T.MeshStandardNodeMaterial({vertexColors:true,side:T.DoubleSide})
 steel=new T.MeshStandardNodeMaterial({vertexColors:true,side:T.DoubleSide})
 glazing=new T.MeshStandardNodeMaterial({vertexColors:true,side:T.DoubleSide,roughness:.12,
  ...finishes.glass,normalScale:new T.Vector2(.026,.026),envMapIntensity:2.1})
 lamps=[0,1].map(()=>[0xff2520,0xffaf19,0x27f799].map(color=>new T.MeshStandardMaterial({
  color:0x151919,emissive:color,roughness:.2,roughnessMap:finishes.glass.roughnessMap,side:T.DoubleSide})))
 private water=waves()
 private ocean=new T.Mesh(new T.CircleGeometry(11900,64),this.water.sea)
 cascade=whitewater()
 chunks=new Map<string,T.Group>()
 tiles=new Map<string,T.Group>()
 origin={x:0,z:0}
 constructor(public scene:T.Scene,public atlas:Atlas,compact=false){
  this.terrain=soil(false,false,compact)
  scene.add(this.groveBatchRoot)
  this.signs.emissiveMap=this.signs.map
  // Neutralise the warm concrete scan for painted walls. The vertex
  // colours carry the local paint while the maps retain aggregate detail.
  // Keep glass dielectric. Vary the light behind it by room and floor
  // without adding a reflection camera or one light per window.
  const floor=positionWorld.y.div(3.35).floor()
  const room=fract(worldXZ.div(period)).mul(40).floor().add(floor.mul(vec2(7,13)))
  const shade=sample(fieldMap,room.add(.5).div(40)).r
  // Project a second layer of curtains and shelving behind each pane.
  // The local window coordinates stay fixed across floating-origin shifts.
  const sight=cameraPosition.sub(positionWorld).normalize()
  const tangent=sight.x.mul(normalWorld.z).sub(sight.z.mul(normalWorld.x))
  const depth=sight.dot(normalWorld).abs().max(.28)
  const parallax=uv().mul(3).sub(vec2(tangent,sight.y).mul(.47).div(depth))
  const xRoom=fract(parallax.x.mul(.51))
  const curtain=smoothstep(.24,.39,xRoom.sub(.5).abs()).mul(smoothstep(.28,.72,shade))
  const ripple=sin(parallax.x.mul(31)).mul(.14).add(.83)
  const blinds=sin(parallax.y.mul(36)).mul(.13).add(.87)
  const blindShade=smoothstep(.015,.12,fwidth(parallax.y)).oneMinus()
  const slats=mix(float(1),blinds,blindShade.mul(smoothstep(.55,.76,shade)))
  const reveal=smoothstep(.03,.48,uv().y.mul(3)).mul(.54).add(.46)
  const inside=mix(vec3(.09,.16,.25),vec3(.27,.45,.57),shade)
  const drape=mix(vec3(.44,.36,.27),vec3(1.08,.86,.58),shade).mul(ripple)
  const interior=mix(inside,drape,curtain).mul(slats).mul(reveal)
  // A room has a single lamp temperature. A recessed lintel and the
  // lower panes stay dimmer, while gaps between curtains reveal the lamp.
  const lamp=sample(fieldMap,room.mul(5).add(11.5).div(40)).r
  const patch=parallax.x.mul(.51).add(lamp).fract().sub(.5).abs()
  const spill=smoothstep(.04,.48,patch).oneMinus().mul(.67).add(.56)
  const light=smoothstep(.42,.67,shade).mul(lightsOn).mul(slats).mul(spill)
  const warmth=mix(vec3(1.62,.69,.21),vec3(.58,.89,1.18),smoothstep(.48,.71,lamp))
  const cloth=mix(vec3(1),vec3(.54,.39,.24).mul(ripple),curtain)
  const grille=smoothstep(.013,.029,fract(uv().x.mul(3)).sub(.5).abs())
  const frame=mix(float(1),grille,smoothstep(.031,.085,fwidth(uv().x)).oneMinus().mul(.75))
  this.glazing.colorNode=interior
  this.glazing.emissiveNode=warmth.mul(cloth).mul(light).mul(reveal).mul(frame)
  this.glazing.envMapIntensity=1.42
  this.glazing.metalnessNode=float(0)
  // Upgrade architectural & road PBR surfaces using shared procedural ARM/normal
  // maps paired with the scanned KTX2/JPG textures (<= 5 samplers per material).
  // All dielectrics explicitly clamp metalness to 0 even when wet.
  const vCol=attribute('color','vec3')
  const wallBaseMap=materialMap('concrete_wall_004_Diffuse',true)
  const wallScanN=materialMap('concrete_wall_004_nor_gl')
  const wallScanArm=materialMap('concrete_wall_004_arm')
  // World-space vertical monsoon rain streaks & subtle macro weathering (origin-safe).
  const streakXZ=worldXZ.mul(vec2(.09,.09))
  const macroPatch=sample(fieldMap,worldXZ.mul(1/128)).r
  const rainStreak=sample(fieldMap,vec2(streakXZ.x.add(streakXZ.y),uv().y.mul(.12))).r
  const dampStreak=smoothstep(.58,.92,rainStreak).mul(smoothstep(.82,.15,normalWorld.y.abs()))
  const stuccoUV=uv().mul(2.15)
  const stuccoN=sample(finishes.stucco.normalMap,stuccoUV)
  const stuccoArm=sample(finishes.stucco.roughnessMap,stuccoUV)
  const wallAlb=sample(wallBaseMap,uv()).rgb
  const wallNeutral=wallAlb.mul(vec3(4.55,4.78,5.95))
  const wallStain=float(1).sub(dampStreak.mul(.12)).mul(macroPatch.mul(.09).add(.95))
  this.plaster.colorNode=mix(wallNeutral,vec3(.99,.98,.95),float(.58)).mul(vCol).mul(wallStain).mul(float(1).sub(moisture.mul(.2)))
  this.plaster.normalNode=normalMap(mix(sample(wallScanN,uv()).xyz,stuccoN.xyz,float(.76)),vec2(.32,.32))
  this.plaster.aoNode=stuccoArm.r.mul(sample(wallScanArm,uv()).r.mul(.32).add(.68)).mul(float(1).sub(dampStreak.mul(.1)))
  this.plaster.roughnessNode=mix(stuccoArm.g.mul(.88).add(.08).sub(dampStreak.mul(.12)),float(.54),moisture.mul(.62)).clamp(.38,.98)
  this.plaster.metalnessNode=float(0)
  // Detail bucket: bridges, kerbs, retaining walls, plinths, and legacy house walls.
  // Warm reddish vertex colors engage porous Kerala laterite relief without crushing dark plinths.
  const latMask=smoothstep(.04,.16,vCol.r.sub(vCol.g.max(vCol.b))).mul(smoothstep(.15,.45,vCol.r))
  const latUV=uv().mul(1.85)
  const latN=sample(finishes.laterite.normalMap,latUV)
  const latArm=sample(finishes.laterite.roughnessMap,latUV)
  const detScanN=sample(wallScanN,uv())
  const detScanArm=sample(wallScanArm,uv())
  const detAlb=wallAlb.mul(vec3(3.15,3.22,3.45)).mul(wallStain).mul(vCol)
  const detPore=mix(detAlb,detAlb.mul(latArm.r.mul(.22).add(.8)),latMask)
  this.detail.colorNode=detPore.mul(float(1).sub(moisture.mul(.22)))
  this.detail.normalNode=normalMap(mix(mix(detScanN.xyz,stuccoN.xyz,float(.45)),latN.xyz,latMask.mul(.78)),mix(vec2(.30),vec2(.56),latMask))
  this.detail.aoNode=mix(detScanArm.r.mul(.38).add(stuccoArm.r.mul(.38)).add(.24),latArm.r.mul(.48).add(.52),latMask)
  this.detail.roughnessNode=mix(mix(detScanArm.g.mul(.5).add(stuccoArm.g.mul(.5)),latArm.g,latMask).max(.35),float(.44),moisture.mul(.55))
  this.detail.metalnessNode=float(0)
  // Clay Mangalore roofs: preserve rich terracotta on warm/white vertex colors,
  // normalize base chroma when tinted blue/green/slate so painted tiles never turn muddy.
  const roofScan=sample(materialMap('clay_roof_tiles_02_Diffuse',true),uv()).rgb
  const roofN=sample(materialMap('clay_roof_tiles_02_nor_gl'),uv())
  const roofArm=sample(materialMap('clay_roof_tiles_02_arm'),uv())
  const mangN=sample(finishes.mangalore.normalMap,uv().mul(2.4))
  const mangArm=sample(finishes.mangalore.roughnessMap,uv().mul(2.4))
  const roofLum=roofScan.dot(vec3(.299,.587,.114)).mul(1.85).add(.04)
  const coolRoof=smoothstep(-.02,.18,vCol.b.max(vCol.g).sub(vCol.r)).max(smoothstep(.16,.02,vCol.r.sub(vCol.g).abs().add(vCol.r.sub(vCol.b).abs())))
  const roofMoss=smoothstep(.64,.94,macroPatch).mul(float(.28))
  const warmRoof=roofScan.mul(vec3(1.38,1.19,1.06)).mul(vCol)
  const neutralRoof=vec3(roofLum).mul(vCol)
  const weatheredRoof=mix(mix(warmRoof,neutralRoof,coolRoof.mul(.82)),vec3(.13,.16,.09),roofMoss)
  this.roof.colorNode=weatheredRoof.mul(float(1).sub(moisture.mul(.32)))
  this.roof.normalNode=normalMap(mix(roofN.xyz,mangN.xyz,float(.42)),vec2(.74,.74))
  this.roof.aoNode=roofArm.r.mul(mangArm.r.mul(.38).add(.62))
  this.roof.roughnessNode=mix(roofArm.g.mul(.65).add(mangArm.g.mul(.35)).add(roofMoss.mul(.35)),float(.24),moisture.mul(.78)).clamp(.2,.98)
  this.roof.metalnessNode=float(0)
  // Brushed/galvanized steel for guard rails, gates, railings & shelters
  // (avoids loud diagonal corrugated zebra chevrons on narrow highway beams).
  const steelUV=uv().mul(.85)
  const metalN=sample(finishes.metal.normalMap,steelUV)
  const metalArm=sample(finishes.metal.roughnessMap,steelUV)
  const steelBase=vCol.mul(macroPatch.mul(.1).add(.95)).mul(float(1).sub(moisture.mul(.1)))
  this.steel.colorNode=steelBase
  this.steel.normalNode=normalMap(metalN.xyz,vec2(.09,.09))
  this.steel.aoNode=metalArm.r.mul(.25).add(.75)
  this.steel.roughnessNode=mix(metalArm.g.mul(.42).add(.26),float(.18),moisture.mul(.68)).clamp(.16,.68)
  this.steel.metalnessNode=float(.74)
  // Rock cuts & laterite gravel shoulders stay strictly dielectric.
  const rockScan=sample(materialMap('rock_face_03_Diffuse',true),uv()).rgb
  const rockArm=sample(materialMap('rock_face_03_arm'),uv())
  const rockN=sample(materialMap('rock_face_03_nor_gl'),uv())
  this.rock.colorNode=rockScan.mul(vCol).mul(float(1).sub(moisture.mul(.36)))
  this.rock.normalNode=normalMap(rockN.xyz,vec2(.82,.82))
  this.rock.aoNode=rockArm.r
  this.rock.roughnessNode=mix(rockArm.g.max(.36),float(.32),moisture.mul(.72))
  this.rock.metalnessNode=float(0)
  const gravelScan=sample(materialMap('gravel_road',true),uv()).rgb
  const gravelArm=sample(materialMap('gravel_road_arm'),uv())
  const gravelRough=sample(materialMap('gravel_road_Rough'),uv()).g
  const gravelN=sample(materialMap('gravel_road_nor_gl'),uv())
  this.gravel.colorNode=gravelScan.mul(vec3(1.06,1.02,.96)).mul(vCol).mul(float(1).sub(moisture.mul(.42)))
  this.gravel.normalNode=normalMap(gravelN.xyz,vec2(.68,.68))
  this.gravel.aoNode=gravelArm.r
  this.gravel.roughnessNode=mix(gravelRough.max(.42),float(.36),moisture.mul(.68))
  this.gravel.metalnessNode=float(0)
  const asphalt=this.asphalt
  const tar=materialMap('asphalt_02',true)
  const normal=materialMap('asphalt_02_nor_gl')
  // The scanned aggregate runs continuously through a junction. Only
  // the paint needs the longitudinal UVs of an individual approach.
  const roadUV=worldXZ.mul(25/128)
  const asphaltArm=sample(materialMap('asphalt_02_arm'),roadUV)
  const paintUV=worldXZ.mul(.25)
  const chips=sample(tar,paintUV).r.mul(1.86).add(.35)
  this.marking.colorNode=vec3(chips.mul(float(.93).sub(moisture.mul(.28))))
  this.marking.normalNode=normalMap(sample(normal,paintUV),vec2(.36))
  this.marking.roughnessNode=mix(sample(materialMap('asphalt_02_arm'),paintUV).g.clamp(.38,.88),float(.14),moisture.mul(.82))
  this.marking.metalnessNode=float(0)
  const n=sample(normal,roadUV)
  const road=sample(tar,roadUV)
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

  // A clipped internal edge isn't a gravel shoulder. Only weather the
  // outside of a marked verge, not cuts between abutting streets.
  const grit=smoothstep(-.46,.13,lateral.sub(strip).add(scuff.sub(.5).mul(.58))).mul(side.min(1))
  const track=smoothstep(.08,.44,lateral.sub(strip.mul(.5)).abs().sub(.79).abs()).oneMinus()
  const oilBand=smoothstep(.04,.32,lateral.sub(strip.mul(.5)).abs()).oneMinus().mul(.14)
  const wear=float(.86).add(scuff.mul(.31)).add(basins.sub(.5).mul(.52)).sub(track.mul(.14)).sub(oilBand)
  const stained=mix(patched,vec3(.215,.168,.132).mul(scuff.add(.62)),grit.mul(.44))
  const grade=normalWorld.xz.length().div(normalWorld.y.abs().max(.01))
  const standing=pooling.mul(float(1).sub(smoothstep(.018,.096,grade).mul(.88)))
  const puddleEdge=smoothstep(.06,.34,standing).mul(smoothstep(.65,.95,standing).oneMinus())
  const film=moisture.mul(.34).add(standing.mul(.66))
  const aggregate=stained.mul(wear).mul(vec3(.45,.49,.59)).add(vec3(.021,.025,.04)).mul(float(1).sub(film.mul(.64).add(puddleEdge.mul(.12))))
  const pigment=vec3(1,.98,.86).mul(road.r.mul(1.35).add(.56)).mul(float(1).sub(film.mul(.26)))
  const cavity=smoothstep(.885,1,basins)
  const rim=smoothstep(.866,.91,basins).mul(cavity.oneMinus())
  const chipsAtRim=repairs.mul(vec3(.84,.69,.51)).mul(rim.mul(.82))
  asphalt.colorNode=mix(aggregate,pigment,paint).mul(cavity.mul(-.81).add(1)).add(chipsAtRim).mul(cloudLight)
  const drops=rainRipples().mul(film).mul(.54)
  const wave=cameraViewMatrix.mul(vec4(drops.x,0,drops.y,0)).xyz
  asphalt.normalNode=normalMap(n,vec2(.54,.54).mul(float(1).sub(standing.mul(.97)).sub(moisture.mul(.35))).max(.02)).add(wave).normalize()
  asphalt.aoNode=asphaltArm.r.mul(cavity.mul(-.49).add(1))
  // Dramatic dielectric roughness contrast: dry aggregate (~0.84) vs damp sheen (~0.16)
  // vs standing puddle mirror (~0.035), keeping metalness strictly 0.
  const dryRough=asphaltArm.g.mul(.92).add(.14).sub(track.mul(.09)).sub(oilBand.mul(.38)).sub(paint.mul(.16))
  asphalt.roughnessNode=mix(mix(dryRough,float(.16),moisture.mul(.82)),float(.035),standing).clamp(.03,1)
  asphalt.metalnessNode=float(0)
  const micro=n.xy.sub(.5).mul(float(.064).sub(standing.mul(.058)))
  const eye=cameraPosition.sub(positionWorld).normalize()
  const fresnel=float(1).sub(eye.dot(normalWorld).abs()).pow(4.6).mul(.76).add(.09)
  const nearby=smoothstep(50,126,positionWorld.xz.sub(viewer.xz).length()).oneMinus()
  // A cached road reflection is an image from an earlier camera. Project
  // the pavement into that view so the texture tracks the road between
  // refreshes. Fade newly exposed edges instead of stretching a border.
  const clip=this.roadProjection.mul(vec4(positionWorld,1))
  const previous=clip.xy.div(clip.w.max(.001)).mul(-.5).add(.5)
  const border=previous.sub(.5).abs()
  const valid=smoothstep(.458,.499,border.x.max(border.y)).oneMinus()
  asphalt.emissiveNode=this.reflection.rgb.mul(film.mul(film).max(standing.mul(.92))).mul(fresnel).mul(nearby).mul(this.reflected).mul(valid)
  this.reflection.uvNode=previous.add(wave.xz.mul(.11)).add(micro).clamp(.002,.998)
  const oceanKind=new T.Float32BufferAttribute(new Float32Array(this.ocean.geometry.attributes.position.count*3),3)
  for(let i=0;i<oceanKind.count;i++)oceanKind.setX(i,1)
  this.ocean.geometry.setAttribute('color',oceanKind)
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
 weather(pos:T.Vector3,x:number,z:number,wet:number,pools:number,mirrorScale:number,lamps:number,rain:number,forward:T.Vector3){
  time.value=worldClock.now()*.001%10000
  rainfall.value=rain;plantWetness.value=wet
  this.ocean.visible=this.atlas.coastDistance(x,z)<14000
  this.ocean.position.set(pos.x,-.16,pos.z)
  lightsOn.value=lamps;streetLight.value=lamps
  this.signs.emissiveIntensity=.14+lamps*.81
  vehicleLights(lamps)
  viewer.value.copy(pos)
  for(let axis=0;axis<2;axis++){
   const lit=signalPhase(axis,1-axis)
   this.lamps[axis].forEach((mat,index)=>mat.emissiveIntensity=lit===index?3:.035)
  }
  moisture.value=wet;runoff.value=pools
  const s=this.atlas.road(x,z,pos.y).s
  const target=this.reflection.target
  this.water.mirror.reflector.resolutionScale=this.reflection.reflector.resolutionScale=mirrorScale
  const roadWet=Math.max(wet,pools)>.22&&!!s
  const waterY=this.visibleWater(x,z,forward)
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
  const baked=this.archive.take(key)
  const missingStreets=band&&band.step<=16&&!this.atlas.streetsReady(ox,oz,band.size)
  const chunk=baked??(yield* work)
  const group=new T.Group()
  if(band){
   group.userData.band=band
   group.userData.missingStreets=missingStreets
  }
  else{
   group.userData.barriers=new Barriers(chunk.barriers)
   group.userData.walls=[]
   yield* streetBoards(this.atlas,key,ox,oz,group,this.boards)
   yield* dressFronts(this.atlas,key,ox,oz,chunk,this.maintenance)
  }
  for(const [kind,geometry] of chunk.parts){
   if(band)yield* supportRoadBanks(this.atlas,geometry,ox,oz,band)
   if(!band&&(kind==='detail'||kind==='plaster'))yield* wallFaces(geometry,group.userData.walls)
   const material=kind==='terrain'&&onlySoil(geometry)?this.rural:kind==='water'?this.water.sea:kind.startsWith('lamp')?
    this.lamps[+kind[4]][+kind[5]]:this[kind as Exclude<Surface,`lamp${number}${number}`|'water'>]
   const blocks=band?[geometry]:yield* splitBlocks(geometry,kind==='plaster'||kind==='detail'||kind==='steel')
   for(const block of blocks){
    const mesh=new T.Mesh(block,material)
    if(block.userData.detailEnds)mesh.onBeforeRender=streetDetail
    mesh.castShadow=['steel','rock','detail','plaster','roof'].includes(kind)
    mesh.receiveShadow=kind!=='hillside'&&!kind.startsWith('lamp')
    if(band){
     mesh.renderOrder=Math.log2(band.step)
     // The coarser grid can sink by at most .42 times its child radius.
     mesh.userData.clip=surfacePatches(block,band.size,band.radius,band.step===4?0:band.radius*.105)
    }else if(!mesh.castShadow&&!block.userData.detailEnds&&(block.index?.count??0)>=6000&&
      (kind==='gravel'||kind==='asphalt'||kind==='marking'||kind==='glazing')){
     mesh.userData.clip=surfacePatches(block,1024)
    }
    group.add(mesh)
   }
  }
  // A late range may arrive while the local generator is yielding.
  this.archive.discard(key)
  this.position(group,ox,oz)
  return group
 }
 crossingBank=(x:number,z:number,r:number,y?:number)=>this.blocked(x,z,r,y,true)
 blocked=(x:number,z:number,r:number,y?:number,crossing=false)=>{
  if(this.roadblock.blocked(x,z,r,y))return true
  if(this.atlas.blocked(x,z,true)||this.atlas.blocked(x-r,z,true)||this.atlas.blocked(x+r,z,true)||this.atlas.blocked(x,z-r,true)||this.atlas.blocked(x,z+r,true))return true
  for(const group of this.tiles.values())if(group.userData.barriers.hits(x,z,r,y,crossing))return true
  for(const group of this.vegetation.values()){
   if(Math.abs(x-group.userData.x-64)>67||Math.abs(z-group.userData.z-64)>67)continue
   if(group.userData.barriers.hits(x,z,r,y)||group.userData.fixtures?.hits(x,z,r,y))return true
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
  for(const byMaterial of this.groveBatches.values())for(const byVariant of byMaterial.values())for(const batch of byVariant.values())batch.mesh?.dispose()
  this.groveBatches.clear();this.groveBatchRoot.clear()
 }
 private pendingRoad?:{key:string,work:Generator<void,T.Group>}
 private pendingTerrain?:{key:string,work:Generator<void,T.Group>}
 private terrainTurn=0
 private maintenance={x:Infinity,z:Infinity}
 private growing?:{key:string,x:number,z:number,low:boolean,tiles:Map<string,T.Group>,work:Generator<void,T.Group>}
 private settled?:{x:number,z:number,low:boolean,revision:number,lead:StreamPoint}
 private frustum=new T.Frustum()
 private walls=new WallCuller()
 private reflectedView=new T.Frustum()
 private mirrorNormal=new T.Vector3()
 private lastMirrorNormal=new T.Vector3()
 private lastPlane=Infinity
 private clip=new T.Matrix4()
 private lastEye=new T.Vector3(Infinity,0,0)
 private lastPatchX=Infinity
 private lastPatchZ=Infinity
 private lastRotation=new T.Quaternion()
 private lastFov=0
 private lastAspect=0
 private mirrorActive=false
 private refreshMirror?:typeof this.reflection
 private lastMirror?:typeof this.reflection
 private mirrorTime=-1
 private capturedNormal=new T.Vector3()
 private capturedPlane=Infinity
 private mirrorEye=new T.Vector3()
 private mirrorRotation=new T.Quaternion()
 private bounds=new T.Sphere()
 private streetBox=new T.Box3()
 private landscape=new Map<number,LandscapeBatch>()
 private patchOffset=new T.Vector3()
 private patchVisible=(local:T.Box3)=>{
  const box=this.streetBox.copy(local).translate(this.patchOffset)
  // Include the largest possible eye translation and rotation before
  // the cached camera selection expires, also for the reflected view.
  const {min,max}=box,eye=this.lastEye
  const dx=Math.max(Math.abs(min.x-eye.x),Math.abs(max.x-eye.x))
  const dy=Math.max(Math.abs(min.y-eye.y),Math.abs(max.y-eye.y))
  const dz=Math.max(Math.abs(min.z-eye.z),Math.abs(max.z-eye.z))
  box.expandByScalar(6+Math.sqrt(dx*dx+dy*dy+dz*dz)*(this.mirrorActive?.055:.035))
  return this.frustum.intersectsBox(box)||this.mirrorActive&&this.reflectedView.intersectsBox(box)||!!this.rear?.intersectsBox(box)
 }
 // Reuse the camera and reflected frusta for moving meshes. Keep near
 // shadow casters and allow for motion between padded view updates.
 visible(x:number,y:number,z:number,radius:number){
  const b=this.bounds
  b.center.set(x,y,z)
  if(this.sunShadows&&b.center.distanceToSquared(this.lastEye)<55*55)return true
  b.radius=radius+3+b.center.distanceTo(this.lastEye)*.035
  if(this.rear?.intersectsSphere(b))return true
  return (this.frustum.intersectsSphere(b)||this.mirrorActive&&this.reflectedView.intersectsSphere(b))&&
    (this.mirrorActive||!this.walls.hidden(b))
 }
 private sunShadows=false
 private rear?:T.Frustum
 private lastRear=new T.Vector3()
 set rearView(frustum:T.Frustum|undefined){
  // The car can turn independently of a free-looking cockpit camera.
  if(this.rear!==frustum||frustum&&this.lastRear.dot(frustum.planes[5].normal)<.99982){
   this.lastEye.x=Infinity
   if(frustum)this.lastRear.copy(frustum.planes[5].normal)
  }
  this.rear=frustum
 }
 finishPrimaryView(){this.refreshMirror=undefined}
 get renderingReflection(){return !!this.refreshMirror}
 cullPlants(camera:T.PerspectiveCamera,x:number,z:number,time:number,adaptive:boolean,pressured:boolean,shadows:boolean){
  this.boards.update(performance.now()*.001)
  if(this.windfall.update(performance.now()*.001))this.lastEye.x=Infinity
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
  const road=active===this.reflection
  const interval=road?(pressured?.18:.075):(pressured?.095:.05)
  const travel=road?(pressured?5.2:2.4):(pressured?.85:.48)
  const reuse=adaptive&&mirror&&active===this.lastMirror&&active.reflector.hasOutput&&time-this.mirrorTime<interval&&
   this.mirrorEye.distanceToSquared(camera.position)<travel*travel&&
   Math.abs(this.mirrorRotation.dot(camera.quaternion))>(road?.9992:pressured?.99996:.99999)&&
   // Compare the new point against the plane actually captured. Comparing
   // two plane constants amplifies tiny grade changes far from the origin.
   this.capturedNormal.dot(n)>(pressured?.999:.99985)&&
   Math.abs(this.capturedNormal.dot(surface.position)-this.capturedPlane)<(pressured?.28:.16)
  this.refreshMirror=mirror&&!reuse?active:undefined
  this.lastMirror=mirror?active:undefined
  if(!reuse){
   if(mirror&&road)this.roadProjection.value.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
   this.capturedPlane=height;this.capturedNormal.copy(n)
   this.mirrorTime=time;this.mirrorEye.copy(camera.position);this.mirrorRotation.copy(camera.quaternion)
  }
  if((x-this.lastPatchX)**2+(z-this.lastPatchZ)**2<64&&
     this.lastEye.distanceToSquared(camera.position)<(this.walls.active?.12:4)&&
     Math.abs(this.lastRotation.dot(camera.quaternion))>.99996&&
     Math.abs(camera.fov-this.lastFov)<.45&&camera.aspect===this.lastAspect&&
     this.mirrorActive===mirror&&(!mirror||this.lastMirrorNormal.dot(n)>.99996&&Math.abs(this.lastMirrorNormal.dot(surface.position)-this.lastPlane)<1))return
  this.lastMirrorNormal.copy(n);this.lastPlane=height
  this.lastEye.copy(camera.position)
  this.lastPatchX=x;this.lastPatchZ=z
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
  for(const family of [this.chunks,this.woodland])for(const group of family.values()){
   if(!group.visible)continue
   this.patchOffset.copy(group.position)
   for(const mesh of group.children)if(mesh instanceof T.Mesh&&mesh.userData.clip){
    mesh.visible=mesh.userData.clip(x-group.userData.x,z-group.userData.z,this.patchVisible)
    if(mesh.visible&&(mesh.material===this.hillside||mesh.geometry.hasAttribute('density'))){
     let batch=this.landscape.get(mesh.renderOrder)
     if(!batch){
      batch=new LandscapeBatch(mesh,this.scene)
      this.landscape.set(mesh.renderOrder,batch)
     }
     batch.add(mesh)
    }
   }
  }
  for(const batch of this.landscape.values())batch.flush(this.origin)
  // Three tests a sphere for each street block. Long, flat batches can
  // intersect that sphere even when every vertex is behind the camera.
  // Reuse the tight boxes from splitBlocks. Keep the entire shadow volume
  // and allow for motion and rotation until the next visibility update.
  for(const group of this.tiles.values())for(const mesh of group.children){
   if(mesh.userData.clip){
    this.patchOffset.copy(group.position)
    mesh.visible=mesh.userData.clip(0,0,this.patchVisible)
    continue
   }
   if(!(mesh instanceof T.Mesh)||!mesh.geometry.boundingBox||!mesh.geometry.boundingSphere)continue
   const box=this.streetBox.copy(mesh.geometry.boundingBox).translate(group.position)
   const distance=box.distanceToPoint(camera.position)
   if(shadows&&mesh.castShadow&&distance<160){mesh.visible=true;continue}
   box.expandByScalar(5+(distance+2*mesh.geometry.boundingSphere.radius)*(mirror?.049:.031))
   mesh.visible=this.frustum.intersectsBox(box)||mirror&&this.reflectedView.intersectsBox(box)||!!this.rear?.intersectsBox(box)
  }
  for(const group of this.vegetation.values())trimGrove(group,x,z,this.frustum,mirror?this.reflectedView:undefined,this.walls,this.rear)
  // Grass is excluded from the reflection cameras. Cull individual
  // clumps near the boundary instead of drawing an entire 16 m tile.
  for(const group of this.grasses.values())if(group.visible)trimGrove(group,x,z,this.frustum,undefined,this.walls)
  // Compact both families before hiding their sources. A later trim would
  // re-enable those meshes and draw the grass twice, one frame apart.
  batchGroves([...this.vegetation.values(),...this.grasses.values()],this.groveBatchRoot,this.groveBatches)
 }
 setupLayers(camera:T.PerspectiveCamera){
  // Individual grass blades project to less than a pixel in the reduced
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
  this.roadblock.clear()
  this.settled=undefined
  this.mirrorTime=-1;this.lastMirror=undefined
  this.pendingRoad=this.pendingTerrain=undefined
  this.maintenance={x:Infinity,z:Infinity}
  this.clearPlants()
  for(const g of [...this.chunks.values(),...this.tiles.values()])dispose(g)
  this.chunks.clear();this.tiles.clear();this.shift(x,z)
 }
 async buildRoute(x:number,z:number,low:boolean){
  // Yield between work slices so the worker can deliver decoded tiles.
  // Also cap cheap retries when the only pending work is a download.
  const player={x,z}
  for(;;){
   const end=performance.now()+10
   for(let i=0;i<9&&performance.now()<end;i++){
    if(!this.advance(x,z,low,false,player,end)){
     // Wait until the arrival tiles leave the ready queue before fetching
     // the wider driving ring, which can otherwise displace those tiles.
     void this.archive.prepare(x,z,this.tiles,this.chunks)
     this.updateCoverage(x,z)
     return
    }
   }
   await new Promise(requestAnimationFrame)
  }
 }
 update(x:number,z:number,low:boolean,lead:StreamPoint){
  this.advance(x,z,low,true,lead,performance.now()+1.55)
  if(!this.settled||this.coverageDirty)this.updateCoverage(x,z)
 }
 private coverageDirty=true
 private updateCoverage(x:number,z:number){
  for(let i=0;i<3;i++)coverage.value.setComponent(i,coveredRadius(x,z,bands[i],this.chunks))
  this.coverageDirty=false
 }
 private advance(x:number,z:number,low:boolean,driving:boolean,lead:StreamPoint,end:number){
  // Once the preload rings are complete, a sub-metre move cannot expose
  // another tile. Keep drawing and culling while the camera rotates.
  const prev=this.settled
  if(prev&&prev.low===low&&prev.revision===this.atlas.streamRevision&&
   (x-prev.x)**2+(z-prev.z)**2<1&&(lead.x-prev.lead.x)**2+(lead.z-prev.lead.z)**2<16)return false
  this.settled=undefined
  this.coverageDirty=true
  if(Math.abs(x-this.origin.x)>800||Math.abs(z-this.origin.z)>800)this.shift(x,z)
  if(!driving||(x-this.maintenance.x)**2+(z-this.maintenance.z)**2>=64){
   this.maintenance={x,z}
   for(const [k,g] of this.chunks){
    const {size,radius}=g.userData.band
    const distance=tileDistance(x,z,g.userData.x,g.userData.z,size)
    const visible=distance<radius*.98+12
    if(visible&&!g.visible)this.lastEye.x=Infinity
    g.visible=visible
    if(distance>Math.min(14000,radius)+size*.6+140){
     dispose(g);this.chunks.delete(k)
    }
   }
   for(const [k,g] of this.tiles)if(Math.max(Math.abs(g.userData.x+512-x),Math.abs(g.userData.z+512-z))>1830){dispose(g);this.tiles.delete(k)}
  }
  // Always make progress on both roads and their terrain. A wide empty
  // terrain preload must not occupy the only slot as the player arrives.
  const player={x,z}
  let awaitingArchive=false
  if(!this.pendingRoad)for(const {i,j} of streamCells(player,750,lead)){
   const key=i+'_'+j,arr=this.atlas.drawableTile(key)
   if(this.tiles.has(key)||!arr)continue
   if(this.archive.warming(key,!driving)){awaitingArchive=true;continue}
   this.pendingRoad={key,work:this.mesh(key,i*1024,j*1024,buildTile(this.atlas,i,j,arr))}
   break
  }
  if(!this.pendingTerrain)for(const band of bands){
   const {size,step,radius}=band,range=Math.min(radius,14000)+size*.25
   let nearest=Infinity,bx=0,bz=0,key=''
   for(const aim of driving&&step===4?[player,lead]:[player]){
    for(let i=Math.floor((aim.x-range)/size);i<=Math.floor((aim.x+range)/size);i++)
     for(let j=Math.floor((aim.z-range)/size);j<=Math.floor((aim.z+range)/size);j++){
      const ox=i*size,oz=j*size,k=step+'_'+i+'_'+j
      if(tileDistance(aim.x,aim.z,ox,oz,size)>=range)continue
      // Re-cut provisional terrain once a late road arrives. Keep the old
      // mesh visible until the replacement is ready to submit.
      const existing=this.chunks.get(k)
      if(existing&&(!existing.userData.missingStreets||!this.atlas.streetsReady(ox,oz,size)))continue
      if(driving&&this.archive.warming(k)){awaitingArchive=true;continue}
      const score=streamRank(player,lead,ox,oz,size)
      if(score<nearest){nearest=score;bx=ox;bz=oz;key=k}
     }
   }
   if(key){this.pendingTerrain={key,work:this.mesh(key,bx,bz,buildTerrain(this.atlas,bx,bz,band),band)};break}
  }
  const preparing=!!(this.pendingRoad||this.pendingTerrain||awaitingArchive)
  const step=(kind:'pendingRoad'|'pendingTerrain',target:Map<string,T.Group>)=>{
   const pending=this[kind]
   if(!pending)return
   do{
    const next=pending.work.next()
    if(next.done){
     const g=next.value,band=g.userData.band
     if(band){
      g.visible=tileDistance(x,z,g.userData.x,g.userData.z,band.size)<band.radius*.98+12
     }
     this.lastEye.x=Infinity
     const old=target.get(pending.key)
     if(old)dispose(old)
     target.set(pending.key,g)
     this[kind]=undefined
     break
    }
   }while(performance.now()<end)
  }
  if(preparing){
   const terrainFirst=driving&&!!this.pendingTerrain&&++this.terrainTurn%4===0
   if(terrainFirst)step('pendingTerrain',this.chunks)
   if(!terrainFirst||performance.now()<end)step('pendingRoad',this.tiles)
   if(!terrainFirst&&(!driving||performance.now()<end))step('pendingTerrain',this.chunks)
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
    if(kind==='grass'||kind==='woods'){
     if(!g.visible&&range<visible)this.lastEye.x=Infinity
     g.visible=range<visible
    }
    if(kind==='woods')for(const mesh of g.children)
     if(mesh instanceof T.InstancedMesh)mesh.visible=range<reach.value*3.5+9
    if(range>limit+size*.31){
     dispose(g);tiles.delete(key)
     if(tiles===this.vegetation)this.lastEye.x=Infinity
    }
   }
   if(this.growing&&tiles!==this.grasses)continue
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
   if(tiles===this.woodland)for(const mesh of block.children){
    if(mesh instanceof T.Mesh&&mesh.geometry.hasAttribute('density')&&(mesh.geometry.index?.count??0)>=1800){
     mesh.userData.clip=surfacePatches(mesh.geometry,512,Infinity,31)
    }
   }
   if(tiles===this.vegetation){this.windfall.attach(block,bx,bz,performance.now()*.001);this.lastEye.x=Infinity}
   this.position(block,bx,bz);tiles.set(key,block)
  }
  const plantEnd=driving?Math.max(performance.now()+.25,end+.38):end
  if(next){
   const {key,x:bx,z:bz,tiles,kind,margin}=next
   if(kind!=='grass'){
    const work=kind==='woods'?woods(this.atlas,bx,bz,low):grove(this.atlas,bx,bz,kind==='near',low)
    this.growing={key,x:bx,z:bz,low,tiles,work}
   }else{
    const block=meadow(this.atlas,bx,bz,low)
    block.visible=margin<0
    if(block.visible)this.lastEye.x=Infinity
    publish(tiles,key,bx,bz,block)
   }
  }
  if(this.growing){
   const job=this.growing
   do{
    const part=job.work.next()
    if(part.done){
     if(job.tiles===this.woodland)part.value.visible=tileDistance(x,z,job.x,job.z,512)<reach.value*7
     publish(job.tiles,job.key,job.x,job.z,part.value)
     this.growing=undefined
     this.lastEye.x=Infinity
     break
    }
   }while(performance.now()<plantEnd)
   return true
  }
  if(next)return true
  if(!preparing)this.settled={x,z,low,revision:this.atlas.streamRevision,lead}
  return preparing
 }
}
