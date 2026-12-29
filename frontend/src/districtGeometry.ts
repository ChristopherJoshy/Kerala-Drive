import * as T from 'three/webgpu'

// The same vertex flags are present in baked and procedurally built tiles.
// Include the shared rim so the two shaders agree at every tile boundary.
export function onlySoil(geometry:T.BufferGeometry){
 const crop=geometry.getAttribute('crop')
 if(!crop||crop.itemSize!==4)return false
 for(let i=0;i<crop.count;i++)if(crop.getZ(i)||crop.getW(i))return false
 return true
}

// In Three r188, disposing geometry releases its buffers. The object
// must also release its render records held by shared materials and lights.
// Plant instances share their geometry with neighbouring cells.
export function dispose(group:T.Group){
 group.removeFromParent()
 group.traverse(object=>{
  object.dispose()
  if(object instanceof T.Mesh&&!(object instanceof T.InstancedMesh))object.geometry.dispose()
 })
}

// The tile is a kilometre wide, whereas the shadow camera sees only 90 m.
// Share the original vertex buffers, partition just the triangle indices
// and give each batch tight bounds for the scene, mirror and shadow passes.
export function* splitBlocks(source:T.BufferGeometry):Generator<void,T.BufferGeometry[]>{
 const indices=source.index
 if(!indices||indices.count<54000)return [source]
 const n=indices.count>270000?4:2
 const cells=Array.from({length:n*n},()=>({count:0,box:new T.Box3()}))
 const p=source.getAttribute('position'),v=new T.Vector3()
 const bin=(x:number)=>Math.max(0,Math.min(n-1,Math.floor(x*n/1024)))
 // Size each index buffer once. Densely mapped streets otherwise keep
 // growing JS arrays alive while copying into a second set of GPU buffers.
 const owners=new Uint8Array(indices.count/3)
 for(let i=0;i<indices.count;i+=3){
  if(i%24576===0)yield
  const a=indices.getX(i),owner=bin(p.getX(a))*n+bin(p.getZ(a))
  owners[i/3]=owner
  cells[owner].count+=3
 }
 const Index=p.count>65535?Uint32Array:Uint16Array
 const buffers=cells.map(cell=>new Index(cell.count))
 for(const cell of cells)cell.count=0
 for(let i=0;i<indices.count;i+=3){
  if(i%24576===0)yield
  const owner=owners[i/3],cell=cells[owner],buffer=buffers[owner]
  for(let j=i;j<i+3;j++){
   const index=indices.getX(j)
   buffer[cell.count++]=index
   cell.box.expandByPoint(v.fromBufferAttribute(p,index))
  }
 }
 const blocks:T.BufferGeometry[]=[]
 for(const [i,triangles] of buffers.entries()){
  const box=cells[i].box
  if(!triangles.length)continue
  const block=new T.BufferGeometry()
  for(const [name,data] of Object.entries(source.attributes))block.setAttribute(name,data)
  block.setIndex(new T.BufferAttribute(triangles,1))
  block.boundingBox=box
  block.boundingSphere=box.getBoundingSphere(new T.Sphere())
  blocks.push(block)
 }
 return blocks
}
