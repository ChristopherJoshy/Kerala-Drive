import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {gzipSync,gunzipSync} from 'node:zlib'
import {Atlas,inside,downhill,drivingWidth,spillLevel,coordinates,gpsPoint,xy} from '../src/map.ts'
import {Barriers} from '../src/contact.ts'
import {Satellite} from '../src/satellite.ts'
import {terrainSample} from '../src/terrain.ts'
import {buildTile} from '../src/worldGeometry.ts'
import {finish} from '../encode.mjs'
import {landmark} from '../src/landmarkFronts.ts'

test('map coordinate search round trips displayed pins and treats latitude as north',()=>{
 const p=xy(9.9676,76.3202)
 for(const text of ['9.9676, 76.3202',coordinates(p),'9.9676 76.3202'])assert.deepEqual(gpsPoint(text),p)
 for(const text of ['9, 181','91 76.1','123 456','Edappally','9.96 N 76.32 W','9.1,76,38'])assert.equal(gpsPoint(text),undefined)
})

test('aerial votes exclude concave courtyards, unknown cells and tied roofs',async()=>{
 const s=new Satellite(),height=new Uint8Array(1024**2).fill(10)
 const roof=new Uint8Array(1024**2).fill(4),canopy=new Uint8Array(1024**2).fill(255)
 for(let i=0;i<4;i++){roof[i]=1;roof[i*1024]=1}
 canopy[0]=0;canopy[1]=17
 const layers={'ob23-0_0':height,'roof-0_0':roof,'chm-0_0':canopy}
 const read=async path=>path==='/imagery.json'?Response.json(Object.keys(layers)):
  new Response(gzipSync(layers[path.slice(7,-3)]))
 await s.load(read);await s.around(read,0,0)
 assert.equal(s.canopy(2,2),0)
 assert.equal(s.canopy(6,2),17)
 assert.equal(s.canopy(10,2),undefined)
 assert.equal(s.building([0,0,16,0,16,4,4,4,4,16,0,16],inside).roof,1)
 assert.equal(s.building([0,0,16,0,16,16,0,16],inside).roof,4)
 assert.equal(s.building([4,0,12,0,12,8,4,8],inside).roof,0)
 assert.equal(s.building([0,0,4,0,4,4,0,4],inside).roof,0)
 const a=new Atlas()
 a.satellite=s
 const home=['b',5,[0,0,16,0,16,16,0,16],'house','flat','','#ff0000']
 // Metal door handles also share this batch. Inspect the roof plane.
 const roofSteel=()=>{
  const steel=finish(buildTile(a,0,0,[home])).parts.get('steel')
  if(!steel)return []
  const {position,color}=steel.attributes,level=a.foundation(home)+home[1]
  const vertices=[]
  for(let i=0;i<position.count;i++)if(Math.abs(position.getY(i)-level)<.001)
   vertices.push([color.getX(i),color.getY(i),color.getZ(i)])
  return vertices
 }
 const red=roofSteel()
 assert.ok(red.length>=4)
 for(const vertex of red)assert.deepEqual(vertex,[1,0,0])
 a.architecture.set(home,['concrete','',0,''])
 assert.deepEqual(roofSteel(),[])
})

test('foundations are level across sloping lots and independent of vertex order',()=>{
 const a=new Atlas()
 a.height=(x,z)=>8+x*.13+z*.04
 const ring=[0,0,12,0,12,16,0,16]
 const expected=a.foundation(['b',4,ring])
 assert.ok(expected>a.height(12,16))
 for(let k=2;k<ring.length;k+=2)
  assert.equal(a.foundation(['b',4,ring.slice(k).concat(ring.slice(0,k))]),expected)
 const parts=finish(buildTile(a,0,0,[['b',4,ring,'house','flat']])).parts
 const base=parts.get('detail')
 base.computeBoundingBox()
 assert.ok(base.boundingBox.min.y<a.height(0,0))
 assert.ok(base.boundingBox.max.y>=expected+3.99)
})

test('medium terrain keeps the graded water visible when the detailed mesh fades',()=>{
 const a=new Atlas()
 a.height=()=>104
 a.waterSurface=()=>82
 assert.ok(terrainSample(a,0,0,16).y<82)
 assert.ok(terrainSample(a,0,0,4).y<82)
})


test('surveyed dimensions override generated widths and single lanes do not get a centre stripe',()=>{
 assert.equal(drivingWidth(7,1,[5.2,2,0]),10.4)
 assert.equal(drivingWidth(7,1,[0,3,0]),19.5)
 const atlas=new Atlas()
 atlas.height=()=>7
 atlas.carriageways.set(77,[6.1,1,-1])
 const road=['r',6.1,1,'Main',77,[0,0,40,0]]
 atlas.index(road)
 const profile=finish(buildTile(atlas,0,0,[road])).parts.get('asphalt').attributes.roadProfile
 for(let k=0;k<profile.count;k++)assert.deepEqual([profile.getY(k),profile.getZ(k),profile.getW(k)],[0,0,0])
})

test('negative grid coordinates, NDVI, roof samples, cache eviction and explicit height precedence',async()=>{
 const s=new Satellite(),heights=new Uint8Array(1024*1024),grid=new Uint8Array(257*257*4)
 const record=['b',0,[-32,0,-8,0,-8,24,-32,24]]
 for(let i=0;i<grid.length;i+=4)grid.set([12,26,8,201],i)
 heights.fill(9)
 heights[3*1024+1019]=172
 const read=async path=>path==='/imagery.json'?Response.json(['ob23--1_0','s2-16--1_0']):new Response(gzipSync(path.includes('ob23')?heights:grid))
 await s.load(read)
 await s.around(read,-16,8)
 assert.equal(s.sample(-16,8).g,26/255)
 assert.ok(s.sample(-20,4).ndvi>.5)
 assert.equal(s.building(record[2],inside).height,4.5)
 const a=new Atlas()
 a.satellite=s
 assert.equal(a.buildingHeight(record,'',576),4.5)
 assert.equal(a.buildingHeight(['b',8.3,record[2]],'',576),8.3)
 await s.around(read,35000,10000)
 assert.equal(s.sample(-16,8),undefined)
 assert.equal(s.building(record[2],inside).height,0)
})

test('canopies keep the lane driveable and only supporting posts collide',()=>{
 const a=new Atlas()
 a.height=()=>5
 const roof=['b',4,[-8,-6,8,-6,8,6,-8,6],'roof']
 a.index(['r',6,1,'',44,[-24,0,24,0]])
 a.index(roof)
 assert.equal(a.clearOfRoad(roof),true)
 assert.ok(a.blocked(0,0)) // No tree or other house under the roof.
 assert.equal(a.blocked(0,0,true),false)
 const chunk=finish(buildTile(a,0,0,[roof]))
 const barriers=new Barriers(chunk.barriers)
 assert.ok(!chunk.parts.has('buildings'))
 assert.equal(barriers.hits(0,0,1,5),false)
 assert.equal(barriers.hits(8,6,.4,5),true)
 a.index(['b',4,[-6,7,6,7,6,13,-6,13],'house'])
 assert.equal(a.blocked(0,10,true),true)
})

test('Kottayam LuLu fronts the three contiguous forecourt edges and uses its approved heights',()=>{
 const a=new Atlas()
 const mall=['b',0,[56899.9,48297.6,56918.7,48268.5,56928.3,48253.7,56946.9,48224.9,56948.7,48226.1,57001.6,48259.8,57048.1,48289.4,57003.3,48361.4],'shop','','','','Lulu Hypermarket']
 assert.equal(landmark(mall).face,0)
 assert.equal(landmark(mall).end,3)
 assert.equal(a.buildingHeight(mall,'Mall',11200),14.2)
 assert.equal(a.buildingHeight(['b',0,[56948.7,48226.1,56954,48216,56963,48210],'parking'],'',1640),10.2)
 const garage=['b',0,[56948.7,48226.1,56954,48216,56963,48210],'parking']
 garage[1]=9
 assert.equal(a.buildingHeight(garage,'',1640),9)
})

test('the Parel plinth fits its driveway without deleting the basilica or changing its towers',async()=>{
 const a=new Atlas(async path=>new Response(await readFile('public'+path)))
 a.height=()=>18
 await a.loadParts()
 const [ring,parts]=a.assemblies.get('60564.9,60261.6')
 const church=['b',1,ring.slice(),'place_of_worship','','','','St Marys Basilica Church parel']
 const driveway=['r',3.9,32,'',1311417894,[60582.4,60282.4,60596.3,60270.5,60603.5,60269.1,60646.4,60277.0]]
 a.index(church);a.index(driveway)
 assert.equal(a.clearOfRoad(church),false)
 a.fitFrontage(church)
 assert.equal(a.clearOfRoad(church),true)
 assert.deepEqual(church[2],ring)
 assert.equal(a.parts(church).length,27)
 assert.equal(a.parts(church).filter((p,i)=>p!==parts[i]).length,1)
 assert.equal(a.blocked(60603.5,60269.1,true),false)
 assert.equal(a.blocked(60625,60250,true),true)
 const changed=ring.slice()
 changed[2]+=.1
 assert.equal(a.parts(['b',1,changed]),undefined)
 const mesh=finish(buildTile(a,59,58,[church]))
 const surface=mesh.parts.get('plaster')
 surface.computeBoundingBox()
 const height=Math.max(...parts.flatMap(p=>p[6].flatMap(f=>f.filter((_,i)=>i%3===2))))
 assert.ok(height>=30)
 assert.ok(Math.abs(surface.boundingBox.max.y-a.foundation(church)-height)<.001)
})

test('a measured upper floor can bridge a driveway without a wall across the lane',()=>{
 const a=new Atlas()
 const ring=[0,0,14,0,14,14,0,14]
 const house=['b',7,ring]
 const part=(x,X,base,h)=>{
  const rim=[x,0,h,X,0,h,X,14,h,x,14,h]
  return [base,'#ffffff','','','',rim,[rim]]
 }
 a.assemblies.set('0,0',[ring,[part(0,4,0,3.5),part(10,14,0,3.5),part(0,14,3.5,7)]])
 a.index(house)
 a.index(['r',4,32,'Access',1,[7,-20,7,30]])
 assert.equal(a.clearOfRoad(house),true)
 assert.equal(a.blocked(7,5,true),false)
 assert.equal(a.blocked(7,5),true)
 assert.equal(a.blocked(12,5,true),true)
})

test('mapped transport shelters are open underneath and use the actual stop footprint',()=>{
 const a=new Atlas()
 a.height=()=>8
 const shelter=['b',0,[104801.5,167262.1,104801.7,167259.1,104811,167259.9,104810.8,167262.7],'shelter']
 a.index(shelter)
 const mesh=finish(buildTile(a,102,163,[shelter]))
 assert.ok(mesh.parts.has('steel')&&mesh.parts.has('plaster'))
 assert.ok(!mesh.parts.has('buildings'))
 assert.equal(a.blocked(104805,167261,true),false)
 assert.equal(a.buildingHeight(shelter,'Bus stand',28),3.05)
 const posts=new Barriers(mesh.barriers)
 assert.equal(posts.hits(104805,167261,.4,8),false)
 assert.equal(posts.hits(104801.5,167262.1,.4,8),true)
})

test('surveyed parts have finite vertices and unique parent keys',async()=>{
 const records=JSON.parse(gunzipSync(await readFile('public/parts.gz')))
 const keyed=new Set()
 for(const [ring,items] of records){
  const id=ring[0]+','+ring[1]
  assert.ok(!keyed.has(id))
  keyed.add(id)
  for(const [base,,,,,rim,planes] of items){
   assert.ok(planes.length)
   for(const vertices of [rim,...planes]){
    assert.ok(vertices.length>=9&&vertices.length%3===0)
    assert.ok(vertices.every((v,k)=>Number.isFinite(v)&&(k%3!==2||v>=base)))
   }
  }
 }
 assert.ok(keyed.size>=57)
})

test('photographic elevations target individual mapped footprints',()=>{
 const house=['b',0,[58918.1,44690.3,58939,44690,58939,44741,58918,44741],'church']
 assert.equal(landmark(house).kind,'vimalagiri')
 assert.equal(landmark(['b',0,house[2].map(v=>v+60),'church']),undefined)
 const a=new Atlas()
 a.height=()=>20
 const parts=finish(buildTile(a,57,43,[house])).parts
 assert.ok(parts.has('plaster')&&parts.has('glazing')&&parts.has('steel'))
 const steel=parts.get('steel')
 steel.computeBoundingBox()
 assert.ok(steel.boundingBox.max.y>48)
})

test('every linked real-world reference has a local thumbnail and attribution',async()=>{
 const entries=Object.entries(JSON.parse(await readFile('public/places/index.json','utf8')))
 const sites=new Set(JSON.parse(gunzipSync(await readFile('public/landmarks.gz'))).map(([x,z])=>x+','+z))
 const unique=new Set()
 for(const [xy,[id,title,author,license,url]] of entries){
  const [x,z]=xy.split(',').map(Number)
  assert.ok(sites.has(x+','+z),xy)
  assert.ok(title&&author&&license&&url.startsWith('https://'),title)
  if(unique.has(id))continue
  const data=await readFile('public/places/'+id+'.jpg')
  assert.equal(data.readUInt16BE(0),0xffd8)
  unique.add(id)
 }
 assert.equal(entries.find(([key])=>key==='104829.6,167214.9')[1][0],94465103)
 const index=new Map(entries)
 const reviewed=JSON.parse(await readFile('../backend/tools/photographed_sites.json','utf8'))
 for(const [x,z,,,title] of reviewed)assert.equal(index.get(x.toFixed(1)+','+z.toFixed(1))?.[1],title)
 assert.ok(unique.size>=703)
})

test('rural ghat banks are not paved or generated as isolated rock panels',()=>{
 const a=new Atlas()
 a.height=(_x,z)=>500+z*.7
 a.landuse=()=>'u'
 a.coverCode=()=>10
 const road=['r',9.4,1,'Ghat',12,[0,0,64,0]]
 a.index(road)
 assert.equal(terrainSample(a,30,7,4).paved,0)
 assert.ok(a.surface(30,9)>500&&a.surface(30,9)<a.height(30,9))
 assert.ok(!finish(buildTile(a,0,0,[road])).parts.has('rock'))
})

test('a spillway is cut into river polygons, follows downhill even on a reversed way and meets both pools',()=>{
 const a=new Atlas()
 a.height=(x)=>100-x*.2
 const upper=['w',[[-175,-10,-98,-10,-98,10,-175,10]]]
 const lower=['w',[[-98,-10,45,-10,45,10,-98,10]]]
 a.index(upper);a.index(lower)
 a.index(['s',6,[35,0,-35,0]])
 a.falls=[[0,0,'Test',18]]
 assert.equal(downhill(a,0,0).dx,1)
 const flow=a.spillway(lower)
 assert.equal(spillLevel(flow,flow.run),a.waterLevel(lower))
 assert.equal(spillLevel(flow,-96),a.waterLevel(upper))
 for(const step of [4,16]){
  for(let x=-step;x<2*step;x+=.5){
   const u=Math.floor(x/step)*step,w=(x-u)/step
   const y=terrainSample(a,u,0,step).y*(1-w)+terrainSample(a,u+step,0,step).y*w
   assert.ok(y<a.waterSurface(x,0))
  }
 }
 const foam=finish(buildTile(a,0,0,[lower])).parts.get('cascade')
 assert.ok(foam)
 const v=foam.attributes.position
 for(let i=0;i<v.count;i++){
  const x=v.getX(i),z=v.getZ(i)
  assert.ok(Math.abs(z)<=10)
  assert.ok(Math.abs(v.getY(i)-spillLevel(flow,x))<1e-4)
 }
 const dry=new Atlas()
 dry.falls=[[0,0,'Test',18]]
 assert.equal(finish(buildTile(dry,0,0,[])).parts.size,0)
})
