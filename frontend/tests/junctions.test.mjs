import test from 'node:test'
import assert from 'node:assert/strict'
import {Atlas} from '../src/map.ts'
import {buildTile} from '../src/worldGeometry.ts'
import {finish} from '../encode.mjs'
import {Barriers} from '../src/contact.ts'
import {terrainSample} from '../src/terrain.ts'

function layers(g,x,z){
 const p=g.attributes.position,indices=g.index.array,out=[]
 for(let k=0;k<indices.length;k+=3){
  const a=indices[k],b=indices[k+1],c=indices[k+2]
  const u=x-p.getX(a),v=z-p.getZ(a)
  const dx=p.getX(b)-p.getX(a),dz=p.getZ(b)-p.getZ(a)
  const ex=p.getX(c)-p.getX(a),ez=p.getZ(c)-p.getZ(a)
  const area=dx*ez-dz*ex
  if(Math.abs(area)<1e-8)continue
  const t=(u*ez-v*ex)/area,s=(dx*v-dz*u)/area
  if(t>=0&&s>=0&&s+t<=1)out.push(p.getY(a)*(1-s-t)+p.getY(b)*t+p.getY(c)*s)
 }
 return out
}

// Four samples per metre can miss a visible hairline when a cut vertex
// terminates partway along another triangle's edge. Check shared xyz.
function exposedEdges(g){
 const edges=new Map(),p=g.attributes.position,indices=g.index.array
 const key=i=>[p.getX(i),p.getY(i),p.getZ(i)].join(',')
 for(let j=0;j<indices.length;j+=3)for(let k=0;k<3;k++){
  const a=indices[j+k],b=indices[j+(k+1)%3]
  const id=[key(a),key(b)].sort().join('|')
  if(edges.has(id))edges.delete(id)
  else edges.set(id,{ends:[key(a),key(b)],x:(p.getX(a)+p.getX(b))*.5,z:(p.getZ(a)+p.getZ(b))*.5,
   length:Math.hypot(p.getX(a)-p.getX(b),p.getZ(a)-p.getZ(b))})
 }
 return edges.values()
}

test('skew T has one asphalt layer and opposing traffic signals entirely outside the lanes',()=>{
 const map=new Atlas()
 map.height=(x,z)=>4+.023*x+.01*z
 map.coastDistance=()=>100
 const roads=[['r',15,1,'Through',1,[-40,0,40,0]],['r',10,1,'Branch',2,[0,0,23,41]]]
 for(const road of roads)map.index(road)
 map.stops.set('0_0',[[0,0,'traffic_signals',''],[0,0,'crossing',''],[0,0,'crossing','']])
 const {parts,barriers}=finish(buildTile(map,0,0,roads))
 let poles=0
 for(let i=0;i<barriers.length;i+=Barriers.stride){
  const [x,z,,,r]=barriers.slice(i,i+5)
  if(r===.115)poles++
  assert.ok(map.road(x,z).edge>r)
 }
 assert.ok(poles>=1)
 for(let i=-16;i<16;i++)for(let j=-12;j<12;j++){
  const x=i+.117,z=j+.319
  if(map.road(x,z).edge>-.7)continue
  const surface=layers(parts.get('asphalt'),x,z)
  assert.equal(surface.length,1,'asphalt '+x+','+z)
  assert.ok(layers(parts.get('marking'),x,z).length<=1)
 }
})

test('High Court Junction signal posts leave both Banerji Road carriageways clear',()=>{
 // Localised road and signal coordinates from the Ernakulam district
 // start in cell 29_1. The two approaches share overlapping widths.
 const map=new Atlas()
 map.height=(x,z)=>4+x*.031+z*.014
 map.coastDistance=()=>100
 const paths=[
  [13,17,[44.3,91.6,52.8,84.5,55.4,82.9,66.3,76.5]],
  [13,17,[34.6,98,23.5,77.4]],
  [13,17,[77.7,77.2,68.4,82.6,62.6,87,59.8,90.4,58,92.5,54.3,98.9,51.2,104.9]],
  [13,1,[40.9,109.9,51.2,104.9]],
  [15.2,17,[44.3,91.6,51.2,104.9]],
  [13,17,[34.5,74.7,43.5,90.1,44.3,91.6]],
  [13,17,[51.2,104.9,52.4,107.2,73,147.2]],
  [18.8,1,[34.6,98,44.3,91.6]],
  [13,17,[66.5,159.9,41.7,111.4,40.9,109.9]],
  [13,17,[40.9,109.9,34.6,98]]
 ]
 const roads=paths.map(([w,f,p],i)=>['r',w,f,'',i+1,p])
 for(const road of roads)map.index(road)
 map.stops.set('0_0',[[52.4,107.2,'crossing',''],[59.8,90.4,'crossing',''],
  [55.4,82.9,'crossing',''],[43.5,90.1,'traffic_signals',''],[41.7,111.4,'traffic_signals','']])
 const {parts,barriers}=finish(buildTile(map,0,0,roads))
 assert.ok(barriers.length>=2*Barriers.stride)
 for(const {x,z,length} of exposedEdges(parts.get('asphalt'))){
  if(x<32||x>62||z<85||z>114||length<.25)continue
  assert.ok(map.road(x,z).edge>-.55,'open interior edge at '+x+','+z)
 }
 for(let i=0;i<barriers.length;i+=Barriers.stride)
  assert.ok(map.road(barriers[i],barriers[i+1]).edge>.5)
 for(let i=30;i<64;i++)for(let j=83;j<114;j++){
  const x=i+.113,z=j+.137
  if(map.road(x,z).edge>-.7)continue
  assert.equal(layers(parts.get('asphalt'),x,z).length,1,'asphalt '+x+','+z)
  assert.ok(layers(parts.get('marking'),x,z).length<=1)
 }
})

test('a footpath crossing leaves the continuous asphalt clear of gravel',()=>{
 const map=new Atlas()
 map.height=()=>3
 map.coastDistance=()=>100
 const roads=[['r',16,1,'Main',1,[-50,0,50,0]],['r',1.8,8,'Path',2,[0,-24,0,24]]]
 for(const road of roads)map.index(road)
 const {parts}=finish(buildTile(map,0,0,roads))
 assert.equal(layers(parts.get('gravel'),.14,.19).length,0)
 assert.equal(layers(parts.get('asphalt'),.14,.19).length,1)
 assert.ok(layers(parts.get('gravel'),.14,19.3).length>0)
})

test('a skew gravel path reaches the asphalt on both sides across a tile boundary',()=>{
 const map=new Atlas()
 map.height=()=>3
 map.coastDistance=()=>100
 const road=['r',16,1,'Main',1,[970,0,1070,0]]
 const path=['r',1.8,8,'Footpath',2,[1014,-22,1032,22]]
 map.index(road);map.index(path)
 // Only the path belongs to this cell. A neighbouring shoulder must
 // neither hide a gap nor substitute for the missing path surface.
 const gravel=finish(buildTile(map,1,0,[path])).parts.get('gravel')
 for(const side of [-1,1])for(const lateral of [-.52,.13,.57]){
  for(const depth of [7.96,8.04,8.61,9.87,10.4]){
   const z=side*depth,x=1023+z*18/44+lateral-1024
   assert.equal(layers(gravel,x,z).length,Number(depth>8),'gravel at '+x+','+z)
  }
 }
})

test('zebra paint stays centred on a taper and follows a crest inside the crossing',()=>{
 const map=new Atlas()
 map.height=x=>4.5-Math.abs(x-20)*.075
 map.coastDistance=()=>100
 const road=['r',11.6,1,'Ghat road',1,[0,0,20,0,40,0]]
 road.widths=new Map([[2,10.6],[4,8]])
 map.index(road)
 map.stops.set('0_0',[[20,0,'crossing','']])
 const {parts}=finish(buildTile(map,0,0,[road]))
 const p=parts.get('marking').attributes.position
 const edges=new Set()
 let crest=false
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),z=p.getZ(i)
  edges.add(z)
  if(x===20)crest=true
  assert.ok(map.road(x,z).edge<-.6)
  assert.ok(Math.abs(p.getY(i)-map.height(x)-.027)<.001)
 }
 assert.ok(crest)
 assert.ok(edges.size>=16)
 for(const z of edges)assert.ok(edges.has(-z))
})

test('bridge rails have closed sections above the footway with the carriageway clear',()=>{
 for(const flags of [5,21]){
  const map=new Atlas()
  map.height=()=>3
  map.coastDistance=()=>100
  const deck=['r',8,flags,'Bridge',2,[0,32,100,32]]
  map.index(deck)
  const {parts}=finish(buildTile(map,0,0,[deck]))
  const x=11.32,base=layers(parts.get('asphalt'),x,33)[0]
  for(const side of [-1,1]){
   const lip=32+side*(4+map.footway(deck)-.08)
   const levels=layers(parts.get('detail'),x,lip).map(y=>y-base)
   for(const h of flags===5?[.49,.6,.78,.89,1.07,1.18]:[1.02])
    assert.ok(levels.some(y=>Math.abs(y-h)<.001),'missing beam surface at '+h)
   assert.ok(layers(parts.get('detail'),x,32+side*3.95).every(y=>y<base))
  }
 }
})

test('Munnar – Top Station Highway culvert keeps the hillside stream off the graded road',()=>{
 // Cell 117_-11. The raw DEM at the north lip is 1632.48 m, roughly
 // two metres above the road grade. OSM splits the culvert at both lips.
 const map=new Atlas(),ox=117*1024,oz=-11*1024
 const road=['r',13,1,'Munnar - Top Station Highway',397318958,
  [120732.8,-10748.3,120739.9,-10751.3,120749.3,-10752.8,120760.2,-10751.6,120777.2,-10750.8]]
 const features=[road,
  ['s',2,[120743.5,-10776.6,120754.7,-10762.4,120755.5,-10758.1]],
  ['s',2,[120755.5,-10758.1,120757.7,-10745.9]],
  ['s',2,[120757.7,-10745.9,120758.7,-10740.4,120769.9,-10730.1]]]
 map.height=(x,z)=>1632.48-(z+10758.1)*.205-(x-120755.5)*.086
 map.elevations.set(road,[1632.18,1631.63,1630.75,1630.33,1630.33])
 map.coastDistance=()=>80000
 for(const f of features)map.index(f)
 const {parts}=finish(buildTile(map,117,-11,features))
 assert.ok(parts.has('cascade'))
 for(const kind of ['water','cascade']){
  const p=parts.get(kind)?.attributes.position
  for(let i=0;i<(p?.count??0);i++)assert.ok(map.road(p.getX(i)+ox,p.getZ(i)+oz).edge>1)
 }
 assert.equal(map.waterSurface(120756.6,-10752),undefined)
 assert.equal(map.immersion(120756.6,-10752),undefined)
 const bank=map.surface(120754.7,-10762.4,-Infinity)
 assert.equal(map.waterSurface(120754.7,-10762.4),bank-.12)
 const h=map.surface(120756.6,-10752)
 assert.ok(h>1630&&h<1631)
 assert.ok(Math.abs(terrainSample(map,120756.6,-10752,4).y-h)<.35)
})

test('V.U.P.S. Korandakkadu school hairpin has gravel joined to each exposed pavement lip',()=>{
 const map=new Atlas(),ox=117*1024,oz=-11*1024
 map.height=(x,z)=>1632.37-(x-120552.1)*.06-(z+10554.6)*.078
 map.coastDistance=()=>80000
 const roads=[
  ['r',13,1,'Munnar - Top Station Highway',397318958,[120539.2,-10536.5,120540.2,-10542.9,120542.3,-10548.6,120546.8,-10553.5,120552.1,-10554.6,120556.8,-10554,120563.6,-10549.7,120574.5,-10541.2]],
  ['r',7.8,0,'',288965510,[120506.6,-10596,120547.1,-10561.6,120552.1,-10554.6]],
  ['r',7.8,0,'',288965511,[120556.8,-10554,120567.4,-10559.4,120576.2,-10564.1,120581.1,-10569.7]]]
 for(const road of roads)map.index(road)
 const {parts}=finish(buildTile(map,117,-11,roads))
 const gravel=parts.get('gravel').attributes.position
 const lips=new Set()
 for(let i=0;i<gravel.count;i++)lips.add([gravel.getX(i),gravel.getY(i),gravel.getZ(i)].join(','))
 let checked=0
 for(const {x,z,length,ends} of exposedEdges(parts.get('asphalt'))){
  if(length<.02||Math.hypot(x+ox-120552,z+oz+10554)>15||map.road(x+ox,z+oz).edge<-.2)continue
  for(const key of ends)assert.ok(lips.has(key),'detached gravel at '+key)
  checked++
 }
 assert.ok(checked>6)
})

test('bridge parapets stop at a same-grade side road and keep clear of the building setback',()=>{
 const map=new Atlas()
 map.height=()=>3
 map.coastDistance=()=>100
 const deck=['r',6.5,5,'Nedumudy Bridge',288437993,[260,32,80,32]]
 const side=['r',9,1,'',3,[80,32,80,64]]
 const shop=['b',5,[122,36.1,137,36.1,137,48,122,48],'house']
 map.index(shop)
 assert.equal(map.clearOfRoad(shop),true)
 map.index(deck);map.index(side)
 assert.equal(map.clearOfRoad(shop),false)
 map.fitFrontage(shop)
 assert.ok(map.clearOfRoad(shop))
 assert.ok(Math.min(...shop[2].filter((_,i)=>i%2))>32+3.25+map.footway(deck))
 const {barriers}=finish(buildTile(map,0,0,[deck,side]))
 const blocked=new Barriers(barriers)
 assert.equal(blocked.hits(82,32+3.25+map.footway(deck),.4,3),false)
 assert.equal(blocked.hits(100,32+3.25+map.footway(deck),.4,3),true)
})
