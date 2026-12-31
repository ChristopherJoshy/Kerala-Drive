import test from 'node:test'
import assert from 'node:assert/strict'
import {Atlas,bridgeDeck,station,deckHeight,valiyazheekkal} from '../src/map.ts'
import {Barriers,contact,strike,driftAfterImpact} from '../src/contact.ts'
import {Driver} from '../src/drive.ts'
import {atmosphere,daylight,daySeconds,lunarDays,rayleighDepth} from '../src/daylight.ts'
import {bands,coveredRadius,paddy,parentGrid,terrainSample,tileDistance} from '../src/terrain.ts'
import {standingWater,traction,period} from '../src/surface.ts'
import {gameURL} from '../src/gameOrigin.ts'
import {Resolution} from '../src/resolution.ts'
import {readFile} from 'node:fs/promises'
import {existsSync} from 'node:fs'

test('native pixels survive slow frames at 30 FPS, and recover after sustained headroom',()=>{
 const quality=new Resolution()
 for(const fps of [120,45,35,30,29,30,23,37,30,30,30])assert.equal(quality.measure(fps),false)
 assert.equal(quality.scale,1)
 quality.measure(29);quality.measure(29)
 assert.equal(quality.scale,.9)
 for(let i=0;i<10;i++)quality.measure(19)
 assert.equal(quality.scale,.6)
 for(let i=0;i<16;i++)quality.measure(42)
 assert.equal(quality.scale,1)
})

test('parent ground survives an absent terrain tile and returns to full range on arrival',()=>{
 for(const band of bands.slice(0,3)){
  const {step,size,radius}=band,tiles=new Map()
  for(let i=-4;i<=3;i++)for(let j=-4;j<=3;j++)tiles.set(step+'_'+i+'_'+j,true)
  assert.equal(coveredRadius(12,-32,band,tiles),radius)
  tiles.delete(step+'_-1_0')
  assert.equal(coveredRadius(12,-32,band,tiles),Math.hypot(12,32))
  assert.equal(coveredRadius(-1,1,band,tiles),0)
  tiles.set(step+'_-1_0',true)
  assert.equal(coveredRadius(-1,1,band,tiles),radius)
 }
})

const original='../backend/data/relief.bin'
test('streamed heights agree with the offline raster on both sides of tile seams',{skip:!existsSync(original)},async()=>{
 const read=async path=>new Response(await readFile(path==='/relief.bin'?original:'public'+path))
 const full=new Atlas(read),local=new Atlas(read,true)
 for(const atlas of [full,local]){
  const grid=await atlas.raster(atlas===full?'/relief.bin':'/elevation/state.gz')
  atlas.left=grid[0]*256;atlas.top=grid[1]*256;atlas.width=grid[2];atlas.elevation=grid.subarray(4)
 }
 for(const [i,j] of [[6,16],[12,22],[14,24],[12,17],[8,6]]){
  const at=(u,v)=>{
   const lat=Math.atan(Math.sinh(Math.PI*(1-(local.top+j*512+.5+v)/524288)))
   const lon=(local.left+i*512+.5+u)*360/1048576-180
   return [(lon-76)*111330*Math.cos(lat),(10-lat*180/Math.PI)*110610]
  }
  await local.elevationsAround(...at(0,0),local.generation)
  for(const u of [-.25,.25,220.3])for(const v of [-.8,.8,60.07]){
   const pos=at(u,v)
   assert.ok(Math.abs(full.height(...pos)-local.height(...pos))<1e-7)
  }
 }
})

test('Rayleigh extinction deepens toward blue and through a longer horizon path',()=>{
 const high=atmosphere(1,0),low=atmosphere(0,0),hill=atmosphere(0,1800)
 assert.ok(rayleighDepth[2]>rayleighDepth[1]&&rayleighDepth[1]>rayleighDepth[0])
 assert.ok(low.red>low.green&&low.green>low.blue&&low.blue>0)
 assert.ok(high.blue>low.blue&&hill.blue>low.blue&&hill.density<low.density)
 assert.deepEqual(atmosphere(-.1,0),low)
})

test('split hosting keeps frontend assets on Vercel and streams game data from the VPS',()=>{
 const origin='https://game.example'
 for(const path of ['/world','/cover/s2-16-1_2.gz','/elevation.bin','/hospitals.json','/tiles/72_31','/infill/72_31','/baked/index.json','/baked/kerala-123.pak']){
  assert.equal(gameURL(path,origin),origin+path)
  assert.equal(gameURL(path,''),path)
 }
 for(const path of ['/','/assets/index.js','/gt.glb','/kerala.gz','/buildings/72_31.gz','/world.css','/imagery.json']){
  assert.equal(gameURL(path,origin),path)
 }
})

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b)
const road=(id,path)=>['r',9.4,5,'',id,path]
test('a skew junction follows the highway grade across the whole side road',()=>{
 const a=new Atlas()
 a.height=(x,z)=>4+x*.04+z*.02
 const main=['r',9.4,1,'Highway',1,[-40,0,40,0]]
 const branch=['r',9.4,1,'Link',2,[0,0,18,24]]
 a.index(branch);a.index(main)
 for(const x of [-2,0,2,4]){
  near(a.junctionLevel(branch,.6,.8,x,3,4.2),4+x*.04)
  near(a.surface(x,3,4),4+x*.04)
 }
 near(a.junctionLevel(branch,.6,.8,9,12,4.6),4.6)
 const span=road(3,[-40,12,40,12])
 a.index(span)
 near(a.junctionLevel(branch,.6,.8,9,12,4.6),4.6)
})
test('a street stays driveable under a flyover and traffic stays on its own level',()=>{
 const a=new Atlas()
 a.height=()=>5
 a.index(road(1,[0,-250,0,250]))
 const street=road(2,[-49,0,49,0]);street[2]=1;a.index(street)
 const rail=new Barriers()
 const top=a.surface(0,0,12)
 assert.ok(top>11)
 rail.add(-4.7,-40,-4.7,40,.14,top)
 const blocked=(x,z,r,y)=>rail.hits(x,z,r,y)
 for(let i=-16;i<=16;i++){
  near(a.surface(i,1,5),5)
  assert.equal(a.road(i,1,5).s.road,street)
  assert.equal(contact({x:i,z:1,y:5,a:Math.PI/2},false,blocked,[]),false)
 }
 for(let z=-12;z<=12;z++)near(a.surface(2,z,top),top)
 assert.equal(blocked(-4.7,1,.25,top),true)
 const bus={x:1,z:0,y:top,a:0,id:'bus',velocity:8}
 near(strike({x:0,z:0,y:5,a:0,mode:'gt',speed:16,side:0},bus),0)
 near(bus.velocity,8)
})
test('no hidden collider when a long building wall straddles a widened road',()=>{
 const a=new Atlas()
 const street=road(2,[-40,0,40,0]);street[2]=1;a.index(street)
 const house=['b',4,[-5,-9,5,-9,5,9,-5,9]]
 a.index(house)
 assert.equal(a.clearOfRoad(house),false)
 assert.equal(a.blocked(0,0),false)
 const clear=['b',4,[10,6,17,6,17,15,10,15]]
 a.index(clear)
 assert.ok(a.clearOfRoad(clear)&&a.blocked(12,10))
})
test('water at sea level is lethal off the bridge, including after a fast entry',()=>{
 const a=new Atlas()
 a.height=()=>6
 a.index(['o',[[-50,-40,50,-40,50,40,-50,40]]])
 a.index(road(1,[0,-250,0,250]))
 assert.equal(a.immersion(4,0,13),undefined)
 assert.equal(a.immersion(5.6,0,13),undefined)
 near(a.immersion(6,0,13),0)
 near(a.immersion(0,0,6),0)
 assert.ok(terrainSample(a,0,0,4).y<0)
 const d=new Driver()
 d.speed=45;d.side=-2
 for(let i=0;i<45;i++)d.submerge()
 assert.ok(d.speed>0&&d.speed<12&&d.side<0&&d.side>-1)
 assert.ok(d.z<0&&d.z>-10)
})
test('daylight, night and lunar illumination repeat on their own clocks',()=>{
 const noon=daylight(.34*daySeconds),night=daylight(.84*daySeconds)
 near(noon.light,1);near(night.light,0)
 near(daylight(1.34*daySeconds).sun.y,noon.sun.y)
 near(daylight(lunarDays*daySeconds/2).phase,Math.PI)
 near(daylight(lunarDays*daySeconds).phase,0)
 assert.ok(daylight(14.84*daySeconds).moonlight>.98)
 assert.ok(daylight(.655*daySeconds).warm>.8)
})
test('deck elevation follows a bend across clipped pieces and reversed ways',()=>{
 const f=[0,0,80,50,130,1,0,0,0,30,0,30]
 const h=(x,z)=>3+z*.04
 const a=bridgeDeck(road(1,[0,0,30,0]),f,h)
 const b=bridgeDeck(road(1,[30,0,30,50]),f,h)
 const c=bridgeDeck(road(2,[80,50,30,50]),[0,0,80,50,130,-1,80,50,130],h)
 near(deckHeight(a,0,0),3)
 near(deckHeight(a,station(a,0,30),0),deckHeight(b,station(b,0,0),0))
 near(deckHeight(b,station(b,0,50),0),deckHeight(c,station(c,0,50),0))
 near(deckHeight(c,station(c,0,0),0),5)
 assert.ok(deckHeight(b,65,0)>6)
})
test('Valiyazheekkal central spans are level, with continuous approaches',()=>{
 const d=bridgeDeck(road(valiyazheekkal,[0,0,820,0]),[0,0,820,0,820,1,0,0,0],()=>2)
 for(let s=245;s<=575;s++)near(deckHeight(d,s,1),15)
 for(let s=0;s<820;s++)assert.ok(Math.abs(deckHeight(d,s+1,1)-deckHeight(d,s,1))<.07)
})
test('rear impact shares momentum, resolves overlap once, and respects mass',()=>{
 const driver=()=>({mode:'gt',x:0,z:0,a:0,speed:22,side:0})
 const p=driver(),car={id:'sedan',x:0,z:-4.2,a:0,velocity:10}
 near(strike(p,car),12)
 near(p.speed*1480+car.velocity*1500,22*1480+10*1500)
 assert.ok(p.speed>10&&car.velocity>10)
 near(strike(p,car),0)
 const truck={id:'bus',x:0,z:-8.2,a:0,velocity:10},q=driver()
 strike(q,truck)
 assert.ok(q.speed<p.speed&&truck.velocity<car.velocity)
})
test('sideswipe keeps longitudinal speed and displaces traffic sideways',()=>{
 const p={mode:'gt',x:0,z:0,a:0,speed:24,side:3}
 const car={id:'sedan',x:1.9,z:0,a:0,velocity:17}
 near(strike(p,car),3)
 near(p.speed,24)
 const x=car.x
 driftAfterImpact(car,.1)
 assert.ok(car.x>x)
 assert.equal(strike(p,{...car,x:12}),0)
})
test('tyres see continuous, origin-independent puddles, and mud increases drag',()=>{
 let wet=0
 for(let i=-100;i<100;i++){
  const depth=standingWater(i*.6,-22.5,1)
  near(depth,standingWater(i*.6+period,-22.5-period,1))
  near(standingWater(i,-22.5,0),0)
  if(depth>.5)wet++
 }
 assert.ok(wet>0&&wet<200)
 const road=traction(false,false,'',1,0),pool=traction(false,false,'',1,1),mud=traction(true,true,'i',1,1)
 assert.ok(road.grip>pool.grip&&pool.grip>mud.grip)
 assert.ok(road.drag<pool.drag&&pool.drag<mud.drag)
})
test('world-aligned parent interpolation matches the coarse mesh and its diagonal',()=>{
 const atlas={height:(x,z)=>100+.02*x*z,coverCode:()=>10}
 const parent=parentGrid(atlas,64)
 const a=terrainSample(atlas,-64,-64,64),b=terrainSample(atlas,0,0,64)
 near(parent(-64,-64).y,a.y)
 near(parent(-32,-32).y,(a.y+b.y)*.5)
 near(parent(-32,-32).tint.r,(a.tint.r+b.tint.r)*.5)
 near(tileDistance(-2,-1,-128,-128,128),0)
 near(tileDistance(-3,-4,0,0,128),5)
 assert.ok(paddy('i',900)&&paddy('a',8)&&!paddy('t',820))
})
