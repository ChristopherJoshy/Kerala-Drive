import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'
import {Atlas} from '../src/map.ts'
import {buildTile} from '../src/worldGeometry.ts'
import {finish} from '../encode.mjs'

test('the survey supplement uses exact rings and leaves genuine bus lanes intact',async()=>{
 const atlas=new Atlas(async p=>new Response(await readFile('public'+p)))
 await Promise.all([atlas.loadComplexes(),atlas.buildingSurveys()])
 const way=id=>['r',4,0,'',id,[0,10,30,10]]
 const roads=atlas.tileFeatures('0_0',[240844546,617835676,1419370387,1420414240,800009176,802309513].map(way))
 assert.deepEqual(roads.filter(f=>f[0]==='r').map(f=>f[4]),[800009176,802309513])
 const rows=JSON.parse(gunzipSync(await readFile('public/architecture.gz')))
 const [ring,,,,,,,survey]=rows.find(row=>row[7]?.measured&&row[7].height===52.4)
 assert.ok(survey.measured)
 const raw=['b',172,ring],adjacent=['b',12,[...ring.slice(0,2),1,2,3,4]]
 atlas.tileFeatures('0_0',[raw,adjacent])
 assert.equal(raw[1],52.4)
 assert.equal(adjacent[1],12)
 assert.equal(atlas.architecture.get(adjacent),undefined)
 assert.ok(rows.some(row=>row[7]?.shape==='hipped'))
})

test('surveyed slope faces east and the measured height includes the roof',()=>{
 const atlas=new Atlas()
 atlas.height=()=>5
 const house=['b',7,[100,100,112,100,112,110,100,110],'house','skillion','','#ff0000']
 atlas.architecture.set(house,['tiles','',1.5,'',null,null,{measured:true,azimuth:90}])
 const {parts}=finish(buildTile(atlas,0,0,[house]))
 const {position,color}=parts.get('roof').attributes
 let n=0
 for(let i=0;i<position.count;i++){
  // Ignore the separate front porch canopy below the main roof.
  if(position.getY(i)<10||color.getX(i)!==1||color.getY(i)!==0)continue
  const expected=atlas.foundation(house)+7-(position.getX(i)-100)*1.5/12
  assert.ok(Math.abs(position.getY(i)-expected)<.001)
  n++
 }
 assert.equal(n,4)
})
