// Same quarter-metre DEM as the offline bake. Each tile owns an extra row
// and column to preserve bilinear interpolation across its eastern/south edge.
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {gzipSync} from 'node:zlib'
const raw=await readFile('../backend/data/relief.bin')
const grid=new Int16Array(raw.buffer,raw.byteOffset,raw.byteLength/2)
const [left,top,w,h]=grid,data=grid.subarray(4),size=512
if(left<2048||data.length!==w*h)throw Error('Invalid zoom 12 relief.bin')
for(let i=0;i<data.length;i+=w)for(let x=1;x<w;x++)data[i+x]+=data[i+x-1]
await mkdir('public/elevation',{recursive:true})
async function save(name,x,z,width,height,step){
 const values=new Int16Array(width*height+4)
 values.set([left,top,width,height])
 let p=4
 for(let j=0;j<height;j++){
  let last=0
  for(let i=0;i<width;i++){
   const sample=data[Math.min(z+j*step,h-1)*w+Math.min(x+i*step,w-1)]
   values[p++]=sample-last
   last=sample
  }
 }
 await writeFile('public/elevation/'+name+'.gz',gzipSync(values))
}
await save('state',0,0,w/4,h/4,4)
for(let y=0;y<h;y+=size)for(let x=0;x<w;x+=size)
 await save(x/size+'_'+y/size,x,y,size+1,size+1,1)
