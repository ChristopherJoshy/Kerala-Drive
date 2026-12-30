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
 a.box('rubber',0x171b27,[0,0,-.012],[.334,.179,.043],.024)
 a.mount(group,false)

 const face=new T.MeshStandardMaterial({
  color:0x171e2b,roughness:.56,roughnessMap:finishes.glass.roughnessMap,
  emissive:0xffffff,emissiveIntensity:.59
 })
 const dial=new T.Mesh(plane,face)
 dial.position.z=.014
 group.add(dial)
 const canvas=typeof document==='undefined'?undefined:document.createElement('canvas')
 if(canvas){canvas.width=384;canvas.height=202}
 const ctx=canvas?.getContext('2d')
 const map=canvas&&new T.CanvasTexture(canvas)
 if(map){
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=4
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
 return {group,needle,face,ctx,map,max,digital,shown:-1}
}

function display(gauge:ReturnType<typeof cluster>,kmh:number){
 const speed=Math.max(0,Math.min(999,Math.round(kmh)))
 gauge.needle.rotation.z=angle*(1-2*Math.min(kmh/gauge.max,1))
 if(gauge.shown===speed)return
 gauge.group.userData.speed=speed
 gauge.shown=speed
 const {ctx,map,max,digital}=gauge
 if(!ctx||!map)return
 ctx.fillStyle='#111b2c';ctx.fillRect(0,0,384,202)
 ctx.fillStyle='#182e44';ctx.fillRect(0,170,384,32)
 ctx.fillStyle='#425c77';ctx.fillRect(0,171,384,2)
 ctx.textAlign='center';ctx.textBaseline='middle'
 if(!digital){
  const x=136,y=112
  for(let i=0;i<=24;i++){
   const t=-angle+2*angle*i/24,from=i%4===0?80:85,to=91
   const s=Math.sin(t),c=Math.cos(t)
   ctx.strokeStyle=i>20?'#f69c67':'#cedae2';ctx.lineWidth=i%4===0?3:1.4
   ctx.beginPath();ctx.moveTo(x+s*from,y-c*from);ctx.lineTo(x+s*to,y-c*to);ctx.stroke()
   if(i%4===0){
    ctx.font='bold 15px monospace';ctx.fillStyle='#ace0ea'
    ctx.fillText(String(Math.round(max*i/24)),x+s*67,y-c*67)
   }
  }
 }
 ctx.font=digital?'bold 108px monospace':'bold 61px monospace'
 ctx.fillStyle='#ddfbff';ctx.fillText(String(speed),digital?191:292,digital?81:103)
 ctx.font='bold 16px monospace';ctx.fillStyle='#92cbd8'
 ctx.fillText('KM/H',digital?191:292,digital?143:147)
 ctx.font='bold 15px monospace';ctx.fillStyle='#83b4ca';ctx.fillText(digital?'EV DRIVE':'SPEED',192,188)
 map.needsUpdate=true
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
