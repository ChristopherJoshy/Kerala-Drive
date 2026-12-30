import * as T from 'three/webgpu'

// The shader clips concentric terrain rings. Avoid submitting triangles
// from whole patches outside that circle. Preserve every boundary triangle,
// including the vertical skirts, and keep one draw call per tile.
export function terrainRing(g:T.BufferGeometry,size:number,radius:number){
 const index=g.index!,p=g.getAttribute('position'),src=index.array as Uint16Array|Uint32Array
 const step=size/8,bins=new Uint32Array(65),owner=new Uint8Array(src.length/3)
 const cell=(v:number)=>Math.min(7,Math.floor(v/step))
 for(let i=0;i<src.length;i+=3){
  const a=src[i],b=src[i+1],c=src[i+2]
  const x=Math.min(p.getX(a),p.getX(b),p.getX(c)),z=Math.min(p.getZ(a),p.getZ(b),p.getZ(c))
  const k=8*cell(x)+cell(z)
  owner[i/3]=k;bins[k]+=3
 }
 let count=0
 for(let i=0;i<65;i++){const n=bins[i];bins[i]=count;count+=n}
 const sorted=src.slice()
 for(let i=0;i<src.length;i+=3){
  const k=owner[i/3]
  sorted[bins[k]++]=src[i];sorted[bins[k]++]=src[i+1];sorted[bins[k]++]=src[i+2]
 }
 const keep=new Uint8Array(64)
 // The streaming sweep runs every eight metres. Keep another cell for
 // triangles which touch the upper edge and for the interpolated camera.
 const reach=(radius*.98+12+size/32)**2
 return (x:number,z:number)=>{
  let changed=false
  for(let i=0;i<64;i++){
   const dx=Math.max(0,Math.abs(x-((i>>3)+.5)*step)-step*.5)
   const dz=Math.max(0,Math.abs(z-((i&7)+.5)*step)-step*.5)
   const visible=Number(dx*dx+dz*dz<reach)
   if(keep[i]!==visible){keep[i]=visible;changed=true}
  }
  if(!changed)return
  let used=0
  for(let i=0;i<64;i++){
   if(!keep[i])continue
   const first=i?bins[i-1]:0
   src.set(sorted.subarray(first,bins[i]),used)
   used+=bins[i]-first
  }
  g.setDrawRange(0,used)
  index.needsUpdate=true
 }
}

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

// Sort the smallest facade details to the end of each index buffer, in
// decreasing bands of thickness. A draw can then omit subpixel trim without
// making a second mesh, allocating a new index buffer or changing the UVs.
const levels=16
const thickness=Array.from({length:levels},(_,i)=>i===0?Infinity:2**((1-i)/3))
const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3()
function detailLevel(p:T.BufferAttribute|T.InterleavedBufferAttribute,i:number,j:number,k:number){
 a.fromBufferAttribute(p,i)
 b.fromBufferAttribute(p,j).sub(a)
 c.fromBufferAttribute(p,k).sub(a)
 const longest=Math.max(b.lengthSq(),c.lengthSq(),b.distanceToSquared(c))
 // Keep full-height walls, columns and long continuous features. Narrow
 // horizontal courses and rain hoods can be much longer than a window.
 if(longest>=14*14||longest===0||Math.max(Math.abs(b.y),Math.abs(c.y),Math.abs(b.y-c.y))>=2.6)return 0
 // Twice the area divided by the longest edge is the shortest altitude.
 const h2=b.cross(c).lengthSq()/longest
 if(h2>1)return 0
 return Math.min(levels-1,1+Math.floor(-1.5*Math.log2(h2)))
}

const pixels=new T.Vector2(),eye=new T.Vector3(),origin=new T.Vector3()
export const streetDetail:T.Mesh['onBeforeRender']=function(this:T.Mesh,renderer,_scene,camera){
 const g=this.geometry,ends:Uint32Array=g.userData.detailEnds
 let level=levels-1
 if(camera instanceof T.PerspectiveCamera){
  // Blocks only translate under the floating origin. Use the closest
  // depth of the whole box, never the centre of a kilometre-wide tile.
  const {min,max}=g.boundingBox!,m=camera.matrixWorldInverse.elements
  eye.setFromMatrixPosition(camera.matrixWorld).sub(origin.setFromMatrixPosition(this.matrixWorld))
  const depth=(eye.x-(m[2]>0?max.x:min.x))*m[2]+(eye.y-(m[6]>0?max.y:min.y))*m[6]+
   (eye.z-(m[10]>0?max.z:min.z))*m[10]
  if(depth>65){
   const height=renderer.getDrawingBufferSize(pixels).y
   const metrePerPixel=2*depth/(height*camera.projectionMatrix.elements[5])
   // Keep the coarsest nonempty band on blocks made entirely of trim.
   while(level>0&&ends[level-1]&&thickness[level]<metrePerPixel)level--
  }
 }
 g.setDrawRange(0,ends[level])
}

// The tile is a kilometre wide, whereas the shadow camera sees only 76 m.
// Share the original vertex buffers, partition just the triangle indices
// and give each batch tight bounds for the scene, mirror and shadow passes.
export function* splitBlocks(source:T.BufferGeometry,trim=false):Generator<void,T.BufferGeometry[]>{
 const indices=source.index
 if(!indices||indices.count<(trim?6000:54000))return [source]
 const n=indices.count>270000?4:indices.count>=54000?2:1
 const bins=trim?levels:1
 const cells=Array.from({length:n*n},()=>({count:0,box:new T.Box3(),ends:new Uint32Array(bins)}))
 const p=source.getAttribute('position'),v=new T.Vector3()
 const bin=(x:number)=>Math.max(0,Math.min(n-1,Math.floor(x*n/1024)))
 // Size each index buffer once. Densely mapped streets otherwise keep
 // growing JS arrays alive while copying into a second set of GPU buffers.
 const owners=new Uint8Array(indices.count/3)
 for(let i=0;i<indices.count;i+=3){
  if(i%24576===0)yield
  const first=indices.getX(i),owner=bin(p.getX(first))*n+bin(p.getZ(first))
  const level=trim?detailLevel(p,first,indices.getX(i+1),indices.getX(i+2)):0
  owners[i/3]=owner*bins+level
  const cell=cells[owner]
  cell.count+=3
  cell.ends[level]+=3
 }
 const Index=p.count>65535?Uint32Array:Uint16Array
 const buffers=cells.map(cell=>new Index(cell.count))
 for(const {ends} of cells){
  let start=0
  for(let i=0;i<bins;i++){
   const count=ends[i]
   ends[i]=start
   start+=count
  }
 }
 for(let i=0;i<indices.count;i+=3){
  if(i%24576===0)yield
  const key=owners[i/3],owner=Math.floor(key/bins),cell=cells[owner],buffer=buffers[owner]
  const level=key%bins
  for(let j=i;j<i+3;j++){
   const index=indices.getX(j)
   buffer[cell.ends[level]++]=index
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
  if(trim)block.userData.detailEnds=cells[i].ends
  blocks.push(block)
 }
 return blocks
}
