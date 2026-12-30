import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {setImmediate} from 'node:timers/promises'
import {Atlas} from '../src/map.ts'
import {discoveries} from '../src/discoveries.ts'
import {streetKeys,StreetTiles,decodeGrid} from '../src/mapStreets.ts'
import grids from '../src/streetGrids.json' with {type:'json'}

test('wide and negative-coordinate maps cover both edges and neighbouring way owners',()=>{
 const center={x:33280,z:-3584}
 const keys=streetKeys(center,7680,4320,.4)
 assert.equal(keys[0],'/tiles/32_-4')
 assert.ok(keys.length>80)
 for(const x of [-1,1])for(const z of [-1,1])
  assert.ok(keys.includes('/tiles/'+Math.floor((center.x+x*9600)/1024)+'_'+Math.floor((center.z+z*5400)/1024)))
 const edge=streetKeys({x:33280,z:-3584},900,900,1)
 assert.ok(edge.includes('/tiles/31_-4'))
 assert.ok(edge.includes('/tiles/33_-4'))
 assert.deepEqual(streetKeys(center,1920,1080,.003),[])
 for(const site of discoveries){
  const preview=streetKeys(site,1920,1080,.072)
  assert.ok(preview.length&&preview.length<=9&&preview.every(k=>k.startsWith('/streets/')),site.name)
 }
})

test('pan drops obsolete work, shares pending reads, and preserves all visible cells',async()=>{
 const reads=new Map()
 const atlas=new Atlas(key=>new Promise(resolve=>{
  assert.ok(!reads.has(key))
  reads.set(key,()=>resolve(new Response('[]')))
 }))
 const tiles=new StreetTiles(),keys=Array.from({length:100},(_,i)=>'/tiles/'+i+'_2')
 atlas.cells.set('0_2',[])
 let obsolete=0,current=0
 tiles.load(atlas,keys,()=>obsolete++)
 assert.deepEqual([...reads.keys()],keys.slice(1,5))
 const visible=keys.slice(4,95)
 tiles.load(atlas,visible,()=>current++)
 for(let i=1;i<95;i++){
  reads.get(keys[i])()
  await setImmediate()
 }
 assert.equal(obsolete,0)
 assert.equal(current,visible.length)
 assert.equal(reads.size,94)
 tiles.load(atlas,visible,()=>current++)
 for(const key of visible)assert.deepEqual(tiles.get(atlas,key),[])
 assert.equal(tiles.get(atlas,keys[1]),undefined)
 tiles.stop()
})

test('city grids preserve Kerala roads, restricted ways, lagoon water and island holes',t=>{
 class Path {
  count=0
  moveTo(x,z){this.count++;this.x=x;this.z=z}
  lineTo(x,z){this.x=x;this.z=z}
 }

 const previous=globalThis.Path2D
 globalThis.Path2D=Path
 t.after(()=>{if(previous)globalThis.Path2D=previous;else delete globalThis.Path2D})
 let roads=0,restricted=0
 for(const key of grids.keys){
  const {buffer,byteOffset,byteLength}=gunzipSync(readFileSync('public/streets/'+key+'.gz'))
  const grid=decodeGrid(key,new Int16Array(buffer,byteOffset,byteLength/2))
  roads+=grid.roads.count+grid.main.count+grid.tracks.count
  restricted+=grid.paths.count+grid.private.count
 }
 assert.ok(roads>630000&&restricted>28000)
 assert.throws(()=>decodeGrid('0_0',new Int16Array([20,4,1,2,3,4])))
 // Two coincident water polygons cover the Kochi channel. The small
 // island to its north belongs to an interior ring of another polygon.
 let px,pz,expected
 class Winding extends Path{
  winding=0
  moveTo(x,z){this.close();this.a=x;this.b=z;super.moveTo(x,z)}
  close(){if(this.count)this.lineTo(this.a,this.b)}
  lineTo(x,z){
   if((this.z>pz)!==(z>pz)&&px<this.x+(x-this.x)*(pz-this.z)/(z-this.z))
    this.winding+=z>this.z?1:-1
   super.lineTo(x,z)
  }
 }
 globalThis.Path2D=Winding
 const grid=gunzipSync(readFileSync('public/streets/1_-1.gz'))
 for([px,pz,expected] of [[27000,-3000,2],[30158,-13023,0]]){
  const water=decodeGrid('1_-1',new Int16Array(grid.buffer,grid.byteOffset,grid.byteLength/2)).water
  water.close()
  assert.equal(water.winding,expected)
 }
})
