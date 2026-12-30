import grids from './streetGrids.json' with {type:'json'}
import type {Atlas,Feature,Point} from './map.ts'

const coverage=new Set(grids.keys)
export const previewZoom=.045,detailZoom=.36

// World.pack stores each 75 m segment in the cell containing its start.
// Include the adjoining road width and use the same margin as terrain.
export function streetKeys(center:Point,width:number,height:number,zoom:number){
 if(zoom<previewZoom||!width||!height)return []
 const preview=zoom<=detailZoom,size=1024*(preview?grids.size:1)
 const dx=width/(2*zoom)+104,dz=height/(2*zoom)+104
 const cells:{key:string,range:number}[]=[]
 for(let i=Math.floor((center.x-dx)/size);i<=Math.floor((center.x+dx)/size);i++)
  for(let j=Math.floor((center.z-dz)/size);j<=Math.floor((center.z+dz)/size);j++){
   const grid=preview?i+'_'+j:Math.floor(i/grids.size)+'_'+Math.floor(j/grids.size)
   if(!coverage.has(grid))continue
   const key=preview?'/streets/'+grid+'.gz':'/tiles/'+i+'_'+j
   cells.push({key,range:((i+.5)*size-center.x)**2+((j+.5)*size-center.z)**2})
  }
 return cells.sort((a,b)=>a.range-b.range).map(c=>c.key)
}

export function decodeGrid(key:string,data:Int16Array){
 const [left,top]=key.split('_').map(n=>Number(n)*grids.size*1024)
 const paths:Record<string,Path2D>={}
 for(const name of grids.layers)paths[name]=new Path2D()
 for(let i=0;i<data.length;){
  const p=paths[grids.layers[data[i++]]],size=data[i++],end=i+size
  if(!p||size<4||size%2||end>data.length)throw Error('Invalid map grid '+key)
  let x=left+data[i++],z=top+data[i++]
  p.moveTo(x,z)
  while(i<end)p.lineTo(x+=data[i++],z+=data[i++])
 }
 return paths
}

type Tile=ReturnType<typeof decodeGrid>|Feature[]
export class StreetTiles{
 private cache=new Map<string,Tile>()
 private loading=new Set<string>()
 private wanted=new Set<string>()
 private queue:string[]=[]
 private changed?:()=>void
 get(atlas:Atlas,key:string){
  return (key.startsWith('/tiles/')?atlas.cells.get(key.slice(7)):undefined)??this.cache.get(key)
 }
 stop(){
  this.queue=[]
  this.wanted.clear()
  this.changed=undefined
 }
 load(atlas:Atlas,keys:string[],changed:()=>void){
  this.wanted=new Set(keys)
  this.changed=changed
  this.queue=keys.filter(key=>!this.loading.has(key)&&!this.get(atlas,key))
  // Preserve the last adjacent cells when panning. Never evict a visible
  // street, even when the viewport spans more cells than the cache budget.
  let grids=0,details=0
  for(const key of [...this.cache.keys()].reverse()){
   if(this.wanted.has(key))continue
   if(key.startsWith('/tiles/')?++details>24:++grids>4)this.cache.delete(key)
  }
  this.pump(atlas)
 }
 private pump(atlas:Atlas){
  while(this.queue.length&&this.loading.size<4){
   const key=this.queue.shift()!
   this.loading.add(key)
   this.read(atlas,key).then(tile=>{
    if(this.wanted.has(key)&&tile){
     this.cache.set(key,tile)
     this.changed?.()
    }
   }).catch(()=>{/* Keep the overview on failure. Retry on the next view change. */}).finally(()=>{
    this.loading.delete(key)
    this.pump(atlas)
   })
  }
 }
 private async read(atlas:Atlas,key:string){
  const r=await atlas.read(key,1000)
  if(!this.wanted.has(key))return
  if(key.startsWith('/tiles/')){
   if(r.status===404)return []
   if(r.ok)return atlas.tileFeatures(key.slice(7),await r.json())
  }else if(r.ok&&r.body){
   const raw=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
   return decodeGrid(key.slice(9,-3),new Int16Array(raw))
  }
 }
}
