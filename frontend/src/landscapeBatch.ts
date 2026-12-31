import * as T from 'three/webgpu'

// These opaque surfaces only translate. Keep a bounded number of visible
// tiles in fixed vertex slots, and concatenate their selected index ranges.
// A new camera selection usually changes indices alone. Overflow is drawn
// by the original meshes, never dropped or replaced with a coarser grid.
export class LandscapeBatch{
 readonly mesh:T.Mesh
 private vertices:T.InterleavedBuffer
 private indices:T.BufferAttribute
 private width:number
 private slots: {id:number,version:number,count:number,start:number}[]
 private active=new Map<number,T.Mesh>()
 private pivotX=Infinity
 private pivotZ=Infinity
 constructor(source:T.Mesh,scene:T.Scene){
  const g=new T.BufferGeometry()
  const woods=source.geometry.hasAttribute('density')
  const distant=source.renderOrder===8
  // 65x65 grid + four 64-vertex skirts, or 33x33 for the last band.
  // Canopies have up to 49x49 vertices and 256 seven-vertex crowns.
  this.width=woods?4193:distant?1217:4481
  const capacity=woods?15:distant?16:8
  this.slots=Array.from({length:capacity},()=>({id:-1,version:-1,count:0,start:-1}))
  const layout=woods?['position','normal','color','density']:['position','normal','color','uv','crop','parentGrid']
  const stride=layout.reduce((n,key)=>n+source.geometry.getAttribute(key).itemSize,0)
  this.vertices=new T.InterleavedBuffer(new Float32Array(capacity*this.width*stride),stride)
  let offset=0
  for(const key of layout){
   const size=source.geometry.getAttribute(key).itemSize
   g.setAttribute(key,new T.InterleavedBufferAttribute(this.vertices,size,offset))
   offset+=size
  }
  this.indices=new T.BufferAttribute(new Uint16Array(capacity*this.width*6),1)
  g.setIndex(this.indices)
  this.mesh=new T.Mesh(g,source.material)
  this.mesh.renderOrder=source.renderOrder
  this.mesh.frustumCulled=false // source patches were clipped for all cameras
  scene.add(this.mesh)
 }
 add(source:T.Mesh){
  if(this.active.size===this.slots.length||source.geometry.attributes.position.count>this.width||
     source.geometry.drawRange.count>this.width*6)return
  source.visible=false
  this.active.set(source.id,source)
 }
 private write(source:T.Mesh,base:number){
  const {x,z}=source.parent!.userData
  const {array,stride}=this.vertices
  const count=source.geometry.attributes.position.count
  for(const [name,attr] of Object.entries(this.mesh.geometry.attributes)){
   const a=source.geometry.getAttribute(name),width=a.itemSize
   let dst=base*stride+(attr as T.InterleavedBufferAttribute).offset
   if(name==='position'){
    const dx=x-this.pivotX,dz=z-this.pivotZ
    for(let i=0;i<count;i++,dst+=stride){
     array[dst]=a.getX(i)+dx;array[dst+1]=a.getY(i);array[dst+2]=a.getZ(i)+dz
    }
   }else{
    // Preserve the decoded normals from both packed and generated terrain.
    for(let i=0;i<count;i++,dst+=stride)for(let k=0;k<width;k++)array[dst+k]=a.getComponent(i,k)
   }
  }
  this.vertices.addUpdateRange(base*stride,count*stride)
  this.vertices.needsUpdate=true
 }
 flush(origin:{x:number,z:number}){
  this.mesh.visible=this.active.size>0
  if(!this.mesh.visible)return
  // Keep coordinates small and preserve the 512 m canopy noise period.
  if(Math.max(Math.abs(origin.x-this.pivotX),Math.abs(origin.z-this.pivotZ))>8192){
   this.pivotX=Math.round(origin.x/512)*512;this.pivotZ=Math.round(origin.z/512)*512
   for(const slot of this.slots)slot.id=-1
  }
  this.mesh.position.set(this.pivotX-origin.x,0,this.pivotZ-origin.z)
  for(const slot of this.slots)if(!this.active.has(slot.id))slot.start=-1
  let used=0,first=Infinity
  for(const source of this.active.values()){
   let i=this.slots.findIndex(slot=>slot.id===source.id)
   if(i===-1){
    i=this.slots.findIndex(slot=>!this.active.has(slot.id))
    this.write(source,i*this.width)
    this.slots[i].id=source.id
    this.slots[i].version=-1
   }
   const slot=this.slots[i],index=source.geometry.index!,count=source.geometry.drawRange.count
   if(slot.start!==used||slot.count!==count||slot.version!==index.version){
    const base=i*this.width
    for(let k=0;k<count;k++)this.indices.array[used+k]=base+index.array[k]
    slot.start=used;slot.count=count;slot.version=index.version
    first=Math.min(first,used)
   }
   used+=count
  }
  this.mesh.geometry.setDrawRange(0,used)
  if(first<used){
   this.indices.addUpdateRange(first,used-first)
   this.indices.needsUpdate=true
  }
  this.active.clear()
 }
}
