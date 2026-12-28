import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {gunzipSync,gzipSync} from 'node:zlib'
import {Atlas,buildingKind,directoryLink,findSites,start} from '../src/map.ts'
import {Satellite} from '../src/satellite.ts'
import {finish} from '../encode.mjs'
import {grove} from '../src/grove.ts'
import {landmark} from '../src/landmarkFronts.ts'
import {buildTile} from '../src/worldGeometry.ts'

test('official codes are unique statewide, with district coverage and UDISE aliases',async()=>{
 const all=JSON.parse(gunzipSync(await readFile('public/landmarks.gz')))
 const schools=all.filter(s=>s[4]==='School'&&s[7])
 assert.ok(schools.length>=12692)
 assert.equal(new Set(schools.map(s=>s[7])).size,schools.length)
 assert.equal(new Set(schools.map(s=>s[6])).size,14)
 assert.ok(all.filter(s=>s[7]?.startsWith('sha-')).length>=400)
 for(const s of all)if(s[7])assert.ok(directoryLink(s[7]),s[7])
 const sites=new Map([['all',all]])
 // Two mapped wings share this name. The official entry carries the
 // hospital directory and photograph even if a second wing is closer.
 assert.equal(findSites(sites,'General Hospital, Kottayam',start())[0][7],'sha-public')
 const [school]=findSites(sites,'31085',start())
 assert.equal(school[2],'St. Thomas High School Pala')
 assert.equal(findSites(sites,'32101000214',start())[0],school)
 assert.equal(findSites(sites,'31085 school',start())[0],school)
 assert.equal(directoryLink(school[7]).url,'https://maps.kite.kerala.gov.in/ui/map/school/31085')
 for(const source of ['12345/path','Q0','sha-unknown','http://example.org'])assert.equal(directoryLink(source),undefined)
})

test('directory pins cannot add a guessed building or relabel a home or another school',()=>{
 const a=new Atlas()
 a.height=()=>10
 a.buildingProfile=()=>({height:5})
 const house=(x,kind,name)=>['b',0,[x,1,x+12,1,x+12,11,x,11],kind,'','','',name]
 const structures=[house(0,'house'),house(22,'school','Another School'),house(44,''),house(66,'school')]
 for(const h of structures)a.index(h)
 a.cells.set('0_0',structures)
 a.sites.set('0_0',[6,28,50,72,140].map(x=>[x,6,'School '+x,'','School','','Kottayam','31085',true]))
 a.attachSites('0_0')
 assert.equal(structures.length,4)
 assert.deepEqual(structures.map(h=>a.buildingSites.get(h)?.[2]),[undefined,undefined,undefined,'School 72'])
})

test('campus ownership excludes neighbouring houses, inner holes and crossing footprints',()=>{
 const a=new Atlas()
 const rect=(x,z,w,h)=>[x,z,x+w,z,x+w,z+h,x,z+h]
 a.campuses={'0_0':[['college',0,0,100,100,rect(0,0,100,100),[rect(50,50,20,20)]]]}
 const wings=[['b',0,rect(5,5,20,20)],['b',0,rect(5,35,20,20),'house'],
  ['b',0,rect(42,42,35,35)],['b',0,rect(55,55,10,10)],['b',0,rect(95,10,10,10)]]
 const tile=a.tileFeatures('0_0',wings)
 assert.deepEqual(tile.map(h=>buildingKind(h)),['College','','','',''])
 a.plots={'0_0':[['pitch',100,10,160,80,rect(100,10,60,70),[]]]}
 assert.equal(a.acceptHouse(['b',0,rect(94,21,8,12)]),false)
 assert.equal(a.acceptHouse(['b',0,rect(55,21,8,12)]),true)
})

test('an isolated 4 m canopy peak survives sparse scattering on both detail levels',async()=>{
 const s=new Satellite(),grid=new Uint8Array(1024**2)
 grid[11*1024+4]=16
 grid[2*1024+2]=255
 const read=async p=>p==='/imagery.json'?Response.json(['chm--1_0']):new Response(gzipSync(grid))
 await s.load(read);await s.around(read,-4096,0)
 assert.deepEqual(s.crowns(-4096,0),[{x:-4078,z:46,height:16,relief:128}])
 const a={satellite:s,road:()=>({edge:9}),water:()=>false,landuse:()=>'u',blocked:()=>false,
  height:()=>3,surface:()=>3,at:()=>({roads:[]})}
 for(const low of [false,true])for(const detail of [false,true]){
  const trees=finish(grove(a,-4096,0,detail,low)).children.filter(m=>m.geometry.userData.kind==='palm')
  assert.equal(trees.length,1)
  const m=trees[0].userData.source.matrices[0].elements
  assert.equal(m[12],18);assert.equal(m[14],46)
 }
})

test('Mar Sleeva entrance meets the lower drop-off despite the uphill wings',()=>{
 const a=new Atlas()
 a.height=x=>39+Math.max(0,70708-x)*.14
 const h=['b',22.4,[70618.8,35381.9,70651.8,35390.5,70661.8,35352.2,70695.2,35360.9,
  70688.8,35385.5,70695,35387.1,70709.2,35421,70708.4,35429.2,70715.7,35435.7],'hospital']
 assert.equal(a.foundation(h),39.23)
 assert.equal(a.buildingHeight(h,'Hospital',1800),22.4)
})

test('Palai school, Medicity and Aruvithura exteriors are confined to the photographed walls',()=>{
 const a=new Atlas()
 a.height=()=>7
 for(const [x,z,kind,use,w,h,wall] of [
  [74500.5,32035.5,'palai-school','school',9,10.5,4],
  [70618.8,35381.9,'sleeva','hospital',8,22.4,6],
  [85338.5,34772.7,'aruvithura','church',8,11.5,2]
 ]){
  const ring=[x,z]
  for(let i=1;i<=wall;i++)ring.push(x,z+i*3)
  ring.push(x+w,z+wall*3,x+w,z)
  const house=['b',h,ring,use]
  assert.equal(landmark(house).kind,kind)
  assert.equal(landmark(house).face,wall)
  const {parts}=finish(buildTile(a,Math.floor(x/1024),Math.floor(z/1024),[house]))
  for(const material of ['plaster','glazing','steel']){
   const geo=parts.get(material)
   assert.ok(geo?.attributes.position.array.every(Number.isFinite),kind+' '+material)
  }
 }
})
