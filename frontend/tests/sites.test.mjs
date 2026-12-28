import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import {Atlas,findSites,start} from '../src/map.ts'

test('punctuated operator initials match and query punctuation is literal',()=>{
 const sites=new Map([['tile',[[0,0,'K.S.R.T.C. Pala','','Bus stand','','Kottayam']]]])
 assert.equal(findSites(sites,'ksrtc pala',start()).length,1)
 assert.equal(findSites(sites,'[(',start()).length,0)
})

test('satellite infill cannot cross or surround a smaller mapped building',()=>{
 const a=new Atlas()
 a.height=()=>4
 a.water=()=>false
 a.landuse=()=>undefined
 a.index(['b',4,[1,2,5,2,5,12,1,12]])
 assert.equal(a.acceptHouse(['b',0,[-2,4,20,4,20,8,-2,8]]),false)
 assert.equal(a.acceptHouse(['b',0,[-2,-1,20,-1,20,15,-2,15]]),false)
 assert.equal(a.acceptHouse(['b',0,[7,4,20,4,20,8,7,8]]),true)
})

test('statewide landmark queries distinguish Pala from Palakkad and accept Malayalam',async()=>{
 const all=JSON.parse(gunzipSync(await readFile('public/landmarks.gz')))
 const sites=new Map([['test',all]])
 for(const kind of ['Church','Hospital','College','School','Petrol pump','Bus stand','Garage','Bank','Shop','Bakery','Pharmacy','Clinic','Government office']){
  assert.equal(new Set(all.filter(s=>s[4]===kind).map(s=>s[6])).size,14,kind)
 }
 for(const [q,name] of [['Pala bakery','Polson Bakery Pala'],['Pala church','St. Thomas Cathedral'],['ksrtc pala','KSRTC Bus Station Pala'],
   ['pala college','St. Thomas College, Pala'],['Lulu mall kochi','LuLu International Shopping Mall, Kochi'],
   ['പാലാ കുരിശുപള്ളി','Pala Kurisupally']]){
  assert.ok(findSites(sites,q,start()).some(s=>s[2]===name),q)
 }
})

test('street widening clips a church without a phantom wall in the carriageway',()=>{
 const a=new Atlas()
 a.height=()=>4
 const building=['b',8,[2,0,18,0,18,20,2,20],'church','','','','Chapel']
 a.index(['r',9.4,1,'Main',1,[0,-10,0,36]])
 a.index(building)
 assert.equal(a.clearOfRoad(building),false)
 a.fitFrontage(building)
 assert.equal(a.clearOfRoad(building),true)
 assert.ok(!a.blocked(4,7)&&a.blocked(9,7))
})
