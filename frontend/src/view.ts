import * as T from 'three/webgpu'
import {attribute,vec2,vec3,vec4,uv,varying,fract,pass,rtt,uniform,fog,positionWorld,cameraPosition,smoothstep,mix,texture,textureSize,Fn,If,float} from 'three/tsl'
import {sharpen} from 'three/addons/tsl/display/SharpenNode.js'
import {fsr1} from 'three/addons/tsl/display/FSR1Node.js'
import {bloom} from 'three/addons/tsl/display/BloomNode.js'
import {gaussianBlur} from 'three/addons/tsl/display/GaussianBlurNode.js'
import {godrays} from 'three/addons/tsl/display/GodraysNode.js'
import {bilateralBlur} from 'three/addons/tsl/display/BilateralBlurNode.js'
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js'
import {Scenery,prepareMaps} from './scenery'
import {Atlas,clamp} from './map'
import {atmosphere,daylight,shaftStrength} from './daylight'
import {clouds} from './clouds'
import {breeze,sunDirection,sunlight,grassSamples} from './grove'
import {prepareSky,environment,skyTint,lightingBudget,savedQuality,renderRatio} from './lighting'
import {worldClock} from './clock'
import {download,loadTexture} from './downloads'
import {Resolution} from './resolution'
import type {RearView} from './rearView'

export type DriveTelemetryHint={
 speedKmh?:number
 driftRatio?:number
 nitro?:number
 boosting?:boolean
 exitTurbo?:number
 airborne?:boolean
 landingImpact?:number
}

export class View{
 scene=new T.Scene()
 camera=new T.PerspectiveCamera(60,1,.12,14000)
 renderer:T.WebGPURenderer
 sun=new T.DirectionalLight(0xffeed3,2.1)
 private beams=[-1,1].map(()=>new T.SpotLight(0xfff4de,0,88,.36,.84,1.35))
 private rearGlow=new T.PointLight(0x3bc8ff,0,14,1.8)
 private beamTarget=new T.Vector3()
 ambient=new T.HemisphereLight(0xd9eeff,0xa89278,1.1)
 land!:Scenery
 sky!:T.DataTexture
 private precipitation=uniform(new T.Vector3())
 private rainOffset=uniform(new T.Vector3())
 private rainTime=uniform(0)
 private rain=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicNodeMaterial({transparent:true,depthWrite:false,fog:false}))
 private spray=new T.InstancedMesh(new T.SphereGeometry(1,5,3),
  new T.MeshLambertMaterial({color:0xc9e9ee,transparent:true,opacity:.76,depthWrite:false}),228)
 private droplet=new T.Object3D()
 private resolution=new Resolution()
 private sharpenAmount=uniform(0)
 private pressured=false
 private relief=0
 wet=0
 puddles=0
 flash=0
 condition='Clear'
 private haze=uniform(new T.Color(0x819caa))
 private sunFogDir=uniform(new T.Vector3(1,0,0))
 private sunFogColor=uniform(new T.Color(0xffbd7c))
 private sunFogWarm=uniform(0)
 private density=uniform(.00019)
 private warm=new T.Color(0xff894d)
 private clear=new T.Color(0xfff3d6)
 private overcast=new T.Color(0xa9c3de)
 private nightHaze=new T.Color(0x2f486f)
 private skylight=new T.Color(0xfff4d6)
 private constrained=matchMedia('(pointer:coarse)').matches||((navigator as Navigator&{deviceMemory?:number}).deviceMemory??8)<=4||navigator.hardwareConcurrency<=4
 mode:string=savedQuality(localStorage.getItem('graphics'))
 private budget=lightingBudget(this.mode,this.constrained)
 get low(){return this.budget.low}
 private clouds=clouds()
 private fsr?:ReturnType<typeof fsr1>
 private sharp?:ReturnType<typeof sharpen>
 private glow?:ReturnType<typeof bloom>|ReturnType<typeof gaussianBlur>
 private highlights?:ReturnType<typeof rtt>
 private shafts?:ReturnType<typeof godrays>
 private diffuseShafts?:ReturnType<typeof bilateralBlur>
 private sunView=uniform(new T.Vector3())
 private field=uniform(new T.Vector2())
 private scatter=uniform(new T.Vector3())
 private inverseRotation=new T.Quaternion()
 private shutter=uniform(0)
 private nitroFX=uniform(0)
 private shadowTexel=uniform(1/1536)
 cinematic=localStorage.getItem('cinematic')!=='off'
 motion=localStorage.getItem('motion')==='on'&&!matchMedia('(prefers-reduced-motion: reduce)').matches
 pipeline?:T.RenderPipeline
 scenePass?:ReturnType<typeof pass>
 constructor(){
  this.scene.matrixAutoUpdate=false
  const canvas=document.querySelector<HTMLCanvasElement>('#world')!
  const forceWebGL=new URLSearchParams(location.search).get('renderer')==='webgl'
  // MSAA belongs to the geometry pass. The canvas receives a full-screen
  // reconstructed triangle and gains no edge coverage from another resolve.
  this.renderer=new T.WebGPURenderer({canvas,forceWebGL,antialias:false,powerPreference:'high-performance'})
  // Independent streaks in a wrapping world-space volume. All movement
  // happens in the vertex shader, including wind and near-camera fade.
  const drops=new Float32Array(5400*8)
  for(let i=0;i<drops.length;i+=8){
   const x=Math.random(),y=Math.random(),z=Math.random(),speed=8+Math.random()*6
   drops.set([x,y,z,speed,x,y,z,-speed],i)
  }
  const g=this.rain.geometry,m=this.rain.material
  g.setAttribute('position',new T.BufferAttribute(new Float32Array(drops.length/4*3),3))
  g.setAttribute('drop',new T.BufferAttribute(drops,4))
  const drop=attribute('drop','vec4'),size=vec3(46,17,46)
  const velocity=vec3(this.precipitation.x,drop.w.abs().negate(),.83)
  const p=fract(drop.xyz.add(velocity.mul(this.rainTime).sub(this.rainOffset).div(size))).sub(.5).mul(size)
  const tip=drop.w.lessThan(0).select(1,0)
  const radius=p.length()
  m.positionNode=p.add(velocity.mul(tip).mul(drop.x.mul(.009).add(.006)))
  const fade=smoothstep(1.4,4.6,radius).mul(smoothstep(14,23,radius).oneMinus())
  m.opacityNode=varying(fade.mul(tip.mul(.84).add(.16)).mul(drop.z.mul(.65).add(.35))).mul(this.precipitation.y)
  m.colorNode=vec3(.68,.79,.88).mul(this.precipitation.z)
  this.rain.frustumCulled=this.spray.frustumCulled=false
  this.rain.layers.set(1)
  this.spray.visible=false
  this.scene.add(this.spray)
  this.scene.add(this.sun,this.sun.target,this.ambient,this.rain,this.rearGlow)
  for(const beam of this.beams)this.scene.add(beam,beam.target)
 }
 async loadWorld(atlas:Atlas){
  await this.renderer.init()
  await Promise.all([prepareMaps(this.renderer,this.low,this.budget.adaptive),this.init()])
  this.land=new Scenery(this.scene,atlas,this.constrained)
  this.land.setupLayers(this.camera)
  return this.land
 }
 async prepareDrive(actors:T.Object3D[],vehicles:T.Group[],rearView:RearView){
  // Match the driving pass's sample count and attachments. Compiling for
  // the canvas alone leaves the first offscreen draw to compile mid-drive.
  const r=this.renderer,target=r.getRenderTarget(),mrt=r.getMRT()
  const grass=grassSamples(this.low)
  const temporary=[...vehicles,...grass]
  const samples=[...actors,this.rain]
  for(const root of temporary)root.traverse(object=>{if(object instanceof T.Mesh)samples.push(object)})
  const saved=samples.map(object=>({object,visible:object.visible,culled:object.frustumCulled}))
  try{
   this.scene.add(...temporary)
   for(const {object} of saved){object.visible=true;object.frustumCulled=false}
   // The mirrors, wet roads and water all use a single-sample half-float
   // target. Keep both animal and pedestrian rigs and the traffic samples
   // visible for that pipeline even when the starting road is dry.
   await rearView.prepare(r,this.scene)
   if(this.scenePass){
    r.setRenderTarget(this.scenePass.renderTarget)
    r.setMRT(this.scenePass.getMRT())
   }
   await r.compileAsync(this.scene,this.camera)
  }finally{
   r.setRenderTarget(target);r.setMRT(mrt)
   for(const {object,visible,culled} of saved){object.visible=visible;object.frustumCulled=culled}
   this.scene.remove(...temporary)
   for(const g of grass)g.dispose()
  }
 }
 async init(){
  const r=this.renderer
  const job=download()
  const hdr=await loadTexture(new HDRLoader(),'/sky.hdr',job.progress).finally(job.finish)
  prepareSky(hdr,this.low)
  this.sky=hdr;hdr.mapping=T.EquirectangularReflectionMapping
  this.scene.environment=hdr;this.scene.environmentNode=environment(hdr)
  this.scene.background=new T.Color(0x182636)
  this.scene.environmentIntensity=.81
  r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=1
  const s=this.sun;s.castShadow=true;s.shadow.autoUpdate=false
  s.shadow.normalBias=.01;s.shadow.bias=-.000048
  Object.assign(s.shadow.camera,{left:-38,right:38,bottom:-38,top:38,near:1,far:200})
  s.shadow.camera.updateProjectionMatrix()
  r.shadowMap.type=T.PCFShadowMap
  // On Fast mode keep one hardware 2x2 PCF footprint. On higher presets use
  // a tight 4-tap rotated cross jitter for softer grounded contact shadows
  // under cars, veranda pillars, and roadside palms.
  s.shadow.filterNode=({depthTexture,shadowCoord})=>{
   const d=shadowCoord.xy.sub(.5).abs()
   const edge=smoothstep(.413,.498,d.x.max(d.y)).oneMinus()
   if(this.low){
    const occluded=texture(depthTexture,shadowCoord.xy).compare(shadowCoord.z).oneMinus()
    return occluded.mul(edge).oneMinus()
   }
   const texel=vec2(this.shadowTexel)
   const oA=vec2(.62,.28).mul(texel),oB=vec2(-.28,.62).mul(texel)
   const t0=texture(depthTexture,shadowCoord.xy.add(oA)).compare(shadowCoord.z)
   const t1=texture(depthTexture,shadowCoord.xy.sub(oA)).compare(shadowCoord.z)
   const t2=texture(depthTexture,shadowCoord.xy.add(oB)).compare(shadowCoord.z)
   const t3=texture(depthTexture,shadowCoord.xy.sub(oB)).compare(shadowCoord.z)
   const occluded=t0.add(t1).add(t2).add(t3).mul(.25).oneMinus()
   return occluded.mul(edge).oneMinus()
  }
  // Aerial perspective with subtle Mie forward scatter toward the low sun.
  // Keeps foreground road & greenery sharp while giving hills airy depth.
  const viewVec=positionWorld.sub(cameraPosition)
  const distance=viewVec.length()
  const sunGlow=viewVec.div(distance.max(.001)).dot(this.sunFogDir).max(0).pow(5).mul(this.sunFogWarm)
  const valley=smoothstep(-250,600,cameraPosition.y.sub(positionWorld.y))
  const depth=distance.mul(this.density).mul(mix(.64,1.25,valley))
  const factor=depth.div(depth.add(1)).mul(.87)
  this.scene.fogNode=fog(mix(this.haze,this.sunFogColor,sunGlow.mul(.44)),factor)
  this.scene.add(this.clouds.mesh)
  this.quality(this.mode)
  addEventListener('resize',()=>this.resize())
 }
 resize(){
  const r=this.renderer
  this.camera.aspect=innerWidth/innerHeight
  this.camera.updateProjectionMatrix()
  r.setPixelRatio(renderRatio(this.mode,this.low,innerWidth,innerHeight,devicePixelRatio))
  r.setSize(innerWidth,innerHeight,false)
  this.scenePass?.setResolutionScale(this.resolution.scale)
 }
 quality(value:string){
  this.resolution=new Resolution()
  this.sharpenAmount.value=0
  this.pressured=false;this.relief=0
  this.mode=value;localStorage.setItem('graphics',value)
  this.budget=lightingBudget(value,this.constrained)
  const {shadowSize,samples}=this.budget
  this.renderer.shadowMap.enabled=true
  this.sun.shadow.mapSize.setScalar(shadowSize)
  this.shadowTexel.value=1/shadowSize
  this.sun.shadow.needsUpdate=true
  this.pipeline?.dispose();this.scenePass?.dispose();this.sharp?.dispose();this.fsr?.dispose();this.glow?.dispose()
  this.highlights?.dispose()
  this.shafts?.dispose();this.diffuseShafts?.dispose()
  this.shafts=undefined;this.diffuseShafts=undefined
  this.highlights=undefined;this.glow=undefined
  this.sharp=undefined;this.fsr=undefined
  // Resolve polygon coverage once, before any colour grade or upscaling.
  // The composite consumes linear RGB, never scene alpha. Where supported,
  // store each HDR sample in four bytes instead of eight, retaining the
  // same MSAA coverage and a separate full-precision depth attachment.
  this.scenePass=pass(this.scene,this.camera,{samples,resolveDepthBuffer:!this.low&&this.cinematic})
  if(this.budget.adaptive&&this.renderer.hasFeature('rg11b10ufloat-renderable')){
   // Keep the shader output RGBA for source-alpha blending. Only the
   // WebGPU attachment is RGB. Three's type union lists GL names only.
   this.scenePass.renderTarget.texture.internalFormat='rg11b10ufloat' as T.PixelFormatGPU
  }
  this.pipeline=new T.RenderPipeline(this.renderer)
  this.output()
  this.resize()
 }
 private output(){
  const p=this.scenePass!,pipe=this.pipeline!,image=p.getTextureNode('output')
  if(this.mode==='FSR 1'&&this.resolution.scale<1){
   this.fsr??=fsr1(image,.42,true)
   pipe.outputNode=this.fsr
  }else if(this.mode==='FSR 1'){
   // FSR's contrast-adaptive sharpening alone at native resolution.
   this.sharp??=sharpen(image,.42,true)
   pipe.outputNode=this.sharp
  }else{
   pipe.outputNode=image
  }
  let color=(pipe.outputNode as T.Node<'vec4'>).rgb
  if(this.budget.adaptive){
   // Reconstruct in the final HDR composite. Sampling the four neighbours
   // here avoids two full-size half-float targets and a shader switch on
   // the first size change. At native resolution skip the extra taps.
   const amount=this.sharpenAmount
   color=Fn(()=>{
    const center=image.rgb.toVar()
    If(amount.greaterThan(0),()=>{
     const step=vec2(1).div(vec2(textureSize(image)))
     const x=vec2(step.x,0),y=vec2(0,step.y)
     const a=image.sample(uv().sub(x)).rgb,b=image.sample(uv().add(x)).rgb
     const c=image.sample(uv().sub(y)).rgb,d=image.sample(uv().add(y)).rgb
     // Bound sharpening by local contrast to avoid dark outlines around
     // the sun, headlights and narrow palm fronds.
     const lo=a.min(b).min(c.min(d)),hi=a.max(b).max(c.max(d))
     const delta=center.sub(a.add(b).add(c).add(d).mul(.25))
     const limit=hi.sub(lo).mul(.17).min(center.mul(.35))
     center.addAssign(delta.mul(amount).clamp(limit.negate(),limit))
    })
    return center
   })()
  }
  if(!this.low&&this.motion){
   // Keep road centre, foreground car, stationary frames and HUD sharp.
   // Sample the raw scene instead of repeating reconstruction per tap.
   const radial=uv().sub(.5)
   const weight=smoothstep(.21,.49,radial.x.abs()).mul(this.shutter.max(this.nitroFX.mul(.92)))
   const delta=radial.mul(weight).mul(mix(float(.008),float(.019),this.nitroFX))
   const streak=image.sample(uv().sub(delta)).rgb.add(image.sample(uv().add(delta)).rgb).mul(.5)
   color=mix(color,streak,weight.mul(mix(float(.38),float(.56),this.nitroFX)))
  }
  if(!this.low&&this.cinematic){
   const light=color.dot(vec3(.2126,.7152,.0722))
   const grade=mix(vec3(.965,1.008,1.08),vec3(1.058,1.008,.925),smoothstep(.04,.72,light))
   color=mix(vec3(light),color,1.09).max(0).mul(grade)
   // Subtle peripheral cyan/speed-tunnel energy cue during nitro boost surge.
   const edge=uv().sub(.5).length()
   const boostRim=smoothstep(.36,.72,edge).mul(this.nitroFX)
   color=color.add(vec3(.06,.26,.46).mul(boostRim.mul(.38)))
   if(this.mode==='Auto'){
    // Bright pass plus two separable passes instead of five blur levels
    // and a composite. Threshold in linear HDR before the final grade.
    const rgb=image.rgb
    const mask=smoothstep(1.16,1.61,rgb.dot(vec3(.2126,.7152,.0722)))
    this.highlights??=rtt(vec4(rgb.mul(mask),1),null,null,{resolutionScale:.12,depthBuffer:false})
    this.glow??=gaussianBlur(this.highlights,1,2)
    color=color.add(this.glow.rgb.mul(.16))
   }else{
    if(!this.glow){
     const glow=this.glow=bloom(image,.13,.27,1.24)
     glow.smoothWidth.value=.45
     glow.setResolutionScale(.24)
    }
    color=color.add(this.glow.rgb)
   }
   // March through the directional shadow map only up to the first
   // visible surface. Full-resolution depth also limits the upsampled
   // scattering over the nearby car, branches and cockpit silhouettes.
   if(!this.shafts){
    const shafts=this.shafts=godrays(p.getTextureNode('depth'),this.camera,this.sun)
    shafts.resolutionScale=this.budget.shaftScale
    shafts.raymarchSteps.value=this.budget.adaptive?16:30
    shafts.density.value=.8
    shafts.maxDensity.value=.36
    shafts.distanceAttenuation.value=1
    this.diffuseShafts=bilateralBlur(shafts.getTextureNode(),undefined,1,.058)
    // Leave both passes registered across time-of-day changes. Skip the
    // per-frame raymarch and both blur passes in darkness or a downpour.
    for(const node of [shafts,this.diffuseShafts]){
     node.getUpdateBeforeType=()=>this.scatter.value.x>0?'frame':'none'
    }
   }
   const sight=vec3(uv().sub(.5).mul(this.field),-1).normalize()
   const alignment=sight.dot(this.sunView).max(0)
   const phase=alignment.pow(6).mul(.92).add(.08)
   const depth=p.getViewZNode().negate()
   const visibility=this.diffuseShafts!.r.min(depth.sub(1.2).max(0).mul(.006))
   color=color.add(this.scatter.mul(phase).mul(visibility))
  }
  pipe.outputNode=vec4(color,1)
  pipe.needsUpdate=true
 }
 frameInterval(seconds:number){
  if(this.mode==='Auto')this.resolution.frameInterval(seconds)
 }
 measure(fps:number){
  if(this.mode==='Native')return
  // Avoid toggling quality every time a heavy reflection pass runs.
  if(fps<54){this.pressured=true;this.relief=0}
  else if(this.pressured){
   this.relief=fps>=59?this.relief+1:0
   if(this.relief>=6)this.pressured=false
  }
  const native=this.resolution.scale===1
  if(!(this.mode==='Auto'?this.resolution.auto(fps):this.resolution.measure(fps,60)))return
  this.scenePass!.setResolutionScale(this.resolution.scale)
  if(this.budget.adaptive)this.sharpenAmount.value=Math.min(.76,(1-this.resolution.scale)*3.2)
  else if(native!==(this.resolution.scale===1))this.output()
 }
 splash(entry?:{x:number,z:number,level:number,age:number,power:number}){
  this.spray.visible=!!entry
  if(!entry){this.land.impact(0,0,0,0);return}
  const {x,z,level,age,power}=entry
  this.land.impact(x,z,age,power)
  this.spray.position.set(x-this.land.origin.x,level,z-this.land.origin.z)
  const blob=this.droplet
  for(let i=0;i<this.spray.count;i++){
   const a=i*2.39996,t=Math.max(0,age-(i%13)*.007)
   const v=1.4+power*(1.8+(i*39%97)*.071),r=.36+power*.63+t*(2.8+v*.58)
   const y=t*(v-4.905*t),size=(.013+(i%6)*.008)*power
   blob.position.set(Math.sin(a)*r,y,Math.cos(a)*r)
   blob.scale.set(size,size*(2.9-age*4),size)
   blob.rotation.set(.5,a,0,'YXZ')
   blob.updateMatrix()
   this.spray.setMatrixAt(i,blob.matrix)
  }
  this.spray.instanceMatrix.needsUpdate=true
 }
 private rainfall(rain:number,time:number,light:number){
  this.rain.visible=rain>.008
  if(!this.rain.visible)return
  const {position}=this.camera
  this.rainTime.value=time
  this.rainOffset.value.set((position.x+this.land.origin.x+1.6*Math.sin(time*.85))%46,position.y%17,(position.z+this.land.origin.z)%46)
  this.rain.geometry.setDrawRange(0,Math.floor((this.low?2200:3800)*rain)*2)
  this.rain.position.copy(position)
  this.precipitation.value.set(1.8+rain*1.7+Math.sin(time*.53)*1.1,.12+.16*rain,.15+.69*light+this.flash*.72)
 }
 private sunAxis=new T.Vector3()
 private sideAxis=new T.Vector3()
 private upAxis=new T.Vector3()
 private lightAnchor=new T.Vector3()
 private lastShadow=-1
 private shadowCenter=new T.Vector3(Infinity,0,0)
 private forward=new T.Vector3()
 draw(pos:T.Vector3,time:number,x:number,z:number,vehicle?:T.Group,speed=0,telemetry?:DriveTelemetryHint){
  const boosting=!!telemetry?.boosting
  const exitTurbo=clamp(telemetry?.exitTurbo??0,0,1)
  const kmh=telemetry?.speedKmh??speed*3.6
  this.shutter.value=clamp((speed-13)/30,0,1)
  const boostTarget=boosting?1:Math.max(exitTurbo*.72,clamp((kmh-155)/80,0,.45))
  this.nitroFX.value+=(boostTarget-this.nitroFX.value)*.22
  // Shared clock and moving fronts keep adjacent districts in phase.
  const seconds=worldClock.now()/1000
  const weather=(t:number)=>Math.sin(t/77+x/40000)+.58*Math.cos(t/51+z/36000)
  const front=weather(seconds)
  const rain=clamp((front-.64)*1.55,0,1)
  const sky=daylight(seconds),sun=sky.warm
  const lights=Math.max(sky.night,Math.min(1,rain*1.12))
  const clouds=this.clouds
  clouds.wet.value=rain
  clouds.sun.value.copy(sky.sun).normalize();clouds.moon.value.copy(sky.moon).normalize()
  const air=atmosphere(clouds.sun.value.y,this.camera.position.y)
  clouds.air.value=air.density
  clouds.incident.value.set(air.red,air.green,air.blue)
  clouds.lightLevel.value=sky.light*(1-rain*.52)
  clouds.rotation.value=sky.progress*2*Math.PI;clouds.warm.value=sky.warm*(1-rain)
  clouds.phase.value=sky.phase
  const mist=clamp((pos.y-380)/1100,0,1)*clamp(.5+.48*Math.cos(seconds/111+z/65000),0,1)
  this.wet=clamp((front-.41)*1.32,0,1)
  // Evaluate recent rainfall at this location so late arrivals see the
  // same standing water and have the same tyre grip as existing drivers.
  this.puddles=0
  for(let i=12;i>=0;i--){
   const previous=clamp((weather(seconds-i*10)-.64)*1.55,0,1)
   this.puddles+=(previous-this.puddles)*(previous>this.puddles?.81:.175)
  }
  const strike=seconds%19.73
  this.flash=rain>.68?.38*Math.exp(-Math.pow((strike-.25)/.22,2)):0
  if(this.flash>0){
   const azimuth=Math.floor(seconds/19.73)*2.399963
   clouds.lightning.value.set(Math.cos(azimuth),.39,Math.sin(azimuth)).normalize()
  }
  this.condition=rain>.68?'Thunderstorm':rain>.15?'Monsoon rain':mist>.65?'Mountain mist':sky.night>.77?'Night':sun>.54?'Golden hour':'Partly cloudy'
  // Keep foreground tropical greens & stucco crisp while giving hills airy depth.
  this.density.value=.00036+.00215*rain*rain+.00135*mist+.00036*sky.night
  this.haze.value.set(0x7fd2f7).lerp(this.warm,sun*.52).lerp(this.overcast,rain*.85)
  this.haze.value.multiplyScalar((.18+.82*sky.light)*(1-.55*rain)+this.flash)
  if(sky.night>0)this.haze.value.lerp(this.nightHaze,sky.night*.58)
  this.sunFogDir.value.copy(clouds.sun.value)
  this.sunFogColor.value.set(0xffe6b8).lerp(this.warm,.35+sun*.55)
  this.sunFogWarm.value=sky.light*(1-rain*.88)*(.24+sun*.76)
  clouds.flash.value=this.flash
  skyTint(sky.light,sun,rain)
  this.scene.environmentIntensity=(.21+.46*sky.light)*(1-.33*rain)+this.flash*2.2
  const moonlit=sky.moonlit
  this.sun.color.copy(this.clear).lerp(this.warm,.11+sun*.84).lerp(this.overcast,rain)
  if(moonlit)this.sun.color.set(0x8ec1ff)
  this.sun.intensity=(moonlit?.94*sky.moonlight:3.65*sky.light*clamp(sky.sun.y*4.5,0,1))*(1-.93*rain)+this.flash*5.2
  sunDirection.value.copy(clouds.sun.value)
  sunlight.value=moonlit?0:this.sun.intensity*.26
  this.ambient.intensity=.56+sky.light*(.84+rain*.25)+this.flash*2.1
  this.ambient.groundColor.set(0x8a6d56).lerp(this.overcast,sky.light*.24)
  this.ambient.color.set(0x8eb8ff).lerp(this.skylight,sky.light*.82)
  this.renderer.toneMappingExposure=1.24-.39*sky.light+.065*rain
  const {adaptive,mirrorScale}=this.budget
  this.land.weather(pos,x,z,this.wet,this.puddles,this.pressured?mirrorScale*.66:mirrorScale,lights,rain,this.camera.getWorldDirection(this.forward))
  this.land.cullPlants(this.camera,x,z,time,adaptive&&this.flash<.01,this.pressured,this.sun.castShadow)
  const dim=lights<.02?0:lights
  for(let i=0;i<this.beams.length;i++){
   const lamp=this.beams[i],side=i*2-1
   if(!vehicle){lamp.intensity=0;continue}
   lamp.intensity=dim*215
   const length=vehicle.userData.nose??2.1
   const lens=vehicle.userData.headlights
   lamp.position.set(side*(lens?.[0]??.66),lens?.[1]??.77,lens?.[2]??-length).applyQuaternion(vehicle.quaternion).add(vehicle.position)
   this.beamTarget.set(side*2.32,-.56,-34).applyQuaternion(vehicle.quaternion).add(vehicle.position)
   lamp.target.position.copy(this.beamTarget)
  }
  // Single dynamic rear ground-bounce light: electric cyan nitro flame, warm
  // exit-turbo amber, or subtle red brake/tail bounce gated down in daylight rain.
  if(!vehicle){
   this.rearGlow.intensity=0
  }else{
   const tailLen=(vehicle.userData.length??4.2)*.56
   this.rearGlow.position.set(0,.58,tailLen).applyQuaternion(vehicle.quaternion).add(vehicle.position)
   if(boosting){
    this.rearGlow.color.setHex(0x36caff)
    this.rearGlow.intensity=18+Math.sin(time*46)*4
   }else if(exitTurbo>.1){
    this.rearGlow.color.setHex(0xff9b38)
    this.rearGlow.intensity=exitTurbo*14
   }else if(sky.night>.18||rain>.25&&telemetry?.driftRatio){
    const nightWeight=clamp(sky.night*1.25,.08,1)
    this.rearGlow.color.setHex(0xff2820)
    this.rearGlow.intensity=nightWeight*(telemetry?.driftRatio?5.2:2.6)
   }else{
    this.rearGlow.intensity=0
   }
  }
  const origin=this.land.origin
  breeze.value.set(seconds*1.84%(Math.PI*200),.25+.13*Math.sin(seconds*.42)+rain*.85,(origin.x*.117+origin.z*.078)%(Math.PI*200))
  this.clouds.mesh.position.copy(this.camera.position)
  this.clouds.cover.value=.501-rain*.26
  this.clouds.drift.value.set((seconds*.0005)%5,(seconds*.000155)%5)
  this.rainfall(rain,seconds%4096,sky.light)
  // Align to the shadow camera's axes, independently of the floating origin.
  const grid=2*this.sun.shadow.camera.right/this.sun.shadow.mapSize.x
  const light=this.sunAxis.copy(sky.source).normalize().multiplyScalar(86)
  if(this.shafts){
   const projection=this.camera.projectionMatrix.elements
   this.field.value.set(2/projection[0],-2/projection[5])
   this.sunView.value.copy(clouds.sun.value).applyQuaternion(this.inverseRotation.copy(this.camera.quaternion).invert())
   // Rearward scattering is already supplied by aerial perspective.
   // Fade out the raymarch completely before the sun is behind the viewer.
   const strength=shaftStrength(sky.sun.y,rain,mist)*clamp((.33-this.sunView.value.z)*2.1,0,1)
   this.scatter.value.copy(clouds.incident.value).multiplyScalar(1.65*strength)
   this.shafts.resolutionScale=this.budget.shaftScale*(this.pressured?.72:1)
  }
  const side=this.sideAxis.set(light.z,0,-light.x).normalize()
  const up=this.upAxis.crossVectors(light,side).normalize()
  const anchor=this.lightAnchor.set(x,pos.y,z)
  for(const axis of [side,up]){
   const v=axis.dot(anchor)
   anchor.addScaledVector(axis,Math.round(v/grid)*grid-v)
  }
  anchor.x-=this.land.origin.x;anchor.z-=this.land.origin.z
  this.sun.target.position.copy(anchor)
  this.sun.position.copy(anchor).add(light)
  // The shadow map already lives in world space. Reuse it between small
  // lighting steps, refreshing immediately as the vehicle moves.
  const interval=adaptive?this.pressured?1/15:1/26:1/60
  // A planar reflection already submits a second scene. Stagger scheduled
  // sun updates by at most one short frame. Motion still invalidates both.
  const elapsed=time-this.lastShadow
  const stagger=adaptive&&this.land.renderingReflection&&elapsed<interval+(this.pressured?.064:.018)
  if((elapsed>=interval&&!stagger)||pos.distanceToSquared(this.shadowCenter)>(adaptive?this.pressured?6.25:2.25:.64)){
   this.sun.shadow.needsUpdate=true
   this.lastShadow=time;this.shadowCenter.copy(pos)
  }
 }
 render(){
  const extraPass=this.land.renderingReflection||this.sun.shadow.needsUpdate
  // Reflections and shadow passes share the primary scene transforms.
  const auto=this.scene.matrixWorldAutoUpdate
  if(extraPass&&auto){
   this.scene.updateMatrixWorld()
   this.scene.matrixWorldAutoUpdate=false
  }
  try{
   if(this.pipeline)this.pipeline.render()
   else this.renderer.render(this.scene,this.camera)
  }finally{
   this.scene.matrixWorldAutoUpdate=auto
   this.land.finishPrimaryView()
  }
  return extraPass
 }
}
