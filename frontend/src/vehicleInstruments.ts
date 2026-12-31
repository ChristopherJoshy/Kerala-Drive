import * as T from 'three/webgpu'
import {Assembly,type Vec} from './vehicleSurfaces.ts'
import {finishes} from './materials.ts'
import {electricBody} from './vehicleCoachwork.ts'

const clusters=new WeakMap<T.Group,ReturnType<typeof cluster>>()
const angle=2.25
const plane=new T.PlaneGeometry(.31,.163)

function cluster(position:Vec,max:number,digital:boolean){
 const group=new T.Group(),a=new Assembly()
 group.name='instrument_cluster'
 group.position.set(...position)
 group.rotation.x=-.13
 a.box('rubber',0x151923,[0,0,-.019],[.354,.19,.051],.025)
 a.box('trim',digital?0x69888e:0x707784,[0,0,.002],[.325,.174,.018],.009)
 a.box('rubber',0x0c121c,[0,0,.008],[.316,.168,.011],.005)
 a.mount(group,false)

 const face=new T.MeshStandardMaterial({
  color:0x171e2b,roughness:.56,roughnessMap:finishes.glass.roughnessMap,
  emissive:0xffffff,emissiveIntensity:.59
 })
 const dial=new T.Mesh(plane,face)
 dial.position.z=.014
 group.add(dial)
 const canvas=typeof document==='undefined'?undefined:document.createElement('canvas')
 if(canvas){canvas.width=768;canvas.height=404}
 const ctx=canvas?.getContext('2d')
 const map=canvas&&new T.CanvasTexture(canvas)
 if(map){
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=8
  map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;map.generateMipmaps=true
  ctx?.setTransform(2,0,0,2,0,0)
  face.map=face.emissiveMap=map;face.color.set(0xe6edf4)
 }
 const needle=new T.Group()
 const hands=new Assembly()
 const arm=new T.Mesh(new T.BoxGeometry(.0037,.058,.003),new T.MeshStandardMaterial({
  color:0xff6b43,roughness:.23,roughnessMap:finishes.paint.roughnessMap,emissive:0xff351b,emissiveIntensity:1.55
 }))
 arm.position.y=.028
 needle.add(arm)
 hands.rod('trim',0x919fae,[0,0,0],[0,0,.003],.005,10)
 hands.mount(needle,false)
 needle.position.set(-.046,-.009,.019)
 needle.visible=!digital
 group.add(needle)
 const plate=canvas?.cloneNode() as HTMLCanvasElement|undefined
 const paint=plate?.getContext('2d')
 if(paint){paint.setTransform(2,0,0,2,0,0);drawPlate(paint,max,digital)}
 return {group,needle,face,ctx,map,plate,max,digital,shown:-1}
}

function display(gauge:ReturnType<typeof cluster>,kmh:number){
 const speed=Math.max(0,Math.min(999,Math.round(kmh)))
 gauge.needle.rotation.z=angle*(1-2*Math.min(kmh/gauge.max,1))
 if(gauge.shown===speed)return
 gauge.group.userData.speed=speed
 gauge.shown=speed
 const {ctx,map,plate,digital}=gauge
 if(!ctx||!map||!plate)return
 // Restore the static artwork without laying out the dial on every tick.
 ctx.drawImage(plate,0,0,384,202)
 ctx.textAlign='center';ctx.textBaseline='middle'
 ctx.font=digital?'bold 108px monospace':'bold 61px monospace'
 ctx.fillStyle='#ddfbff';ctx.fillText(String(speed),digital?191:292,digital?81:103)
 map.needsUpdate=true
}

function drawPlate(ctx:CanvasRenderingContext2D,max:number,digital:boolean){
 const glass=ctx.createLinearGradient(0,0,0,170)
 glass.addColorStop(0,'#14253a');glass.addColorStop(.54,'#0b1527');glass.addColorStop(1,'#101d31')
 ctx.fillStyle=glass;ctx.fillRect(0,0,384,202)
 ctx.fillStyle='#182e44';ctx.fillRect(0,170,384,32)
 ctx.fillStyle='#425c77';ctx.fillRect(0,170,384,2)
 ctx.textAlign='center';ctx.textBaseline='middle'
 if(!digital){
  const x=136,y=112
  ctx.beginPath();ctx.arc(x,y,95,-angle-Math.PI/2,angle-Math.PI/2)
  ctx.strokeStyle='#527087';ctx.lineWidth=2;ctx.stroke()
  for(let i=0;i<=48;i++){
   const major=i%8===0,mid=i%4===0,t=-angle+2*angle*i/48,from=major?79:mid?84:87,to=92
   const s=Math.sin(t),c=Math.cos(t)
   ctx.strokeStyle=i>40?'#ff9a6b':'#d8e8ef';ctx.lineWidth=major?3:mid?1.8:1.1
   ctx.beginPath();ctx.moveTo(x+s*from,y-c*from);ctx.lineTo(x+s*to,y-c*to);ctx.stroke()
   if(major){
    ctx.font='bold 15px monospace';ctx.fillStyle='#d5eef5'
    ctx.fillText(String(Math.round(max*i/48)),x+s*66,y-c*66)
   }
  }
  ctx.beginPath();ctx.arc(x,y,24,0,Math.PI*2)
  const hub=ctx.createRadialGradient(x-5,y-6,1,x,y,24)
  hub.addColorStop(0,'#38536a');hub.addColorStop(1,'#101c2d')
  ctx.fillStyle=hub;ctx.fill();ctx.strokeStyle='#7c9aaa';ctx.lineWidth=1.5;ctx.stroke()
 }
 ctx.font='bold 16px monospace';ctx.fillStyle='#92cbd8'
 ctx.fillText('KM/H',digital?191:292,digital?143:147)
 ctx.font='bold 15px monospace';ctx.fillStyle='#83b4ca';ctx.fillText(digital?'EV DRIVE':'SPEED',192,188)
}

export function addInstruments(car:T.Group){
 if(clusters.has(car)||!car.userData.gauge)return
 const position=car.userData.gauge.map((n:number)=>n/car.scale.x) as Vec
 const gauge=cluster(position,car.userData.topSpeed,electricBody(car.userData.style))
 gauge.group.scale.setScalar(car.userData.modelScale/car.scale.x)
 clusters.set(car,gauge)
 car.add(gauge.group)
 display(gauge,0)
}

export function vehicleSpeed(car:T.Group,mps:number){
 const gauge=clusters.get(car)
 if(gauge?.group.visible&&Number.isFinite(mps))display(gauge,Math.abs(mps)*3.6)
}

export function disposeInstruments(car:T.Group){
 const gauge=clusters.get(car)
 if(!gauge)return
 gauge.face.dispose();gauge.map?.dispose()
 gauge.group.traverse(object=>{
  if(object instanceof T.Mesh&&object.geometry!==plane)object.geometry.dispose()
 })
 clusters.delete(car)
}
