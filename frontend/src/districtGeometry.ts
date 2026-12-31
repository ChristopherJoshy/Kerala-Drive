import * as T from 'three/webgpu'

// Keep one draw per surface. Partition just the index buffer, then submit
// only patches inside the ring and at least one active camera. A triangle
// crossing a cell boundary belongs to one cell but expands its full bounds.
export function surfacePatches(g:T.BufferGeometry,size:number,radius=Infinity,sink=0){
 const index=g.index!,p=g.getAttribute('position'),src=index.array as Uint16Array|Uint32Array
 const parent=g.getAttribute('parentGrid')
 const step=size/8,bins=new Uint32Array(65),owner=new Uint8Array(src.length/3)
 const cell=(v:number)=>Math.max(0,Math.min(7,Math.floor(v/step)))
 const boxes=Array.from({length:64},()=>new T.Box3())
 const point=new T.Vector3()
 // Shared grid corners occur in up to six faces. Only expand a patch
 // once per corner, rechecking it when a neighbouring patch references it.
 const lastBox=new Uint8Array(p.count)
 for(let i=0;i<src.length;i+=3){
  const k=8*cell(p.getX(src[i]))+cell(p.getZ(src[i]))
  owner[i/3]=k;bins[k]+=3
  const box=boxes[k]
  for(let j=i;j<i+3;j++){
   const v=src[j]
   if(lastBox[v]===k+1)continue
   lastBox[v]=k+1
   point.fromBufferAttribute(p,v)
   box.expandByPoint(point)
   if(parent){
    point.y+=parent.getW(v)
    box.expandByPoint(point)
   }
  }
 }
 let count=0
 const patches:number[]=[]
 for(let i=0;i<64;i++){
  const n=bins[i]
  bins[i]=count;count+=n
  if(n){patches.push(i);boxes[i].min.y-=sink}
 }
 const sorted=new (src instanceof Uint32Array?Uint32Array:Uint16Array)(src.length)
 for(let i=0;i<src.length;i+=3){
  const k=owner[i/3]
  sorted[bins[k]++]=src[i];sorted[bins[k]++]=src[i+1];sorted[bins[k]++]=src[i+2]
 }
 const keep=new Uint8Array(64)
 // Allow for travel between sweeps and the interpolated driving pose.
 const reach=(radius*.98+12)**2
 // Keep the default usage. Three uploads DynamicDrawUsage on every
 // submission even when the selected patches and version are unchanged.
 return (x:number,z:number,visible?:(box:T.Box3)=>boolean)=>{
  let dirty=false
  let used=0
  let firstWrite=-1
  for(const i of patches){
   const box=boxes[i]
   const dx=Math.max(0,box.min.x-x,x-box.max.x)
   const dz=Math.max(0,box.min.z-z,z-box.max.z)
   const draw=Number(dx*dx+dz*dz<reach&&(!visible||visible(box)))
   if(keep[i]!==draw){keep[i]=draw;dirty=true}
   if(!draw)continue
   const first=i?bins[i-1]:0
   if(dirty){
    if(firstWrite===-1)firstWrite=used
    src.set(sorted.subarray(first,bins[i]),used)
   }
   used+=bins[i]-first
  }
  g.setDrawRange(0,used)
  if(firstWrite!==-1){
   // A hidden mesh may still have an unsubmitted edit from an earlier
   // selection. Include that prefix before replacing its pending range.
   if(index.updateRanges.length){
    firstWrite=Math.min(firstWrite,index.updateRanges[0].start)
    index.clearUpdateRanges()
   }
   index.addUpdateRange(firstWrite,used-firstWrite)
   index.needsUpdate=true
  }
  return used>0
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
