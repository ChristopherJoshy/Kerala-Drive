import * as T from 'three/webgpu'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {person} from './people'
import {finishes as surfaces} from './materials'

const stickers=new Map<string,T.MeshStandardMaterial>()
const panel=new T.PlaneGeometry(1,1)
function lettering(text:string,bg:string,fg:string,width:number,height:number){
 const key=bg+text
 if(!stickers.has(key)){
  const canvas=document.createElement('canvas')
  canvas.width=512;canvas.height=96
  const ctx=canvas.getContext('2d')!
  ctx.fillStyle=bg;ctx.fillRect(0,0,512,96)
  ctx.font='800 62px Manrope,"Noto Sans Malayalam"';ctx.textAlign='center'
  ctx.fillStyle=fg;ctx.fillText(text,256,70,494)
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4
  stickers.set(key,new T.MeshStandardMaterial({map,roughness:.48,roughnessMap:surfaces.paint.roughnessMap,
   emissiveMap:map,emissive:0xffffff,emissiveIntensity:bg==='#141718'?.84:.085}))
 }
 const mesh=new T.Mesh(panel,stickers.get(key))
 mesh.scale.set(width,height,1)
 return mesh
}
export function livery(vehicle:T.Group,publicBus:boolean,destination:string){
 destination=vehicle.userData.destination=Array.from(destination).slice(0,30).join('')
 const lod=vehicle.children.find(c=>c instanceof T.LOD)
 const interior=lod instanceof T.LOD?lod.levels[0].object:vehicle
 // Keep passengers on the near level, sharing the same compact seated
 // geometry. Seat spacing leaves an aisle and a clear space by both doors.
 const seed=destination.length+(publicBus?37:23)
 const seats=new Map<T.BufferGeometry,T.InstancedMesh>()
 for(let row=0;row<10;row++)for(const side of [-1,1]){
  const n=seed+row*37+side*17
  if(n%5===0||side<0&&(row===0||row===5))continue
  const rider=person(true,n%4,true)
  let rowGroup=seats.get(rider.geometry)
  if(!rowGroup){
   rowGroup=new T.InstancedMesh(rider.geometry,rider.material,10)
   rowGroup.count=0;rowGroup.receiveShadow=true;rowGroup.name='passengers'
   seats.set(rider.geometry,rowGroup);interior.add(rowGroup)
  }
  rider.position.set(side*.93,1.04+.052*Math.sin(n),-3.93+row*.94)
  rider.rotation.y=.24*Math.sin(n*.69)
  rider.updateMatrix()
  rowGroup.setMatrixAt(rowGroup.count++,rider.matrix)
 }
 const paint=publicBus?0xb51b1c:0x087894
 const trim=publicBus?0xffdf96:0xe6ecf2
 vehicle.traverse(c=>{
  if(c instanceof T.Mesh&&['paint','band'].includes(c.material.name)){
   const original=c.material
   const key=original.uuid+String(paint)
   let mat=finishes.get(key)
   if(!mat){
    mat=original.clone() as T.MeshStandardMaterial
    mat.color.set(mat.name==='paint'?paint:trim)
    finishes.set(key,mat)
   }
   c.material=mat
  }
 })
 const name=publicBus?'KSRTC  •  FAST PASSENGER':'PRIVATE  •  LIMITED STOP'
 const board=lettering(destination||name,'#141718','#ffe399',2.24,.34)
 board.rotation.y=Math.PI;board.position.set(0,2.59,-6.108)
 const plate=lettering(publicBus?'K S R T C':'LIMITED STOP','#ffd776','#412515',1.16,.21)
 plate.rotation.y=Math.PI;plate.position.set(0,.65,-6.122)
 vehicle.add(board,plate)
 for(const side of [-1,1]){
  const text=lettering(name,publicBus?'#a51419':'#006786','#fff4d8',4.5,.35)
  text.rotation.y=side*Math.PI/2;text.position.set(side*1.372,1.02,.46)
  vehicle.add(text)
 }
}
const finishes=new Map<string,T.MeshStandardMaterial>()

// Metre-scale black-and-yellow three-wheeler. Batch the metalwork, tyres,
// seats and canopy by vertex colour for a single opaque draw.
export function autoRickshaw(){
 const root=new T.Group(),parts:T.BufferGeometry[]=[]
 const black=0x161a1d,gold=0xffb807,rubber=0x101112,silver=0xbbbdbe
 function add(g:T.BufferGeometry,x:number,y:number,z:number,color:number){
  g.translate(x,y,z)
  if(g.index)g=g.toNonIndexed()
  const c=new T.Color(color),colors=[]
  for(let i=0;i<g.attributes.position.count;i++)colors.push(c.r,c.g,c.b)
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  parts.push(g)
 }
 function box(w:number,h:number,l:number,x:number,y:number,z:number,c:number,r=.04){
  add(new RoundedBoxGeometry(w,h,l,2,r),x,y,z,c)
 }
 box(1.31,.24,2.17,0,.41,.1,black)
 box(1.33,.82,.47,0,.87,1.025,black,.11)
 box(1.31,.65,.43,0,.9,-.794,gold,.14)
 box(1.42,.25,2.42,0,1.78,.08,black,.11)
 box(1.34,.77,.075,0,1.42,1.215,black)
 box(1.25,.25,.09,0,1.44,1.26,0x23383f)
 box(1.2,.16,.5,0,.62,.63,0x4f3628)
 for(const sign of [-1,1]){
  for(const z of [-.96,-.11,.94])box(.057,1.1,.057,.623*sign,1.2,z,black)
  box(.13,.28,.59,.557*sign,.69,.12,gold)
  box(.14,.19,.062,.49*sign,.76,1.27,0xc32712)
  box(.15,.2,.05,.735*sign,1.35,-.9,black)
  box(.09,.07,2.15,.62*sign,.39,.13,silver)
  box(.24,.13,.13,.39*sign,.79,-1.014,0xffedcb)
 }
 box(.36,.31,.57,0,.525,-1.084,gold,.1)
 for(const [x,z] of [[0,-1.06],[-.58,.86],[.58,.86]]){
  add(new T.CylinderGeometry(.277,.277,.172,20).rotateZ(Math.PI/2),x,.277,z,rubber)
  add(new T.CylinderGeometry(.142,.142,.181,16).rotateZ(Math.PI/2),x,.277,z,silver)
 }
 const metal=new T.Mesh(mergeGeometries(parts)!,new T.MeshStandardMaterial({vertexColors:true,metalness:.28,roughness:.38,...surfaces.paint,normalScale:new T.Vector2(.042,.042)}))
 metal.receiveShadow=true;metal.castShadow=true
 const glass=new T.Mesh(new T.BoxGeometry(1.18,.47,.028),new T.MeshStandardMaterial({color:0x547785,transparent:true,opacity:.4,depthWrite:false,roughness:.08,roughnessMap:surfaces.glass.roughnessMap}))
 glass.position.set(0,1.435,-.979)
 const driver=person(true,2)
 driver.position.set(0,.365,-.193)
 const sign=lettering('AUTO','#ffcd21','#111',.46,.16)
 sign.rotation.y=Math.PI;sign.position.set(0,1.76,-1.14)
 root.add(metal,glass,driver,sign)
 return root
}
