import * as T from 'three/webgpu'
import {texture,uv,vec2} from 'three/tsl'
import {finishes} from './materials.ts'

// One wide, horizontally reversed view covers the three pieces of glass.
// Narrow side crops look into different lanes. Their vertical field is
// matched to each real bezel so a passing vehicle keeps its proportions.
const aspect=3.25
export function mirrorWindow(side:number,ratio:number){
 const span=side?.34:.62
 const height=Math.min(.94,span*aspect/ratio)
 return {left:.5+span/2-side*.235,top:.5-height/2,width:-span,height}
}

export class RearView{
 private camera=new T.PerspectiveCamera(33,aspect,.26,14000)
 private buffer=new T.RenderTarget(624,192,{type:T.HalfFloatType})
 private next=0
 private heading=new T.Quaternion()
 private active?:T.Group
 private enabled=false
 private panes:{mesh:T.Mesh,original:T.Material|T.Material[],live:T.MeshStandardNodeMaterial}[]=[]
 private direction=new T.Vector3()
 private offset=new T.Vector3()

 set(car?:T.Group,enabled=!!car){
  if(car===this.active){
   if(enabled===this.enabled)return
   this.enabled=enabled
   this.next=0
   for(const {mesh,original,live} of this.panes)mesh.material=enabled?live:original
   return
  }
  for(const {mesh,original,live} of this.panes){
   mesh.material=original;live.dispose()
  }
  this.enabled=enabled
  this.panes.length=0;this.active=car;this.next=0
  if(!car)return
  for(const [side,name] of [[-1,'mirror_left'],[0,'mirror_rear'],[1,'mirror_right']] as const){
   const mesh=car.getObjectByName(name)
   if(!(mesh instanceof T.Mesh))continue
   const {width,height}=mesh.userData
   const crop=mirrorWindow(side,width/height)
   const live=new T.MeshStandardNodeMaterial({color:0x050808,roughnessMap:finishes.glass.roughnessMap,roughness:.1,metalness:.85,envMapIntensity:.13})
   // Mesh UVs start at the bottom, offscreen colour starts at the top.
   const st=uv().flipY().mul(vec2(crop.width,crop.height)).add(vec2(crop.left,crop.top))
   live.emissiveNode=texture(this.buffer.texture,st).rgb.mul(.92)
   this.panes.push({mesh,original:mesh.material,live})
   if(enabled)mesh.material=live
  }
 }

 // The offscreen view has a different sample count from the main pass.
 // Compile once before driving so the first camera change doesn't stall.
 async prepare(renderer:T.WebGPURenderer,scene:T.Scene){
  const car=this.active
  if(!car||!this.panes.length)return
  const target=renderer.getRenderTarget(),visible=car.visible
  try{
   car.visible=false
   renderer.setRenderTarget(this.buffer)
   await renderer.compileAsync(scene,this.camera)
  }finally{
   renderer.setRenderTarget(target)
   car.visible=visible
  }
 }

 private frustum=new T.Frustum()
 private clip=new T.Matrix4()
 // All three mirrors share this exact view. Make its bounds available
 // to the world before the main pass decides which batches to keep.
 bounds(){
  const car=this.active
  if(!this.enabled||!car||!this.panes.length)return
  const camera=this.camera
  const {length,height}=car.userData
  camera.position.copy(car.position).add(this.offset.set(0,height*.81,length*.45).applyQuaternion(car.quaternion))
  this.direction.set(0,-.088,1).applyQuaternion(car.quaternion)
  camera.up.set(0,1,0).applyQuaternion(car.quaternion)
  camera.lookAt(this.direction.add(camera.position))
  camera.updateMatrixWorld()
  this.clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
  return this.frustum.setFromProjectionMatrix(this.clip,camera.coordinateSystem)
 }

 draw(renderer:T.WebGPURenderer,scene:T.Scene,now:number,low:boolean,extraPass:boolean){
  const car=this.active
  if(!this.enabled||!car||!this.panes.length)return
  // Refresh sooner on a sharp turn. Reuse the wide view at a lower
  // cadence on straight roads and keep small devices on the lighter target.
  // Avoid scheduling a third scene on the same frame as a reflection
  // or shadow refresh. A sharp turn or a missed deadline takes priority.
  if(this.next&&now<this.next+(extraPass?.012:0)&&Math.abs(this.heading.dot(car.quaternion))>.9997)return
  this.heading.copy(car.quaternion)
  this.next=now+1/(low?16:30)
  const h=low?192:256
  if(this.buffer.height!==h)this.buffer.setSize(h*aspect,h)
  const camera=this.camera
  // The primary pass has already updated sun shadows and wet surfaces.
  // Never include the cabin or sample a texture while writing to it.
  const target=renderer.getRenderTarget(),visible=car.visible,automatic=scene.matrixWorldAutoUpdate
  try{
   car.visible=false
   // No transforms change between the main and rear passes.
   scene.matrixWorldAutoUpdate=false
   renderer.setRenderTarget(this.buffer)
   renderer.render(scene,camera)
  }finally{
   scene.matrixWorldAutoUpdate=automatic
   renderer.setRenderTarget(target)
   car.visible=visible
  }
 }
}
