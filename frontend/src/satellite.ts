// The game projection is curved in longitude. All rasters are reprojected
// offline, so geometry, trees and buildings share one metre-based lookup.
type Read=(path:string)=>Promise<Response>
export class Satellite{
 private current=new Set<string>()
 private available=new Set<string>()
 private grids=new Map<string,Uint8Array>()
 async load(read:Read){
  const response=await read('/imagery.json')
  if(response.ok)this.available=new Set(await response.json())
 }
 async around(read:Read,x:number,z:number){
  const wanted=new Set<string>()
  for(const [prefix,size,reach] of [['s2-16-',4096,3200],['s2-64-',16384,16400],['ob23-',4096,2050],['roof-',4096,2050],['chm-',4096,2650]] as const){
   for(let i=Math.floor((x-reach)/size);i<=Math.floor((x+reach)/size);i++)
    for(let j=Math.floor((z-reach)/size);j<=Math.floor((z+reach)/size);j++){
     const name=prefix+i+'_'+j
     if(this.available.has(name))wanted.add(name)
    }
  }
  this.current=wanted
  for(const k of this.grids.keys())if(!wanted.has(k))this.grids.delete(k)
  await Promise.all(Array.from(wanted,async name=>{
   if(this.grids.has(name))return
   const r=await read('/cover/'+name+'.gz')
   if(!r.ok||!r.body)return
   const raw=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
   if(raw.byteLength!==(name.startsWith('s2-')?257**2*4:1024**2))throw Error('Invalid satellite grid '+name)
   if(this.current.has(name))this.grids.set(name,new Uint8Array(raw))
  }))
 }
 canopy(x:number,z:number){
  const i=Math.floor(x/4096),j=Math.floor(z/4096)
  const grid=this.grids.get('chm-'+i+'_'+j)
  if(!grid)return
  const height=grid[Math.floor((z-j*4096)/4)*1024+Math.floor((x-i*4096)/4)]
  return height===255?undefined:height
 }
 // The normal random scatter misses isolated roadside crowns in built-up
 // cells. Reserve a few of its candidates for distinct, measured peaks.
 // Grove origins are 128 m aligned, so all 32 rows fit in one CHM grid.
 crowns(ox:number,oz:number){
  const i=Math.floor(ox/4096),j=Math.floor(oz/4096)
  const grid=this.grids.get('chm-'+i+'_'+j)
  if(!grid)return []
  const first=(oz-j*4096)*256+(ox-i*4096)/4
  const peaks:{x:number,z:number,height:number,relief:number}[]=[]
  for(let z=0;z<32;z++)for(let x=0;x<32;x++){
   const k=first+z*1024+x,height=grid[k]
   if(height<6||height===255)continue
   const X=ox+x*4+2,Z=oz+z*4+2
   let open=0,relief=0
   for(let v=-1;v<=1;v++)for(let u=-1;u<=1;u++){
    if(!u&&!v)continue
    const h=x+u<0||x+u>31||z+v<0||z+v>31?this.canopy(X+u*4,Z+v*4):grid[k+v*1024+u]
    if(h===undefined||h===255)continue
    if(h>height||h===height&&(v<0||!v&&u<0))relief=-Infinity
    if(h<height*.48)open++
    relief+=height-h
   }
   if(open>=5&&relief>0)peaks.push({x:X,z:Z,height,relief})
  }
  return peaks.sort((a,b)=>b.relief-a.relief).slice(0,16)
 }
 sample(x:number,z:number,coarse=false){
  const step=coarse?64:16,size=step*256
  const i=Math.floor(x/size),j=Math.floor(z/size)
  const grid=this.grids.get('s2-'+step+'-'+i+'_'+j)
  if(!grid)return
  const a=(x-i*size)/step,b=(z-j*size)/step,u=a%1,v=b%1
  const k=4*(Math.floor(b)*257+Math.floor(a))
  if(!grid[k+3])return
  const band=(n:number)=>{
   const p=k+n,q=p+1028
   return (grid[p]*(1-u)+grid[p+4]*u)*(1-v)+(grid[q]*(1-u)+grid[q+4]*u)*v
  }
  return {r:band(0)/255,g:band(1)/255,b:band(2)/255,ndvi:(band(3)-128)/127}
 }
 // Sample inside the footprint, excluding missing detections and avoiding
 // canopy and adjacent towers. A single mixed pixel is insufficient.
 building(ring:number[],inside:(p:number[],x:number,z:number)=>boolean){
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity
  for(let k=0;k<ring.length;k+=2){
   left=Math.min(left,ring[k]);right=Math.max(right,ring[k])
   top=Math.min(top,ring[k+1]);bottom=Math.max(bottom,ring[k+1])
  }
  const x=(left+right)/2,z=(top+bottom)/2
  const samples:number[]=[],votes=[0,0,0,0,0]
  // Visit distinct cell centres, including side wings of concave houses.
  // Cap the cost for malls and campuses by increasing the lattice spacing.
  const dx=4*Math.max(1,Math.ceil((right-left)/32)),dz=4*Math.max(1,Math.ceil((bottom-top)/32))
  const start=(v:number,step:number)=>4*Math.ceil((v-2)/4)+2+4*Math.floor(step/8)
  for(let u=start(left,dx);u<right;u+=dx)for(let v=start(top,dz);v<bottom;v+=dz){
   const i=Math.floor(u/4096),j=Math.floor(v/4096)
   const grid=this.grids.get('ob23-'+i+'_'+j)
   if(!grid||!inside(ring,u,v))continue
   const cell=Math.floor((v-j*4096)/4)*1024+Math.floor((u-i*4096)/4)
   const h=grid[cell]*.5
   if(h<2.5||h>100)continue
   samples.push(h)
   const roof=this.grids.get('roof-'+i+'_'+j)?.[cell]
   if(roof&&roof<=4)votes[roof]++
  }
  samples.sort((a,b)=>a-b)
  const majority=votes.findIndex(n=>n>=2&&n*2>samples.length)
  return {roof:Math.max(0,majority),height:samples.length>=2?samples[Math.floor(samples.length/2)]:0,pixel:inside(ring,x,z)?this.sample(x,z):undefined}
 }
}
