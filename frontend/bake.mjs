import {open,readFile,mkdir,writeFile,rename} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import {parseArgs} from 'node:util'
import {Atlas,start,xy} from './src/map.ts'
import {nearby,revision} from './src/chunkFormat.ts'
import {buildTile,buildTerrain} from './src/worldGeometry.ts'
import {encodeChunk,finish} from './encode.mjs'

const {values}=parseArgs({options:{all:{type:'boolean'},at:{type:'string',multiple:true}}})
const base='../backend/data/'
const index=JSON.parse(await readFile(base+'enriched/world.json','utf8'))
const source=await open(base+'enriched/world.pack')
const extra=await readFile(base+'enriched/infill.json','utf8').then(JSON.parse).catch(e=>{if(e.code!=='ENOENT')throw e})
const infill=extra&&await open(base+'enriched/infill.pack')
async function local(path){
 if(path.startsWith('/tiles/')||path.startsWith('/infill/')){
  const secondary=path.startsWith('/infill/')
  const entry=secondary?extra?.[path.slice(8)]:index[path.slice(7)]
  if(!entry)return new Response('[]')
  const [offset,size]=entry
  const bytes=Buffer.alloc(size)
  if((await (secondary?infill:source).read(bytes,0,size,offset)).bytesRead!==size)throw Error('Incomplete world pack')
  return new Response(gunzipSync(bytes))
 }
 const data=path.startsWith('/cover/')||path==='/elevation.bin'||path==='/hospitals.json'
 try{return new Response(await readFile((data?base:'public')+path))}
 catch(e){if(e.code==='ENOENT'&&path.startsWith('/cover/'))return new Response(null,{status:404});throw e}
}
const atlas=new Atlas(local)
await atlas.load()
function* targets(){
 if(values.at){
  for(const point of values.at){
   const [lat,lon]=point.split(',').map(Number)
   const p=xy(lat,lon)
   if(!atlas.district(p.x,p.z))throw Error('Outside mapped Kerala: '+point)
   yield {...p,name:point}
  }
  return
 }
 if(values.all){
  for(const name of [...new Set([...Object.keys(index),...Object.keys(atlas.boundaries)])].sort()){
   const [i,j]=name.split('_').map(Number)
   yield {x:i*1024+512,z:j*1024+512,name}
  }
  return
 }
 yield {...start(),name:'Mattupetty',initial:true}
 yield {x:74647.3,z:32418.4,name:'Pala Cathedral'}
 yield {x:74517.5,z:32042.3,name:'St Thomas High School, Palai'}
 yield {x:70670.8,z:35425.9,name:'Mar Sleeva Medicity'}
 yield {x:85358.2,z:34780.2,name:'Aruvithura St George’s'}
 yield {x:33753.5,z:-3010.6,name:'Edappally LuLu Mall'}
 yield {x:75542.1,z:31530.1,name:'Pala KSRTC terminal'}
 yield {x:58907.4,z:61494.1,name:'Changanassery'}
 yield {x:58933.6,z:44713.4,name:'Vimalagiri'}
 yield {x:38556.8,z:35484.9,name:'Cherthala'}
 yield {x:104789,z:165447,name:'Palayam'}
 yield {x:56974,z:48293.5,name:'Kottayam LuLu'}
 yield {x:77062,z:12059.2,name:'St Mary’s Forane Church'}
 yield {x:60564.9,z:60261.6,name:'Parel Basilica'}
 yield {x:104755.2,z:167235.1,name:'Thampanoor KSRTC'}
 yield {x:23794.4,z:-58672.3,name:'Thrissur Taluk Office'}
 yield {x:79651.9,z:30223.3,name:'St Joseph’s Block, Palai'}
 yield {x:23421.9,z:-18250.9,name:'Govt Muhammadan LP School'}
 yield {x:102039.3,z:167408,name:'Ananthapuri Hospital'}
 yield {x:37811.9,z:54633.3,name:'St Michael’s High School'}
 yield {x:103655.1,z:167511.9,name:'Fort High School'}
 yield {x:61049.9,z:64984.4,name:'Pushpagiri Dental Hospital'}
 yield {x:90346,z:52266.6,name:'Amal Jyothi Research Square'}
 yield {x:-68680,z:-209033.3,name:'Sunrise Eye Care'}
 yield {x:75916,z:128117,name:'B R Hospital'}
 yield {x:47946.4,z:76599.1,name:'MGM Karuvatta'}
 yield {x:99507,z:160848,name:'CET Computer Science'}
 yield {x:62341.9,z:-31501.6,name:'Athirappilly Falls'}
 yield {x:44226.4,z:61470,name:'Nedumudy Bridge west'}
 yield {x:44637.7,z:61676.9,name:'Nedumudy Bridge east'}
 for(const name of Object.keys(atlas.overview.districts).sort()){
  const t=atlas.overview.towns.find(([x,z])=>atlas.district(x,z)===name)
  if(!t)throw Error('Missing district '+name)
  yield {x:t[0],z:t[1],name}
 }
 for(const [name,lat,lon] of [['Vyttila',9.9676,76.3202],['Kuttanad AC Road',9.4457,76.4432],['Lakkidi',11.5121,76.0183],['Munnar',10.0889,77.0595]])
  yield {...xy(lat,lon),name}
}
await mkdir('baked',{recursive:true})
const out=await open('baked/scene.tmp','w')
const entries={},digest=createHash('sha256')
let offset=0,count=0,total=0,peak=0
try{
 for(const point of targets()){
  await atlas.around(point.x,point.z,values.all?1560:1820)
  const spawn=values.all?point:atlas.nearest(point.x,point.z,!!point.initial)
  if(!spawn)throw Error('Missing spawn '+point.name)
  let active=0
  for(const {key,i,j,band} of nearby(spawn.x,spawn.z,values.all?0:105)){
   if(entries[key])continue
   const list=atlas.cells.get(key)
   if(!band&&!list?.length&&!atlas.stops.has(key)&&!atlas.boundaries[key])continue
   const chunk=finish(band?buildTerrain(atlas,i*band.size,j*band.size,band):buildTile(atlas,i,j,list??[]))
   if(!chunk.parts.size)continue
   const {body,bytes,triangles}=await encodeChunk(key,chunk)
   if(bytes>128*1024*1024)throw Error('Oversized geometry '+key)
   entries[key]=[offset,body.length,bytes]
   await out.writeFile(body)
   digest.update(body)
   offset+=body.length;active+=bytes;total+=triangles;peak=Math.max(peak,bytes);count++
  }
  console.log(point.name,count,'chunks',Math.round(offset/1048576),'MiB packed',Math.round(active/1048576),'MiB new geometry')
 }
}finally{await out.close();await source.close();await infill?.close()}
const id=digest.digest('hex').slice(0,20)
await rename('baked/scene.tmp','public/kerala-'+id+'.pak')
await writeFile('baked/index.tmp',JSON.stringify({revision,id,entries}))
await rename('baked/index.tmp','baked/index.json')
console.log({id,count,triangles:total,bytes:offset,largestGeometryBytes:peak})
