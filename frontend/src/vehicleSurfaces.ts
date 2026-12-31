import * as T from 'three/webgpu'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {finishes} from './materials.ts'

export type Vec=[number,number,number]
const up=new T.Vector3(0,1,0)
const axis=new T.Vector3()
const corner=new T.Vector3()
const cross=new T.Vector3()
const paint=new T.MeshPhysicalMaterial({
 vertexColors:true,roughness:.28,metalness:.29,...finishes.paint,normalScale:new T.Vector2(.032,.032),
 clearcoat:.88,clearcoatRoughness:.126,envMapIntensity:1.36
})
const rubber=new T.MeshStandardMaterial({vertexColors:true,roughness:.89,...finishes.rubber,normalScale:new T.Vector2(.16,.16)})
const trim=new T.MeshStandardMaterial({vertexColors:true,roughness:.31,metalness:.77,...finishes.metal,normalScale:new T.Vector2(.075,.075)})
const textile=new T.MeshStandardMaterial({vertexColors:true,roughness:.8,...finishes.fabric,normalScale:new T.Vector2(.15,.15)})
const skin=new T.MeshStandardMaterial({vertexColors:true,roughness:.71,roughnessMap:finishes.paint.roughnessMap})
const glass=new T.MeshStandardMaterial({
 vertexColors:true,roughness:.16,roughnessMap:finishes.glass.roughnessMap,metalness:.075,envMapIntensity:1.09,
 transparent:true,opacity:.44,depthWrite:false,side:T.DoubleSide
})
const farGlass=new T.MeshStandardMaterial({vertexColors:true,roughness:.26,roughnessMap:finishes.glass.roughnessMap,metalness:.16})
const white=new T.MeshStandardMaterial({
 vertexColors:true,roughness:.18,roughnessMap:finishes.glass.roughnessMap,emissive:0xffeac1,emissiveIntensity:.24
})
const red=new T.MeshStandardMaterial({
 vertexColors:true,roughness:.19,roughnessMap:finishes.glass.roughnessMap,emissive:0xff0722,emissiveIntensity:.49
})
const sirenRed=new T.MeshStandardMaterial({color:0xbf2656,roughness:.14,roughnessMap:finishes.glass.roughnessMap,emissive:0xff193e})
const sirenBlue=new T.MeshStandardMaterial({color:0x3d78e1,roughness:.14,roughnessMap:finishes.glass.roughnessMap,emissive:0x225dff})
const materials={paint,rubber,trim,textile,skin,glass,farGlass,white,red,sirenRed,sirenBlue}
export type Finish=keyof typeof materials

export function fleetLights(night:number){
 white.emissiveIntensity=.24+night*2.9
 red.emissiveIntensity=.49+night*1.75
}

export function flashPolice(milliseconds:number){
 const pulse=(milliseconds%1000)/1000
 sirenRed.emissiveIntensity=pulse<.38&&pulse%.19<.095?9:.06
 sirenBlue.emissiveIntensity=pulse>.50&&pulse<.88&&(pulse-.50)%.19<.095?10:.06
}

// Three expands the box grid into independent corners while rounding it.
// For a one-segment bevel the 3x3 face topology stays the same at every
// size. Restore its index without welding UV seams or rounding attributes.
const faceGrid=new T.BoxGeometry(1,1,1,3,3,3)
const cornerIndex=faceGrid.index!
const corners=new Uint16Array(faceGrid.attributes.position.count)
for(let i=0;i<cornerIndex.count;i++)corners[cornerIndex.getX(i)]=i
function roundedBox(size:Vec,r:number){
 const g=new RoundedBoxGeometry(...size,1,r)
 for(const name of ['position','normal','uv']){
  const from=g.getAttribute(name) as T.BufferAttribute,width=from.itemSize
  const to=new T.BufferAttribute(new Float32Array(corners.length*width),width)
  for(let i=0;i<corners.length;i++)to.copyAt(i,from,corners[i])
  g.setAttribute(name,to)
 }
 g.setIndex(cornerIndex)
 return g
}

export class Assembly{
 private bins=new Map<Finish,T.BufferGeometry[]>()
 add(material:Finish,color:T.ColorRepresentation,g:T.BufferGeometry){
  // The merger requires a consistent layout. Keep existing indices on
  // lofts, wheels and tubes. Only flat-shaded panels need a linear index.
  if(!g.index){
   const n=g.attributes.position.count
   const index=n>65535?new Uint32Array(n):new Uint16Array(n)
   for(let i=0;i<n;i++)index[i]=i
   g.setIndex(new T.BufferAttribute(index,1))
  }
  const tint=new T.Color(color),col=new Float32Array(g.attributes.position.count*3)
  for(let i=0;i<g.attributes.position.count;i++)tint.toArray(col,i*3)
  g.setAttribute('color',new T.BufferAttribute(col,3))
  const bin=this.bins.get(material)
  if(bin)bin.push(g)
  else this.bins.set(material,[g])
 }
 box(material:Finish,color:T.ColorRepresentation,p:Vec,size:Vec,r=0,tilt=0){
  const g=r?roundedBox(size,r):new T.BoxGeometry(...size)
  if(tilt)g.rotateX(tilt)
  this.add(material,color,g.translate(...p))
 }
 rod(material:Finish,color:T.ColorRepresentation,a:Vec,b:Vec,r:number,ends=8,tip=r){
  const length=axis.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]).length()
  const q=new T.Quaternion().setFromUnitVectors(up,axis.normalize())
  const g=new T.CylinderGeometry(tip,r,length,ends,1)
  this.add(material,color,g.applyQuaternion(q).translate((a[0]+b[0])*.5,(a[1]+b[1])*.5,(a[2]+b[2])*.5))
 }
 panel(material:Finish,color:T.ColorRepresentation,points:readonly Vec[],outward:Vec){
  const positions:number[]=[],coords:number[]=[]
  const a=points[0]
  const vertical=Math.abs(outward[1])>Math.max(Math.abs(outward[0]),Math.abs(outward[2]))
  const across=Math.abs(outward[0])>Math.abs(outward[2])
  for(let i=1;i<points.length-1;i++){
   const b=points[i],c=points[i+1]
   axis.set(b[0]-a[0],b[1]-a[1],b[2]-a[2])
   corner.set(c[0]-a[0],c[1]-a[1],c[2]-a[2])
   cross.crossVectors(axis,corner)
   const matching=cross.x*outward[0]+cross.y*outward[1]+cross.z*outward[2]>0
   for(const p of matching?[a,b,c]:[a,c,b]){
    positions.push(...p)
    coords.push(across&&!vertical?p[2]:p[0],vertical?p[2]:p[1])
   }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(coords,2))
  g.computeVertexNormals()
  this.add(material,color,g)
 }
 loft(material:Finish,color:T.ColorRepresentation,rows:readonly (readonly Vec[])[],outward:Vec){
  const width=rows[0].length,indices:number[]=[],positions:number[]=[],coords:number[]=[]
  const vertical=Math.abs(outward[1])>Math.max(Math.abs(outward[0]),Math.abs(outward[2]))
  const across=Math.abs(outward[0])>Math.abs(outward[2])
  for(const row of rows)for(const p of row){
   positions.push(...p)
   coords.push(across&&!vertical?p[2]:p[0],vertical?p[2]:p[1])
  }
  const u=rows[0][0],v=rows[0][1],w=rows[1][0]
  axis.set(v[0]-u[0],v[1]-u[1],v[2]-u[2]);corner.set(w[0]-u[0],w[1]-u[1],w[2]-u[2])
  cross.crossVectors(axis,corner)
  const reverse=cross.x*outward[0]+cross.y*outward[1]+cross.z*outward[2]<0
  for(let i=1;i<rows.length;i++)for(let j=1;j<width;j++){
   const a=(i-1)*width+j-1,b=a+1,c=a+width,d=c+1
   if(reverse)indices.push(a,c,b,b,c,d)
   else indices.push(a,b,c,b,d,c)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(coords,2))
  g.setIndex(indices);g.computeVertexNormals()
  this.add(material,color,g)
 }
 mount(where:T.Object3D,shadows=true){
  for(const [finish,parts] of this.bins){
   const geometry=mergeGeometries(parts)!
   for(const part of parts)part.dispose()
   const mesh=new T.Mesh(geometry,materials[finish])
   mesh.name=finish==='red'?'lights_red':finish
   mesh.castShadow=shadows&&(finish==='paint'||finish==='rubber')
   mesh.receiveShadow=true
   if(finish==='glass')mesh.renderOrder=2
   where.add(mesh)
  }
  this.bins.clear()
 }
}

const labels=new Map<string,T.MeshStandardMaterial>()
const panel=new T.PlaneGeometry(1,1)
export function vehicleLabel(text:string,background:string,ink:string,w:number,h:number,glow=false){
 const key=JSON.stringify([text,background,ink,glow])
 let material=labels.get(key)
 if(!material){
  material=new T.MeshStandardMaterial({color:background,roughness:.55,roughnessMap:finishes.paint.roughnessMap})
  if(typeof document!=='undefined'){
   const canvas=document.createElement('canvas')
   canvas.width=512;canvas.height=96
   const ctx=canvas.getContext('2d')!
   ctx.fillStyle=background;ctx.fillRect(0,0,512,96)
   ctx.font='800 55px "Noto Sans Malayalam",Arial';ctx.textAlign='center';ctx.textBaseline='middle'
   ctx.fillStyle=ink;ctx.fillText(text,256,51,494)
   const map=new T.CanvasTexture(canvas)
   map.colorSpace=T.SRGBColorSpace;map.anisotropy=4
   material.color.set(0xffffff)
   material.map=map
   if(glow){material.emissive.set(0xffffff);material.emissiveIntensity=.66;material.emissiveMap=map}
  }
  if(labels.size>=192){
   const oldest=labels.keys().next().value
   if(oldest)labels.delete(oldest)
  }
  labels.set(key,material)
 }
 const mesh=new T.Mesh(panel,material)
 mesh.scale.set(w,h,1)
 return mesh
}

let shadeMaterial:T.MeshBasicMaterial|undefined
export function contactShade(w:number,l:number){
 if(!shadeMaterial){
  const size=48,data=new Uint8Array(size*size*4)
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
   const X=Math.abs((x+.5)/size*2-1),Z=Math.abs((y+.5)/size*2-1)
   const falloff=Math.hypot(Math.max(0,X-.48)*2,Math.max(0,Z-.52)*2.1)
   const patch=Math.hypot((X-.63)*5,(Z-.49)*5)
   data[4*(y*size+x)+3]=Math.round(177*Math.max(0,1-falloff)**1.55+70*Math.max(0,1-patch))
  }
  const tex=new T.DataTexture(data,size,size)
  tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter;tex.generateMipmaps=true;tex.needsUpdate=true
  shadeMaterial=new T.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false})
 }
 const mesh=new T.Mesh(panel,shadeMaterial)
 mesh.name='contactShade';mesh.scale.set(w,l,1);mesh.rotation.x=-Math.PI/2;mesh.position.y=.017
 return mesh
}

// A chassis pitches under power and rolls in corners. Cancel that rotation
// in model space, leaving the contact patch aligned with the sampled deck.
const inverseBody=new T.Quaternion(),deck=new T.Euler(0,0,0,'YXZ')
const flat=new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),-Math.PI/2)
export function alignShade(shade:T.Object3D,car:T.Group,road?:{a:number,roadPitch:number,roadRoll:number,roadOffset:number}){
 if(!road){
  shade.visible=true
  shade.position.set(0,.017,0)
  shade.quaternion.copy(flat)
  return
 }
 shade.visible=Math.abs(road.roadOffset)<.32
 if(!shade.visible)return
 inverseBody.copy(car.quaternion).invert()
 deck.set(road.roadPitch,-road.a,road.roadRoll,'YXZ')
 shade.quaternion.setFromEuler(deck).premultiply(inverseBody).multiply(flat)
 shade.position.set(0,(road.roadOffset+.033)/car.userData.modelScale,0).applyQuaternion(inverseBody)
}
