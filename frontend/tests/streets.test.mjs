import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Atlas} from '../src/map.ts'
import {Barriers} from '../src/contact.ts'
import {buildTile} from '../src/worldGeometry.ts'
import {landmarkFront} from '../src/landmarkFronts.ts'
import {finish} from '../encode.mjs'

test('street businesses keep the actual order of their pins for either wall winding',()=>{
 for(const reverse of [true,false]){
  const a=new Atlas()
  a.height=()=>2
  const path=reverse?[10,21,26,21,26,11,10,11]:[10,11,26,11,26,21,10,21]
  const h=['b',6.5,path,'retail']
  a.index(h)
  a.index(['r',6,0,'Market street',1,[0,3,46,3]])
  a.sites.set('0_0',[[22,13,'PJJ','','Grocery'],[14,15,'Book house','','Bookshop'],
    [22,16,'PJJ Super Market','','Supermarket'],[30,16,'Outside','','Clinic']])
  a.attachTenants('0_0')
  const {dx,side,z,tenants,depth}=a.storefront(h)
  assert.equal(z,11)
  assert.equal(dx*side,-1)
  assert.equal(tenants.length,2)
  assert.equal(tenants[dx>0?1:0][2],'PJJ Super Market')
  assert.ok(depth>1)
  a.height=(_x,z)=>z>18?5:2
  assert.equal(a.foundation(h),2.17)
  const {parts}=finish(buildTile(a,0,0,[h]))
  for(const k of ['steel','glazing','plaster'])assert.ok(parts.get(k).attributes.position.count>0)
 }
})

test('a shop pin cannot create a building, fill a court or rebrand a home, mall or school',()=>{
 for(const use of ['house','residential','mall','school','hospital','garage','roof','commercial']){
  const a=new Atlas()
  const h=['b',5,[4,11,26,11,26,32,4,32],use]
  if(use==='commercial')h[8]=[[6,14,18,14,18,21,6,21]]
  a.index(h)
  a.index(['r',6,0,'Market street',1,[0,3,46,3]])
  a.cells.set('0_0',[h])
  a.sites.set('0_0',[[10,15,'Guest','','Shop'],[1,22,'Medical','','Clinic']])
  a.attachSites('0_0')
  a.attachTenants('0_0')
  assert.equal(a.storefront(h),undefined)
  assert.equal(a.cells.get('0_0').length,1)
 }
})

test('compound walls share road, gate and height clearances with collision at nonzero origins',()=>{
 const a=new Atlas()
 a.height=x=>4+(x-1024)/20
 a.index(['r',8,0,'Crossing',1,[1044,0,1044,80]])
 a.boundaries['1_0']=[['plaster',1.6,[1024,25,1060,25]],['rail',1.2,[1065,25,1080,25]]]
 const {parts,barriers}=finish(buildTile(a,1,0,[]))
 const solids=new Barriers(barriers)
 assert.ok(parts.has('plaster')&&parts.has('steel'))
 for(const x of [1026,1058,1071])assert.ok(solids.hits(x,25,.6,a.height(x)))
 for(const x of [1040,1044,1048,1062.5])assert.ok(!solids.hits(x,25,.96,a.height(x)))
 assert.ok(!solids.hits(1026,25,.6,10))
 for(const part of parts.values()){
  part.computeBoundingBox()
  assert.ok(part.boundingBox.min.x>-.3&&part.boundingBox.max.x<57)
 }
})

test('statewide wall cells have a single valid line owner and bounded dimensions',async()=>{
 const a=new Atlas(async path=>new Response(await readFile('public'+path)))
 await a.loadBoundaries()
 assert.ok(Object.keys(a.boundaries).length>=580)
 for(const [key,lines] of Object.entries(a.boundaries))for(const [kind,height,path] of lines){
  assert.equal(key,Math.floor(path[0]/1024)+'_'+Math.floor(path[1]/1024))
  assert.ok(['wood','stone','brick','plaster','rail'].includes(kind))
  assert.ok(height>=.1&&height<=16&&path.length%2===0&&path.length>=4&&path.every(Number.isFinite))
 }
})

test('photographed school, college and hospital fronts have finite openings and relief',()=>{
 for(const [kind,width,height] of [['fort-school',19,6.4],['dental',16,33],['research',13,31.7],['mgm',7.4,9.9],['sunrise',12.3,13],['br-hospital',23.5,10.5]]){
  const surfaces=[0,1,2,3].map(()=>({n:0,quad(...args){
   for(const p of args.slice(0,4))assert.ok(p.every(Number.isFinite))
   this.n++
  }}))
  landmarkFront(kind,(x,y,d)=>[x,y,d],width,0,height,...surfaces)
  assert.ok(surfaces[0].n>3&&surfaces[1].n>0&&surfaces[2].n>0,kind)
 }
})
