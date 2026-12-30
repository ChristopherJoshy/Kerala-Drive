import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {Atlas,start} from '../src/map.ts'
import {RoadGraph} from '../src/roadGraph.ts'
import {DriveRoute,Navigation} from '../src/navigation.ts'
import {discoveries,placeKey,TravelBook} from '../src/discoveries.ts'

function graph(vertices,edges){
 const n=vertices.length,m=edges.length,bytes=new ArrayBuffer(20+n*8+m*13)
 new Uint32Array(bytes,0,4).set([1,n,m,0])
 new Int32Array(bytes,16,2*n).set(vertices.flat().map(v=>v*10))
 new Uint32Array(bytes,16+8*n,2*m).set([...edges.map(e=>e[0]),...edges.map(e=>e[1])])
 new Uint8Array(bytes,20+8*n+12*m).set(edges.map(e=>10+(e[2]??0)))
 return new RoadGraph(bytes)
}
test('road direction applies to partial links and crossings do not join bridge decks',()=>{
 const roads=graph([[0,0],[100,0],[100,50],[0,50],[50,-80],[50,80]],
  [[0,1,128],[1,2],[2,3],[3,0],[4,5,64]])
 const a={x:10,z:0},b={x:90,z:0},over={x:50,z:70}
 assert.deepEqual(roads.route(a,b),[[10,0],[90,0]])
 assert.deepEqual(roads.route(b,a),[[90,0],[100,0],[100,50],[0,50],[0,0],[10,0]])
 assert.equal(roads.route(a,over),undefined)
 assert.deepEqual(roads.route({x:50,z:0},over,true),[[50,0],[50,70]])
 assert.equal(roads.route({x:50,z:0},over,false),undefined)
 assert.equal(roads.route(a,{x:10000,z:10}),undefined)
 assert.throws(()=>new RoadGraph(new ArrayBuffer(16)))
})
test('guidance uses distance along the road and correct left, right and turnaround cues',()=>{
 const route=new DriveRoute([[0,0],[0,-60],[100,-60],[100,-90]])
 assert.equal(route.length,190)
 assert.deepEqual(route.point(73),{x:13,z:-60})
 const start=route.locate({x:4,z:-20,a:0})
 assert.equal(start.gap,4)
 assert.equal(start.distance,40)
 assert.equal(start.angle,Math.PI/2)
 assert.equal(route.locate({x:0,z:-30,a:Math.PI}).angle,Math.PI)
 assert.equal(route.locate({x:12,z:-60,a:Math.PI/2}).angle,-Math.PI/2)
 assert.equal(route.locate({x:100,z:-90,a:0}).remaining,0)
})
test('a delayed route cannot overwrite the next pin or a cancellation',async()=>{
 const nav=new Navigation(),a={x:0,z:0,name:'A'},b={x:10,z:0,name:'B'}
 const requests=[]
 nav.preview=()=>new Promise(resolve=>requests.push(resolve))
 nav.set(a,b);nav.set(b,a)
 requests[0](new DriveRoute([[0,0],[10,0]]))
 await Promise.resolve()
 assert.equal(nav.route,undefined)
 nav.set(a)
 requests[1](new DriveRoute([[10,0],[0,0]]))
 await Promise.resolve()
 assert.equal(nav.route,undefined)
 assert.equal(nav.loading,false)
})
test('landmarks use local credited photos and actual district boundaries, with saved progress',t=>{
 const atlas=new Atlas()
 atlas.overview=JSON.parse(gunzipSync(readFileSync('public/kerala.gz')))
 const photos=JSON.parse(readFileSync('public/places/index.json'))
 assert.equal(new Set(discoveries.map(placeKey)).size,45)
 assert.equal(new Set(discoveries.map(s=>s.district)).size,14)
 const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
 t.after(()=>original?Object.defineProperty(globalThis,'localStorage',original):delete globalThis.localStorage)
 let saved
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:()=>saved,setItem:(_,v)=>saved=v}})
 const book=new TravelBook()
 for(const site of discoveries){
  assert.equal(atlas.district(site.x,site.z),site.district)
  const [id,,credit,,license]=photos[placeKey(site)]
  assert.ok(credit&&license.startsWith('https://creativecommons.org/licenses/'))
  assert.ok(existsSync('public/places/'+id+'.jpg'))
  assert.equal(book.visit(site),site)
  assert.equal(book.visit(site),undefined)
 }
 assert.deepEqual(new TravelBook().visited,book.visited)
})
test('the compiled Kerala graph reaches every landmark from the starting road',()=>{
 const g=new RoadGraph(gunzipSync(readFileSync('public/navigation.gz')).buffer)
 for(const site of discoveries){
  const path=g.route(start(),site)
  assert.ok(path?.length>1,site.name)
  const [x,z]=path.at(-1)
  assert.ok(Math.hypot(site.x-x,site.z-z)<225,site.name)
  for(let i=1;i<path.length;i++){
   const gap=Math.hypot(path[i][0]-path[i-1][0],path[i][1]-path[i-1][1])
   assert.ok(gap>0&&gap<2500,site.name)
  }
 }
})
