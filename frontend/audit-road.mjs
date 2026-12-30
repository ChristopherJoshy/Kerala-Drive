// Local diagnostic. Exercise the actual driving grid and the generated triangles together.
import {Atlas, start, xy} from './src/map.ts'
import {buildTile} from './src/worldGeometry.ts'
import {terrainSample} from './src/terrain.ts'
import {finish} from './encode.mjs'
const map=new Atlas(path=>fetch((process.env.DRIVE_ORIGIN||'http://127.0.0.1:8081')+path),true)
await map.load()
const p=process.argv.length>3?xy(+process.argv[2],+process.argv[3]):start()
await map.around(p.x,p.z,1300)
const s=map.nearest(p.x,p.z),name=map.road(s.x,s.z).s.road[3]
const rows=[],roadIds=new Set()
const grid=(x,z)=>terrainSample(map,x,z,4).y
function terrain(x,z){
 const i=Math.floor(x/4)*4,j=Math.floor(z/4)*4,u=(x-i)/4,v=(z-j)/4
 return grid(i,j)*(1-Math.max(u,v))+grid(i+4,j+4)*Math.min(u,v)+Math.abs(u-v)*(u>v?grid(i+4,j):grid(i,j+4))
}
for(const [key,items] of map.cells){
 const ways=items.filter(r=>r[0]==='r'&&r[3]===name)
 if(!ways.length)continue
 const [i,j]=key.split('_').map(Number)
 const g=finish(buildTile(map,i,j,items.filter(f=>f[0]==='r'))).parts.get('asphalt')
 if(!g)continue
 const pos=g.attributes.position,index=g.index.array
 for(let k=0;k<index.length;k+=3){
  const ii=index.slice(k,k+3)
  let x=0,y=0,z=0
  for(const id of ii){x+=pos.getX(id)/3;y+=pos.getY(id)/3;z+=pos.getZ(id)/3}
  x+=i*1024;z+=j*1024
  const d=Math.hypot(x-s.x,z-s.z)
  if(d>550)continue
  const {s:seg,edge}=map.road(x,z,y)
  if(!seg||seg.road[3]!==name||edge>-.1)continue
  roadIds.add(seg.road[4])
  const dev=y-map.surface(x,z,y)
  rows.push({x,z,y,d,edge,dev,buried:terrain(x,z)-y,id:seg.road[4]})
 }
}
console.log(name,rows.length,'asphalt triangles',roadIds.size,'ways')
if(!rows.length)throw Error('No asphalt samples')
for(const key of ['dev','buried']){
 rows.sort((a,b)=>key==='dev'?Math.abs(b.dev)-Math.abs(a.dev):b.buried-a.buried)
 const count=rows.filter(r=>key==='dev'?Math.abs(r.dev)>.15:r.buried>0).length
 console.log(key,count,'outliers, worst sample',JSON.stringify(rows[0],(k,n)=>typeof n==='number'?+n.toFixed(3):n))
 if(count&&process.argv.length<=3)process.exitCode=1
}
