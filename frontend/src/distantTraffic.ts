import * as T from 'three/webgpu'
import {attribute,texture,uniform,uv,vec2} from 'three/tsl'
import atlas from './trafficAtlas.json'
import type {NPC} from './vehicles'
import type {Scenery} from './scenery'

const rows=Object.keys(atlas.models).length
const lamps=uniform(0)
export function trafficLights(strength:number){lamps.value=strength}

// One reusable draw for vehicles that project to only a few dozen pixels.
// Collision, the driver, near meshes and the original physics stay intact.
export class DistantTraffic{
 private slot=new T.InstancedBufferAttribute(new Float32Array(16*2),2)
 private transform=new T.Object3D()
 private batch?:T.InstancedMesh
 async load(scene:T.Scene){
  const loader=new T.TextureLoader()
  const [color,finish]=await Promise.all(['/traffic.webp','/traffic-material.webp'].map(path=>loader.loadAsync(path)))
  color.colorSpace=T.SRGBColorSpace
  finish.colorSpace=T.NoColorSpace
  const g=new T.PlaneGeometry()
  g.setAttribute('slot',this.slot)
  const texcoord=uv().add(attribute('slot','vec2')).div(vec2(atlas.views,rows))
  const paint=texture(color,texcoord),data=texture(finish,texcoord)
  const material=new T.MeshStandardNodeMaterial()
  material.colorNode=paint.rgb
  material.maskNode=paint.a.greaterThan(.42)
  material.aoNode=data.r
  material.roughnessNode=data.g
  material.emissiveNode=paint.rgb.mul(data.b).mul(lamps).mul(3)
  const batch=this.batch=new T.InstancedMesh(g,material,this.slot.count)
  batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
  this.slot.setUsage(T.DynamicDrawUsage)
  batch.count=0;batch.visible=false
  scene.add(batch)
 }
 draw(cars:NPC[],camera:T.PerspectiveCamera,low:boolean,land:Scenery){
  const batch=this.batch
  const focal=innerHeight/(2*Math.tan(camera.fov*Math.PI/360))
  const transform=this.transform
  let count=0
  for(const car of cars){
   const obj=car.vehicle,p=obj.position
   if(!land.visible(p.x,p.y+1,p.z,car.id==='bus'?7:4)){obj.visible=false;continue}
   if(!batch){obj.visible=true;continue}
   const model=car.id==='bus'&&car.label==='Private bus'?'private':car.id
   const frame=atlas.models[model as keyof typeof atlas.models]
   if(!frame){obj.visible=true;continue}
   const x=camera.position.x-p.x,z=camera.position.z-p.z
   const distance=Math.hypot(x,z)
   const limit=Math.max(car.id==='bus'?140:95,frame.width*focal/(low?52:38))
   // Hysteresis prevents rapid toggling, including around long bends.
   const far=distance>limit*(obj.visible?1:.88)&&Math.abs(camera.position.y-p.y)<distance*.18
   obj.visible=!far||count>=this.slot.count
   if(obj.visible)continue
   const yaw=Math.atan2(x,z)
   const index=Math.round((yaw+car.a)*atlas.views/(Math.PI*2))
   this.slot.setXY(count,(index%atlas.views+atlas.views)%atlas.views,rows-1-frame.row)
   transform.position.set(p.x,p.y+frame.height/2.2,p.z)
   transform.rotation.y=yaw
   transform.scale.set(frame.width,frame.height,1)
   transform.updateMatrix()
   batch.setMatrixAt(count++,transform.matrix)
  }
  if(!batch)return
  batch.count=count;batch.visible=count>0
  if(count){
   batch.computeBoundingSphere()
   this.slot.needsUpdate=batch.instanceMatrix.needsUpdate=true
  }
 }
}
