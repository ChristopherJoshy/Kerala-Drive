import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import {NodeIO} from '@gltf-transform/core'
import {ALL_EXTENSIONS} from '@gltf-transform/extensions'
import sharp from 'sharp'
import {readFile,readdir} from 'node:fs/promises'
import {finishes,textureVehicle} from '../src/materials.ts'
import {grove,meadow,trimGrove,woods} from '../src/grove.ts'
import {finish} from '../encode.mjs'
import {dispose,splitBlocks,onlySoil,streetDetail,surfacePatches} from '../src/districtGeometry.ts'
import {wallFaces,WallCuller} from '../src/visibility.ts'
import {packNormals} from '../src/decodeChunk.ts'
import {prepareSky} from '../src/lighting.ts'
import {driverName} from '../src/driverName.ts'
import {buildTerrain} from '../src/worldGeometry.ts'
import {bands,supportRoadBanks} from '../src/terrain.ts'
import {Atlas} from '../src/map.ts'
import {LandscapeBatch} from '../src/landscapeBatch.ts'

test('terrain culling retains every potentially visible triangle after a shift, including rim skirts',()=>{
 const terrain={height:()=>80,surface:()=>80,coverCode:()=>10,waterSurface:()=>undefined,
  road:()=>({edge:65}),landuse:()=>'',blocked:()=>false}
 const g=finish(buildTerrain(terrain,0,0,{step:4,size:256,radius:320})).parts.get('terrain')
 const index=g.index,original=index.array.slice(),p=g.attributes.position
 const clip=surfacePatches(g,256,320)
 for(const [x,z] of [[-210,30],[480,-12],[95,140],[70,510],[-210,30]]){
  clip(x,z)
  if(x<0)assert.ok(g.drawRange.count<original.length*.65)
  const seen=new Set()
  for(let i=0;i<g.drawRange.count;i+=3)seen.add(index.array.slice(i,i+3).join(','))
  for(let i=0;i<original.length;i+=3){
   const ids=original.slice(i,i+3)
   if(ids.some(k=>Math.hypot(p.getX(k)-x,p.getZ(k)-z)<320*.98+10))assert.ok(seen.has(ids.join(',')))
  }
  const version=index.version
  clip(x,z)
  assert.equal(index.version,version)
 }
})

test('patches preserve crossing faces, shifted terrain, mirror-only faces and unsubmitted edits',()=>{
 const g=new T.BufferGeometry()
 const p=[],parent=[]
 for(const x of [-25,18,38,59]){
  p.push(x,10,0,x,10,2,x+10,10,1)
  for(let j=0;j<3;j++)parent.push(0,0,0,j===1?12:0)
 }
 g.setAttribute('position',new T.Float32BufferAttribute(p,3))
 g.setAttribute('parentGrid',new T.Float32BufferAttribute(parent,4))
 g.setIndex([9,10,11,3,4,5,6,7,8,0,1,2])
 const select=surfacePatches(g,64,Infinity,6)
 const shown=()=>Array.from(g.index.array.slice(0,g.drawRange.count))
 const main=new T.Box3(new T.Vector3(26,20,0),new T.Vector3(27,24,2))
 const mirror=new T.Box3(new T.Vector3(68,3,0),new T.Vector3(72,5,2))
 assert.equal(select(0,0,b=>main.intersectsBox(b)||mirror.intersectsBox(b)),true)
 assert.deepEqual(shown(),[3,4,5,9,10,11])
 select(0,0,b=>b.max.x>16)
 assert.deepEqual(shown(),[3,4,5,6,7,8,9,10,11])
 assert.deepEqual(g.index.updateRanges,[{start:0,count:9}])
 g.index.clearUpdateRanges()
 select(0,0,b=>b.max.x>16&&b.min.x!==38)
 assert.deepEqual(g.index.updateRanges,[{start:3,count:3}])
 assert.deepEqual(shown(),[3,4,5,9,10,11])
 assert.equal(select(0,0,()=>false),false)
 assert.deepEqual(shown(),[])
 select(0,0)
 assert.deepEqual(shown(),Array.from({length:12},(_,i)=>i))
})

test('landscape slots preserve mapped heights and seams across camera turns and floating origin shifts',()=>{
 const scene=new T.Scene(),mat=new T.MeshStandardMaterial()
 const tiles=Array.from({length:10},(_,i)=>{
  const g=new T.BufferGeometry(),parent=new T.Group()
  Object.assign(parent.userData,{x:114688+1024*i,z:-9216})
  g.setAttribute('position',new T.Float32BufferAttribute([0,1500+i,0,0,1499,16,16,1502,0],3))
  g.setAttribute('normal',new T.InterleavedBufferAttribute(new T.InterleavedBuffer(new Int16Array([0,32767,0,0,0,32767,0,0,0,32767,0,0]),4),3,0,true))
  for(const [key,n] of [['crop',4],['parentGrid',4],['color',3],['uv',2]])g.setAttribute(key,new T.Float32BufferAttribute(new Float32Array(3*n).fill(i+.25),n))
  g.setIndex([0,1,2]);g.setDrawRange(0,3)
  const m=new T.Mesh(g,mat);m.renderOrder=4;parent.add(m)
  return m
 })
 const group=new LandscapeBatch(tiles[0],scene),g=group.mesh.geometry
 const origin={x:115102.5,z:-9700.25}
 const check=ids=>{
  for(const i of ids){tiles[i].visible=true;group.add(tiles[i])}
  group.flush(origin)
  assert.equal(group.mesh.visible,!!ids.length)
  if(!ids.length)return
  const combined=ids.filter(i=>!tiles[i].visible)
  assert.equal(g.drawRange.count,3*combined.length)
  for(const [k,i] of combined.entries()){
   const m=tiles[i],a=g.attributes
   for(let corner=0;corner<3;corner++){
    const v=g.index.getX(3*k+corner),src=m.geometry.index.getX(corner)
    assert.equal(a.position.getX(v)+group.mesh.position.x,m.parent.userData.x-origin.x+m.geometry.attributes.position.getX(src))
    assert.equal(a.position.getZ(v)+group.mesh.position.z,m.parent.userData.z-origin.z+m.geometry.attributes.position.getZ(src))
    assert.equal(a.position.getY(v),m.geometry.attributes.position.getY(src))
    assert.equal(a.normal.getY(v),1)
    assert.equal(a.parentGrid.getW(v),i+.25)
    assert.equal(a.uv.getX(v),i+.25)
   }
  }
 }
 check([0,1,2])
 const versions=()=>[g.index.version,g.attributes.position.data.version]
 const before=versions()
 origin.x+=875
 check([0,1,2]);assert.deepEqual(versions(),before)
 check([0,2]);check([0,1,2]);check([]);check([2,0])
 tiles[2].geometry.index.array.set([2,1,0]);tiles[2].geometry.index.needsUpdate=true
 check([2,0])
 origin.z-=48000
 check([0,1,2,3,4,5,6,7,8,9])
 assert.ok(tiles[8].visible&&tiles[9].visible)
})

test('graded hillside roads keep their banks as the mesh changes resolution, without filling bridges or streams',()=>{
 const atlas=new Atlas()
 atlas.height=()=>1500
 atlas.coverCode=()=>10
 atlas.roadHeight=()=>1520
 const road=['r',8,0,'Hillside',12,[0,32,160,32]]
 atlas.index(road)
 for(const band of bands.slice(0,2)){
  const g=finish(buildTerrain(atlas,0,0,band)).parts.values().next().value
  const {position:p,parentGrid:parent}=g.attributes
  const stride=band.size/band.step+1,index=(x,z)=>x/band.step*stride+z/band.step
  const h=(x,z)=>p.getY(index(x,z))+(band.step===4?parent.getW(index(x,z)):0)
  const before=h(64,32),far=h(64,64)
  const apply=()=>finish(supportRoadBanks(atlas,g,0,0,band))
  road[2]=4;apply();assert.equal(h(64,32),before)
  road[2]=0;atlas.waterSurface=()=>1498;apply();assert.equal(h(64,32),before)
  delete atlas.waterSurface
  apply()
  assert.ok(Math.abs(h(64,32)-1519.02)<.01)
  assert.equal(h(64,64),far)
  if(band.step===4)assert.ok(Math.abs(h(64,40)-(far+1519.02)*.5)<.01)
  else assert.ok(Math.abs(p.getY(index(64,32))+parent.getW(index(64,32))-before)<.01)
  assert.ok(p.array.every(Number.isFinite)&&parent.array.every(Number.isFinite))
 }
})

test('driver names support Malayalam and reject markup or invisible overrides',()=>{
 assert.equal(driverName('  അനു  22  '),'അനു 22')
 for(const bad of ['','_-.','\u202eA','<img>','x'.repeat(21)])assert.equal(driverName(bad),'')
})

test('Fast reflection probe averages linear HDR without clipping bright highlights',()=>{
 const data=new Uint16Array(2048*1024*4)
 data[0]=T.DataUtils.toHalfFloat(16)
 data[2048*4+4]=T.DataUtils.toHalfFloat(4)
 const sky=new T.DataTexture(data,2048,1024,T.RGBAFormat,T.HalfFloatType)
 prepareSky(sky,false)
 assert.equal(sky.image.data,data)
 prepareSky(sky,true)
 assert.equal(sky.image.width,1024)
 assert.equal(sky.image.height,512)
 assert.equal(T.DataUtils.fromHalfFloat(sky.image.data[0]),5)
})

test('rural shader selection preserves rice, pavement and sand at shared edges',()=>{
 const g=new T.BufferGeometry()
 assert.equal(onlySoil(g),false)
 const flags=new T.Float32BufferAttribute([1,320,0,0,0,320,0,0],4)
 g.setAttribute('crop',flags)
 assert.equal(onlySoil(g),true)
 flags.setZ(1,1)
 assert.equal(onlySoil(g),false)
 flags.setZ(1,0);flags.setW(1,1)
 assert.equal(onlySoil(g),false)
})

test('only objects fully behind a solid wall are hidden across origin shifts',()=>{
 const wall=new T.BufferGeometry(),faces=[]
 wall.setAttribute('position',new T.Float32BufferAttribute([-6,0,-10,6,0,-10,6,8,-10,-6,8,-10],3))
 wall.setIndex([0,1,2])
 finish(wallFaces(wall,faces))
 assert.equal(faces.length,0)
 wall.setIndex([0,1,2,0,2,3])
 finish(wallFaces(wall,faces))
 assert.equal(faces.length,1)
 const culler=new WallCuller()
 for(const offset of [new T.Vector3(),new T.Vector3(-310,0,582)]){
  const at=(x,y,z)=>new T.Vector3(x,y,z).add(offset)
  culler.begin(at(0,4,0))
  culler.add(faces,offset)
  const hidden=(x,y,z,r=1)=>culler.hidden(new T.Sphere(at(x,y,z),r))
  assert.equal(hidden(0,4,-20),true)
  assert.equal(hidden(0,4,-9),false)
  assert.equal(hidden(0,4,-10.5),false)
  assert.equal(hidden(11,4,-20),false)
  assert.equal(hidden(0,10,-20,3),false)
  assert.equal(hidden(0,4,20),false)
  culler.begin(at(0,4,-15))
  assert.equal(culler.active,false)
 }
})

test('normal packing preserves signed components and aligned strides',()=>{
 const normals=new Float32Array([-1,0,0,0,1,0,.6,0,-.8])
 const packed=packNormals(normals)
 assert.equal(packed.byteLength,24)
 const attribute=new T.InterleavedBufferAttribute(new T.InterleavedBuffer(packed,4),3,0,true)
 for(let i=0;i<attribute.count;i++){
  const normal=new T.Vector3().fromBufferAttribute(attribute,i)
  assert.ok(normal.distanceTo(new T.Vector3().fromArray(normals,i*3))<.00003)
 }
})

test('every traffic angle has a matching colour and PBR atlas cell',async()=>{
 const {views,models}=JSON.parse(await readFile('src/trafficAtlas.json','utf8'))
 const rows=Object.values(models)
 assert.deepEqual(rows.map(m=>m.row),rows.map((_,i)=>i))
 const images=await Promise.all(['traffic','traffic-material'].map(name=>
  sharp('public/'+name+'.webp').ensureAlpha().raw().toBuffer({resolveWithObject:true})))
 const [{info:{width,height},data:color},{info,data:material}]=images
 assert.equal(info.width,width)
 assert.equal(info.height,height)
 const w=width/views,h=height/rows.length
 for(const model of rows)for(let i=0;i<views;i++){
  let covered=0,lo=255,hi=0
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const k=((model.row*h+y)*width+i*w+x)*4
   assert.equal(color[k+3],material[k+3])
   if(!color[k+3])continue
   covered++
   assert.ok(material[k+1]>0)
   lo=Math.min(lo,material[k]);hi=Math.max(hi,material[k])
  }
  assert.ok(covered>100&&hi>lo,'row '+model.row+' view '+i)
 }
})

test('evicting a streamed tile releases render objects and only its owned geometry',()=>{
 const scene=new T.Scene(),group=new T.Group()
 const material=new T.MeshStandardMaterial()
 const road=new T.Mesh(new T.BoxGeometry(),material)
 const trees=new T.InstancedMesh(new T.BoxGeometry(),material,2)
 group.add(road,trees);scene.add(group)
 const released=[]
 for(const [key,target] of Object.entries({road,trees,material,street:road.geometry,plant:trees.geometry}))
  target.addEventListener('dispose',()=>released.push(key))
 dispose(group)
 assert.equal(group.parent,null)
 assert.deepEqual(released.sort(),['road','street','trees'])
})

test('street block culling preserves triangles crossing a cell boundary and shares vertices',()=>{
 const source=new T.BufferGeometry()
 source.setAttribute('position',new T.Float32BufferAttribute([5,2,4,522,2,4,522,3,8,514,4,810],3))
 source.setIndex(Array.from({length:9000},()=>[0,1,2,3,1,2]).flat())
 const blocks=finish(splitBlocks(source))
 assert.equal(blocks.length,2)
 assert.equal(blocks.reduce((n,b)=>n+b.index.count,0),source.index.count)
 for(const g of blocks){
  assert.equal(g.attributes.position,source.attributes.position)
  for(const i of g.index.array.slice(0,3))assert.ok(g.boundingBox.containsPoint(new T.Vector3().fromBufferAttribute(g.attributes.position,i)))
 }
})

test('dense building batches preserve indices above the 16 bit range',()=>{
 const source=new T.BufferGeometry()
 const position=new T.BufferAttribute(new Float32Array(65538*3),3)
 position.setXYZ(65537,999,2,999)
 source.setAttribute('position',position)
 const triangles=new Uint32Array(54000)
 for(let i=0;i<triangles.length;i+=3)triangles.set([65537,65536,65535],i)
 source.setIndex(new T.BufferAttribute(triangles,1))
 const [block]=finish(splitBlocks(source))
 assert.deepEqual(block.index.array,triangles)
})

test('distant trim uses projected width while walls, close views and sun shadows keep full geometry',()=>{
 const source=new T.BufferGeometry()
 const pos=new T.Float32BufferAttribute([
  0,0,0, 2,0,0, 2,.08,0, // narrow sill
  0,0,0, 2,0,0, 2,.6,0,  // awning
  0,0,0, .1,0,0, .1,4,0  // full-height column
 ],3)
 source.setAttribute('position',pos)
 source.setIndex(Array.from({length:1000},()=>[0,1,2,3,4,5,6,7,8]).flat())
 const [g]=finish(splitBlocks(source,true))
 assert.equal(g.attributes.position,pos)
 const mesh=new T.Mesh(g),eye=new T.PerspectiveCamera(60,16/9),sun=new T.OrthographicCamera()
 mesh.onBeforeRender=streetDetail
 const renderer={getDrawingBufferSize:v=>v.set(1920,1080)}
 function count(distance,cam=eye,shift=0){
  mesh.position.z=shift
  mesh.updateMatrixWorld()
  cam.position.z=shift+distance
  cam.updateMatrixWorld()
  mesh.onBeforeRender(renderer,null,cam)
  return g.drawRange.count
 }
 for(const shift of [0,-12650]){
  assert.equal(count(42,eye,shift),9000)
  assert.equal(count(350,eye,shift),6000)
  assert.equal(count(1450,eye,shift),3000)
  assert.deepEqual([...g.index.array.slice(0,3)],[6,7,8])
  assert.equal(count(1450,sun,shift),9000)
  assert.equal(count(42,eye,shift),9000)
 }
})

test('both sets of scanned surfaces have complete KTX2 mip chains',async()=>{
 const base=(await readdir('textures')).filter(n=>n.endsWith('.ktx2'))
 assert.equal(base.length,25)
 for(const name of base)for(const [dir,size] of [['textures',1024],['textures/2k',2048]]){
  const data=await readFile(dir+'/'+name)
  assert.equal(data.readUInt32LE(20),size,name)
  assert.equal(data.readUInt32LE(24),size,name)
  assert.equal(data.readUInt32LE(40),Math.log2(size)+1,name)
 }
})

test('tea rows are tied to mapped tea, with close-range geometric leaves',()=>{
 const atlas={
  road:()=>({edge:9}),water:()=>false,landuse:()=>'t',blocked:()=>false,
  surface:()=>1400,height:()=>1400,at:()=>({roads:[]})
 }
 for(const low of [false,true]){
  const g=finish(grove(atlas,0,0,true,low))
  const base=g.children.find(m=>m.geometry.userData.kind==='hedge')
  const tips=g.children.find(m=>m.geometry.userData.kind==='shoots')
  assert.ok(base.geometry.index.count>200)
  assert.ok(tips.geometry.getAttribute('uv').count>800&&tips.material.roughnessNode)
  assert.ok(tips.userData.radius<base.userData.radius)
  assert.deepEqual(tips.instanceMatrix.array,base.instanceMatrix.array)
  const farmland=finish(grove({...atlas,landuse:()=>'a'},0,0,true,low))
  assert.ok(!farmland.children.some(m=>m.geometry.userData.kind==='hedge'))
 }
})

test('procedural PBR maps are shared, linear and mipmapped with real roughness variation',()=>{
 for(const pair of Object.values(finishes)){
  for(const map of Object.values(pair)){
   assert.equal(map.colorSpace,T.NoColorSpace)
   assert.equal(map.generateMipmaps,true)
   assert.equal(map.wrapS,T.RepeatWrapping)
   assert.equal(map.wrapT,T.RepeatWrapping)
  }
  const g=pair.roughnessMap.image.data.filter((_,i)=>i%4===1)
  assert.ok(Math.max(...g)>Math.min(...g))
 }
})

test('the road shoulder roughness scan has a usable green channel',async()=>{
 const {channels}=await sharp('public/gravel_road_Rough.jpg').toColourspace('srgb').stats()
 const g=channels[1]??channels[0]
 assert.ok(g.mean>180&&g.stdev>1)
})

test('vehicle PBR fallback covers every near and far primitive and retains authored data',async()=>{
 const io=new NodeIO().registerExtensions(ALL_EXTENSIONS)
 for(const name of ['gt','bus','time','coast','taxi','suv','sedan','truck','van']){
  let original=0
  for(const suffix of ['','-lod']){
   const file='public/'+name+suffix+'.glb'
   const doc=await io.read(file)
   let tris=0
   for(const mesh of doc.getRoot().listMeshes())for(const p of mesh.listPrimitives()){
    const geometry=new T.BufferGeometry()
    const positions=p.getAttribute('POSITION')
    geometry.setAttribute('position',new T.BufferAttribute(positions.getArray(),3))
    const uv=p.getAttribute('TEXCOORD_0')
    if(uv)geometry.setAttribute('uv',new T.BufferAttribute(uv.getArray(),2))
    const source=p.getMaterial(),mat=new T.MeshStandardMaterial()
    mat.name=source.getName()
    const authored=source.getMetallicRoughnessTexture()?new T.Texture():null
    mat.roughnessMap=authored
    textureVehicle(geometry,mat,mesh.getName().startsWith('wheel'))
    if(authored)assert.equal(mat.roughnessMap,authored)
    if(uv)assert.equal(geometry.getAttribute('uv').array,uv.getArray())
    const channel=mat.roughnessMap.channel===1?'uv1':'uv'
    const attr=geometry.getAttribute(channel)
    assert.equal(attr.count,positions.getCount(),file)
    assert.ok(attr.array.every(Number.isFinite))
    tris+=(p.getIndices()?.getCount()??positions.getCount())/3
   }
   if(!suffix)original=tris
   else if(name==='gt')assert.ok(tris>0&&tris<original*.5)
  }
 }
})

test('grove culling retains shadows and recovers hidden trees when the view rotates',()=>{
 const atlas={
  road:()=>({edge:9}),water:()=>false,landuse:()=>'f',blocked:()=>false,
  surface:()=>310,height:()=>310,at:()=>({roads:[]})
 }
 const far=finish(grove(atlas,0,0,false,false)),near=finish(grove(atlas,0,0,true,false))
 const trees=g=>g.children.filter(m=>m.geometry.userData.kind==='tree')
 const count=g=>trees(g).reduce((n,m)=>n+m.count,0)
 const hidden=new T.Frustum(new T.Plane(new T.Vector3(1,0,0),-1000))
 for(const g of [near,far]){
  g.userData.x=0;g.userData.z=0
  for(const tree of trees(g)){
   assert.ok(tree.material.isMeshStandardNodeMaterial&&tree.material.roughnessNode)
   assert.ok(tree.geometry.index)
  }
  trimGrove(g,64,64)
  const total=count(g)
  assert.ok(total>0)
  const versions=trees(g).map(m=>m.instanceMatrix.version)
  trimGrove(g,64,64)
  assert.deepEqual(trees(g).map(m=>m.instanceMatrix.version),versions)
  trimGrove(g,64,64,hidden)
  assert.equal(count(g),g===near?total:0)
  if(g===near)for(const camera of [new T.PerspectiveCamera(),new T.OrthographicCamera()]){
   for(const tree of trees(g))tree.onBeforeRender(null,null,camera)
   assert.equal(count(g),camera.isPerspectiveCamera?0:total)
   for(const tree of trees(g))tree.onAfterRender(null,null,camera)
   assert.equal(count(g),total)
  }
  const visible=new T.Frustum(new T.Plane(new T.Vector3(1,0,0),1000))
  trimGrove(g,64,64,hidden,visible)
  assert.equal(count(g),total)
  trimGrove(g,64,64,hidden,undefined,{active:true,hidden:()=>true},visible)
  for(const tree of trees(g))tree.onBeforeRender(null,null,new T.PerspectiveCamera())
  assert.equal(count(g),total,'rear-view trees survive front-view occlusion')
  for(const tree of trees(g))tree.onAfterRender(null,null,new T.PerspectiveCamera())
  trimGrove(g,64,64)
  assert.equal(count(g),total)
 }
})

test('partly visible meadow tiles retain each clump and tint on return',()=>{
 const atlas={road:()=>({edge:12}),water:()=>false,landuse:()=>'',blocked:()=>false,surface:()=>4}
 for(const low of [false,true]){
  const g=meadow(atlas,0,0,low)
  g.userData.x=0;g.userData.z=0
  const [mesh]=g.children,n=mesh.count
  const transforms=mesh.instanceMatrix.array.slice(),colours=mesh.instanceColor.array.slice()
  const view=new T.Frustum(new T.Plane(new T.Vector3(1,0,0),-12))
  trimGrove(g,8,8,view)
  assert.ok(mesh.count>0&&mesh.count<n)
  const version=mesh.instanceMatrix.version
  trimGrove(g,8,8,view)
  assert.equal(mesh.instanceMatrix.version,version)
  trimGrove(g,8,8)
  assert.equal(mesh.count,n)
  assert.deepEqual(mesh.instanceMatrix.array,transforms)
  assert.deepEqual(mesh.instanceColor.array,colours)
 }
})

test('canopy gaps, tree heights and mapped trees agree across both detail levels',()=>{
 const atlas={
  road:()=>({edge:12}),water:()=>false,landuse:()=>'f',blocked:()=>false,
  surface:()=>2,height:()=>2,coverCode:()=>10,at:()=>({roads:[]}),
  trees:{'0_0':[[12,48,'palm',6]]},
  satellite:{canopy:(x)=>x<64?0:18,sample:()=>undefined}
 }
 const inspect=detail=>{
  const instances=[]
  for(const m of finish(grove(atlas,0,0,detail,false)).children){
   if(!['palm','tree'].includes(m.geometry.userData.kind))continue
   for(const v of m.userData.source.matrices){
    const x=v.elements[12],size=v.elements[5]
    if(x<64){assert.equal(x,12);assert.equal(size,.5)}
    else assert.ok(size>1.5)
    instances.push([x,v.elements[14],size])
   }
  }
  return instances
 }
 const near=inspect(true)
 assert.ok(near.length>1&&near.some(([x])=>x===12))
 assert.deepEqual(near,inspect(false))
 const distant=finish(woods(atlas,0,0,false))
 for(const m of distant.children)if(m.isInstancedMesh)
  for(let i=0;i<m.count;i++)assert.ok(m.instanceMatrix.array[i*16+12]>=64)
})


test('mapped banana and coffee rows use crop geometry at both distances and clear public roads',()=>{
 for(const [crop,kind] of [['banana','banana'],['coffee','bush']]){
  const atlas={
   hasPlot:(_x,_z,k)=>k===crop,
   road:x=>({edge:x<10?0:12}),water:()=>false,landuse:(x,z)=>x<26&&z<24?crop:'yard',blocked:()=>false,
   surface:()=>1,height:()=>1,at:()=>({roads:[]}),satellite:{canopy:()=>0}
  }
  const inspect=detail=>{
   const points=[]
   for(const mesh of finish(grove(atlas,0,0,detail,false)).children){
    const g=mesh.geometry
    assert.notEqual(g.userData.kind,'palm')
    if(g.userData.kind!==kind)continue
    assert.ok(g.attributes.position.array.every(Number.isFinite))
    for(const {elements:m} of mesh.userData.source.matrices){
     assert.ok(m[12]>=10&&m[12]<26&&m[14]<24)
     points.push([m[12],m[14]])
    }
   }
   return points
  }
  const rows=inspect(false)
  assert.ok(rows.length>=48)
  assert.deepEqual(rows,inspect(true))
 }
})

test('canopy peaks guide tree placement without stacking several trunks in the same cell',()=>{
 const atlas={
  road:()=>({edge:12}),water:()=>false,landuse:()=>'f',blocked:()=>false,
  surface:()=>2,height:()=>2,at:()=>({roads:[]}),
  satellite:{canopy:(x,z)=>Math.floor(x/4)%3===1&&Math.floor(z/4)%3===1?16:5}
 }
 const cells=new Set()
 for(const mesh of finish(grove(atlas,0,0,false,false)).children){
  for(const {elements:m} of mesh.userData.source.matrices){
   const x=m[12],z=m[14],cell=Math.floor(x/4)+32*Math.floor(z/4)
   assert.equal(atlas.satellite.canopy(x,z),16)
   assert.ok(!cells.has(cell))
   cells.add(cell)
  }
 }
 assert.ok(cells.size>30)
})

test('towns use measured crown width at both detail levels and avoid distant palms in yards',()=>{
 const atlas={
  road:()=>({edge:10}),water:()=>false,landuse:()=>'u',blocked:()=>false,
  surface:()=>3,height:()=>3,at:()=>({roads:[]}),coverCode:()=>50,
  satellite:{canopy:()=>14,sample:()=>undefined}
 }
 const collect=detail=>finish(grove(atlas,0,0,detail,false)).children
  .filter(m=>['tree','palm'].includes(m.geometry.userData.kind))
  .map(m=>[m.geometry.userData.kind,...m.instanceMatrix.array])
 const near=collect(true)
 assert.ok(near.some(([kind])=>kind==='tree')&&near.some(([kind])=>kind==='palm'))
 assert.deepEqual(near,collect(false))
 const blocked=finish(woods({...atlas,landuse:()=>'yard'},0,0,false))
 assert.ok(!blocked.children.some(m=>m.isInstancedMesh))
})

test('staged tree levels share placements and lowland forests have a distant silhouette',()=>{
 const atlas={
  road:()=>({edge:9}),water:()=>false,landuse:()=>'f',blocked:()=>false,
  surface:()=>2,height:()=>2,coverCode:()=>10,at:()=>({roads:[]})
 }
 for(const low of [false,true]){
  const placements=g=>g.children.filter(m=>!m.geometry.userData.lowPlant)
   .map(m=>[m.geometry.userData.kind,...m.instanceMatrix.array])
  const job=grove(atlas,128,-256,true,low)
  assert.equal(job.next().done,false)
  const near=placements(finish(job))
  assert.ok(near.some(([kind])=>kind==='palm'))
  assert.deepEqual(near,placements(finish(grove(atlas,128,-256,false,low))))
  const coast=finish(woods(atlas,0,0,low))
  const palms=coast.children.find(m=>m.geometry.userData.kind==='skyline')
  assert.ok(palms?.count&&palms.material.roughnessNode&&palms.material.maskNode)
  assert.equal(finish(woods({...atlas,coverCode:()=>80},0,0,low)).children.length,0)
 }
})
