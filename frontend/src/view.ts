import * as T from 'three/webgpu'
import {attribute,vec2,vec3,vec4,uv,textureSize,varying,fract,pass,mrt,rtt,output,velocity,uniform,fog,positionWorld,cameraPosition,smoothstep,mix} from 'three/tsl'
import {taau} from 'three/addons/tsl/display/TAAUNode.js'
import {sharpen} from 'three/addons/tsl/display/SharpenNode.js'
import {fsr1} from 'three/addons/tsl/display/FSR1Node.js'
import {bloom} from 'three/addons/tsl/display/BloomNode.js'
import {gaussianBlur} from 'three/addons/tsl/display/GaussianBlurNode.js'
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js'
import {Scenery,prepareMaps} from './scenery'
import {Atlas,clamp} from './map'
import {daylight} from './daylight'
import {clouds} from './clouds'
import {breeze,sunDirection,sunlight,grassSamples} from './grove'
import {prepareSky} from './lighting'

export class View{
 scene=new T.Scene()
 camera=new T.PerspectiveCamera(60,1,.12,14000)
 renderer:T.WebGPURenderer
 sun=new T.DirectionalLight(0xffeed3,2.1)
 private beams=[-1,1].map(()=>new T.SpotLight(0xfff3db,0,82,.34,.83,1.38))
 private beamTarget=new T.Vector3()
 ambient=new T.HemisphereLight(0xe4f1ff,0xbaae96,1.1)
 land!:Scenery
 sky!:T.DataTexture
 private precipitation=uniform(new T.Vector3())
 private rainOffset=uniform(new T.Vector3())
 private rainTime=uniform(0)
 private rain=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicNodeMaterial({transparent:true,depthWrite:false,fog:false}))
 private spray=new T.InstancedMesh(new T.SphereGeometry(1,5,3),
  new T.MeshLambertMaterial({color:0xc9e9ee,transparent:true,opacity:.76,depthWrite:false}),228)
 private droplet=new T.Object3D()
 private slow=0
 private pressured=false
 private relief=0
 wet=0
 puddles=0
 flash=0
 private lastWeather=0
 condition='Clear'
 private haze=uniform(new T.Color(0x819caa))
 private density=uniform(.00019)
 private warm=new T.Color(0xffb36d)
 private clear=new T.Color(0xfff2d9)
 private overcast=new T.Color(0x99aebe)
 private skylight=new T.Color(0xd7e8ff)
 private constrained=matchMedia('(pointer:coarse)').matches||((navigator as Navigator&{deviceMemory?:number}).deviceMemory??8)<=4||navigator.hardwareConcurrency<=4
 mode=new URLSearchParams(location.search).get('fps')==='120'?'120 Hz':localStorage.getItem('graphics')||'Auto'
 scale=1
 low=this.mode==='Fast'||this.mode==='Eco'||this.mode==='Auto'&&this.constrained
 private clouds=clouds(this.low)
 private fsr?:ReturnType<typeof fsr1>
 private glow?:ReturnType<typeof bloom>|ReturnType<typeof gaussianBlur>
 private highlights?:ReturnType<typeof rtt>
 private shutter=uniform(0)
 cinematic=localStorage.getItem('cinematic')!=='off'
 motion=localStorage.getItem('motion')!=='off'&&!matchMedia('(prefers-reduced-motion: reduce)').matches
 pipeline?:T.RenderPipeline
 scenePass?:ReturnType<typeof pass>
 temporal?:ReturnType<typeof taau>
 smooth=0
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
  m.colorNode=vec3(.56,.71,.8).mul(this.precipitation.z)
  this.rain.frustumCulled=this.spray.frustumCulled=false
  this.rain.layers.set(1)
  this.spray.visible=false
  this.scene.add(this.spray)
  this.scene.add(this.sun,this.sun.target,this.ambient,this.rain)
  for(const beam of this.beams)this.scene.add(beam,beam.target)
 }
 async loadWorld(atlas:Atlas){
  await this.renderer.init()
  await prepareMaps(this.renderer,this.low)
  this.land=new Scenery(this.scene,atlas)
  this.land.setupLayers(this.camera)
  return this.land
 }
 async prepareDrive(actors:T.Object3D[],vehicles:T.Group[]){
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
  const hdr=await new HDRLoader().loadAsync('/sky.hdr')
  prepareSky(hdr,this.low)
  this.sky=hdr;hdr.mapping=T.EquirectangularReflectionMapping
  this.scene.environment=hdr;this.scene.background=new T.Color(0x182636)
  this.scene.environmentIntensity=.81
  r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=1
  const s=this.sun;s.castShadow=true;s.shadow.autoUpdate=false
  const resolution=matchMedia("(pointer:coarse)").matches?1024:2048
  s.shadow.mapSize.set(resolution,resolution);s.shadow.normalBias=.016;s.shadow.bias=-.00008;s.shadow.radius=1.35
  Object.assign(s.shadow.camera,{left:-45,right:45,bottom:-45,top:45,near:1,far:200})
  s.shadow.camera.updateProjectionMatrix()
  r.shadowMap.type=T.PCFShadowMap
  // Aerial perspective. Peak contrast survives even in heavy rain.
  const distance=positionWorld.sub(cameraPosition).length()
  const valley=smoothstep(-250,600,cameraPosition.y.sub(positionWorld.y))
  const depth=distance.mul(this.density).mul(mix(.64,1.25,valley))
  const factor=depth.div(depth.add(1)).mul(.87)
  this.scene.fogNode=fog(this.haze,factor)
  this.scene.add(this.clouds.mesh)
  this.quality(this.mode==='Eco'?'Fast':this.mode)
  addEventListener('resize',()=>this.resize())
 }
 resize(){
  const r=this.renderer
  this.camera.aspect=innerWidth/innerHeight
  this.camera.updateProjectionMatrix()
  const budget=this.low?720000:this.mode==='Auto'||this.mode==='120 Hz'?1920*1080:3686400
  const px=Math.min(devicePixelRatio,Math.sqrt(budget/(innerWidth*innerHeight)))
  r.setPixelRatio(px*(this.pipeline?1:this.scale))
  r.setSize(innerWidth,innerHeight,false)
  this.scenePass?.setResolutionScale(this.scale)
 }
 quality(value:string){
  this.slow=this.smooth=0
  this.pressured=false;this.relief=0
  this.mode=value;localStorage.setItem('graphics',value)
  const low=value==='Fast'||value==='Auto'&&this.constrained
  if(low!==this.low){
   const mesh=this.clouds.mesh
   this.scene.remove(mesh)
   mesh.geometry.dispose();mesh.material.dispose();mesh.dispose()
   this.clouds=clouds(low)
   this.scene.add(this.clouds.mesh)
  }
  this.low=low
  this.renderer.shadowMap.enabled=!low
  this.sun.castShadow=!low
  this.pipeline?.dispose();this.scenePass?.dispose();this.temporal?.dispose();this.fsr?.dispose();this.glow?.dispose()
  this.highlights?.dispose()
  this.highlights=undefined;this.glow=undefined
  this.pipeline=undefined;this.scenePass=undefined;this.temporal=undefined;this.fsr=undefined
  this.scale=low?.9:value==='120 Hz'||value==='Auto'?.84:value==='FSR 1'||value==='Temporal'?.8:1
  if(!low)this.upscale()
  this.resize()
 }
 private upscale(){
  const p=this.scenePass=pass(this.scene,this.camera)
  const pipe=this.pipeline=new T.RenderPipeline(this.renderer)
  if(this.mode==='120 Hz'||this.mode==='Auto'){
   // Fold reconstruction into the existing HDR output and tone-map pass.
   // Limit local contrast enhancement at silhouettes and bright highlights.
   p.options.samples=0
   const image=p.getTextureNode('output'),pixel=vec2(1).div(vec2(textureSize(image)))
   const dx=vec2(pixel.x,0),dy=vec2(0,pixel.y)
   const center=image.sample(uv()).rgb
   const left=image.sample(uv().sub(dx)).rgb,right=image.sample(uv().add(dx)).rgb
   const top=image.sample(uv().sub(dy)).rgb,bottom=image.sample(uv().add(dy)).rgb
   const lo=left.min(right).min(top).min(bottom).min(center)
   const hi=left.max(right).max(top).max(bottom).max(center)
   const mean=left.add(right).add(top).add(bottom).mul(.25)
   const gain=vec3(.74).div(hi.sub(lo).mul(2).add(1))
   const sharp=center.add(center.sub(mean).mul(gain)).max(lo.mul(.93)).min(hi.mul(1.07))
   // A diagonal edge crosses both sample pairs. Reuse the five taps for
   // smoothing those edges while keeping thin road markings sharp.
   const gradient=left.sub(right).abs().min(top.sub(bottom).abs())
   const edge=smoothstep(.032,.21,gradient.dot(vec3(.21,.72,.07)))
   pipe.outputNode=vec4(mix(sharp,mean,edge.mul(.16)),1)
  }else if(this.mode==='Temporal'){
   p.options.samples=0;p.setMRT(mrt({output,velocity}))
   const node=taau(p.getTextureNode('output'),p.getTextureNode('depth'),p.getTextureNode('velocity'),this.camera)
   this.temporal=node
   pipe.outputNode=sharpen(node.getTextureNode(),.55)
  }else if(this.mode==='FSR 1'){
   p.options.samples=4
   this.fsr=fsr1(p.getTextureNode(),.42,true)
   pipe.outputNode=this.fsr
  }else{
   p.options.samples=4
   pipe.outputNode=p.getTextureNode('output')
  }
  const image=p.getTextureNode('output')
  let color=(pipe.outputNode as T.Node<'vec4'>).rgb
  if(this.motion){
   // Keep road centre, foreground car, stationary frames and HUD sharp.
   // Sample the raw scene instead of repeating reconstruction per tap.
   const radial=uv().sub(.5)
   const weight=smoothstep(.23,.49,radial.x.abs()).mul(this.shutter)
   const delta=radial.mul(weight).mul(.008)
   const streak=image.sample(uv().sub(delta)).rgb.add(image.sample(uv().add(delta)).rgb).mul(.5)
   color=mix(color,streak,weight.mul(.38))
  }
  if(this.cinematic){
   const light=color.dot(vec3(.2126,.7152,.0722))
   const grade=mix(vec3(.97,.995,1.047),vec3(1.046,1.014,.977),smoothstep(.04,.72,light))
   color=color.mul(grade)
   if(this.mode==='120 Hz'||this.mode==='Auto'){
    // Bright pass plus two separable passes instead of five blur levels
    // and a composite. Threshold in linear HDR before the final grade.
    const rgb=image.rgb
    const mask=smoothstep(1.16,1.61,rgb.dot(vec3(.2126,.7152,.0722)))
    this.highlights=rtt(vec4(rgb.mul(mask),1),null,null,{resolutionScale:.15,depthBuffer:false})
    this.glow=gaussianBlur(this.highlights,1,2)
    color=color.add(this.glow.rgb.mul(.45))
   }else{
    const glow=this.glow=bloom(image,.19,.27,1.16)
    glow.smoothWidth.value=.45
    glow.setResolutionScale(.24)
    color=color.add(glow.rgb)
   }
  }
  pipe.outputNode=vec4(color,1)
 }
 measure(fps:number){
  const high=this.mode==='120 Hz'
  if(!high&&this.mode!=='Auto'&&this.mode!=='Fast')return
  // Avoid toggling quality every time a heavy reflection pass runs.
  if(fps<(high?95:54)){this.pressured=true;this.relief=0}
  else if(this.pressured){
   this.relief=fps>=(high?118:59)?this.relief+1:0
   if(this.relief>=6)this.pressured=false
  }
  // Wait for sustained pressure. Don't reinterpret a map visit or a shader
  // compile as a reason to blur every subsequent frame.
  this.slow=fps<(this.low?48:high?110:57)?this.slow+1:0
  this.smooth=fps>=(this.low?59:high?119:89)?this.smooth+1:0
  // Only drop below 70% on a constrained GPU missing the 30 FPS floor.
  const floor=high?.72:this.low&&fps<30?.6:.7
  if(this.slow>=(fps<43?1:2)&&this.scale>floor){
   this.scale=Math.max(floor,this.scale-(fps<43?.14:.07))
  }else if(this.smooth>=8&&this.scale<1){
   this.scale=Math.min(1,this.scale+.04)
  }else return
  this.smooth=this.slow=0
  // The output canvas keeps its size. Resetting the WebGL drawing buffer
  // on a scale change can stall the next frame and clear both buffers.
  if(this.scenePass)this.scenePass.setResolutionScale(this.scale)
  else this.resize()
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
  this.rainOffset.value.set((position.x+this.land.origin.x)%46,position.y%17,(position.z+this.land.origin.z)%46)
  this.rain.geometry.setDrawRange(0,Math.floor((this.low?2800:5400)*rain)*2)
  this.rain.position.copy(position)
  this.precipitation.value.set(1.85, .12+.12*rain, .18+.82*light+this.flash*1.7)
 }
 private sunAxis=new T.Vector3()
 private sideAxis=new T.Vector3()
 private upAxis=new T.Vector3()
 private lightAnchor=new T.Vector3()
 private lastShadow=-1
 private shadowCenter=new T.Vector3(Infinity,0,0)
 private forward=new T.Vector3()
 draw(pos:T.Vector3,time:number,x:number,z:number,vehicle?:T.Group,speed=0){
  this.shutter.value=clamp((speed-15)/32,0,1)
  // Shared clock and moving fronts keep adjacent districts in phase.
  const seconds=Date.now()/1000
  const front=Math.sin(seconds/77+x/40000)+.58*Math.cos(seconds/51+z/36000)
  const rain=clamp((front-.64)*1.55,0,1)
  const sky=daylight(seconds),sun=sky.warm
  const lights=Math.max(sky.night,Math.min(1,rain*1.12))
  const clouds=this.clouds
  clouds.wet.value=rain
  clouds.sun.value.copy(sky.sun).normalize();clouds.moon.value.copy(sky.moon).normalize()
  clouds.lightLevel.value=sky.light*(1-rain*.54)
  clouds.rotation.value=sky.progress*2*Math.PI;clouds.warm.value=sky.warm*(1-rain)
  clouds.phase.value=sky.phase
  const mist=clamp((pos.y-380)/1100,0,1)*clamp(.5+.48*Math.cos(seconds/111+z/65000),0,1)
  this.wet=clamp((front-.41)*1.32,0,1)
  const elapsed=this.lastWeather?clamp(seconds-this.lastWeather,0,1):4
  this.lastWeather=seconds
  this.puddles+=(rain-this.puddles)*(1-Math.exp(-elapsed/(rain>this.puddles?6:52)))
  const strike=seconds%19.73
  this.flash=rain>.68?Math.max(0,1-strike*6, .61-Math.abs(strike-.27)*9):0
  this.condition=rain>.68?'Thunderstorm':rain>.15?'Monsoon rain':mist>.65?'Mountain mist':sky.night>.77?'Night':sun>.54?'Golden hour':'Partly cloudy'
  this.density.value=.000235+.00124*rain*rain+.00039*mist
  this.haze.value.set(0x8da9b9).lerp(this.warm,sun*.34).lerp(this.overcast,rain*.43)
  this.haze.value.multiplyScalar((.067+.933*sky.light)*(1-.53*rain)+this.flash)
  clouds.flash.value=this.flash
  this.scene.environmentIntensity=(.09+.43*sky.light)*(1-.43*rain)+this.flash*2.1
  const moonlit=sky.sun.y<-.09
  this.sun.color.copy(this.clear).lerp(this.warm,.13+sun*.79).lerp(this.overcast,rain)
  if(moonlit)this.sun.color.set(0x96c5ff)
  this.sun.intensity=(moonlit?.49*sky.moonlight:2.9*sky.light*clamp(sky.sun.y*4.5,0,1))*(1-.94*rain)+this.flash*5
  sunDirection.value.copy(clouds.sun.value)
  sunlight.value=moonlit?0:this.sun.intensity*.24
  this.ambient.intensity=.17+sky.light*(.91+rain*.48)+this.flash*2.1
  this.ambient.groundColor.set(0x645d58).lerp(this.overcast,sky.light*.26)
  this.ambient.color.set(0x99baff).lerp(this.skylight,sky.light)
  this.renderer.toneMappingExposure=1.16-.23*sky.light+.08*rain
  const adaptive=this.mode==='120 Hz'||this.mode==='Auto'
  this.land.weather(pos,x,z,this.wet,this.puddles,!this.low&&(adaptive||this.scale>.85),lights,rain,this.camera.getWorldDirection(this.forward))
  this.land.cullPlants(this.camera,x,z,time,adaptive&&this.flash<.01,this.pressured)
  const dim=lights<.02?0:lights
  for(let i=0;i<this.beams.length;i++){
   const lamp=this.beams[i],side=i*2-1
   if(!vehicle){lamp.intensity=0;continue}
   lamp.intensity=dim*182
   const length=vehicle.userData.nose??2.1
   lamp.position.set(side*.66,.77,-length).applyQuaternion(vehicle.quaternion).add(vehicle.position)
   this.beamTarget.set(side*2.28,-.54,-32).applyQuaternion(vehicle.quaternion).add(vehicle.position)
   lamp.target.position.copy(this.beamTarget)
  }
  const origin=this.land.origin
  breeze.value.set(time*1.84,.25+.13*Math.sin(seconds*.42)+rain*.85,(origin.x*.117+origin.z*.078)%(Math.PI*200))
  this.clouds.mesh.position.copy(this.camera.position)
  this.clouds.cover.value=.501-rain*.26
  this.clouds.drift.value.set((seconds*.0005)%5,(seconds*.000155)%5)
  this.rainfall(rain,time,sky.light)
  // Align to the shadow camera's axes, independently of the floating origin.
  const grid=90/this.sun.shadow.mapSize.x
  const source=moonlit?sky.moon:sky.sun
  const light=this.sunAxis.set(source.x,Math.max(.17,source.y),source.z).normalize().multiplyScalar(86)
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
  const interval=adaptive?this.pressured?1/18:1/26:1/60
  if(time-this.lastShadow>=interval||pos.distanceToSquared(this.shadowCenter)>(adaptive?2.25:.64)){
   this.sun.shadow.needsUpdate=true
   this.lastShadow=time;this.shadowCenter.copy(pos)
  }
  if(this.pipeline)this.pipeline.render()
  else this.renderer.render(this.scene,this.camera)
 }
}
