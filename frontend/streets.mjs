// Run node streets.mjs from frontend after rebuilding the enriched world pack
// and complexes.gz. Keep every source vertex and shared endpoint to the metre
// for the city map. At street zoom the atlas uses the full decimetre survey.
import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {gzipSync,gunzipSync} from 'node:zlib'

const source='../backend/data/enriched/world'
const index=JSON.parse(await readFile(source+'.json','utf8'))
const bytes=await readFile(source+'.pack')
const indoor=new Set(JSON.parse(gunzipSync(await readFile('public/complexes.gz'))).indoor)
const size=16,groups=new Map()
for(const [key,range] of Object.entries(index)){
 const group=key.split('_').map(n=>Math.floor(Number(n)/size)).join('_')
 if(!groups.has(group))groups.set(group,[])
 groups.get(group).push(range)
}
await mkdir('public/streets',{recursive:true})
const keys=[],layers=['roads','main','tracks','paths','private','bridges','water','canals']
let total=0,count=0
for(const [key,ranges] of groups){
 const origin=key.split('_').map(n=>Number(n)*size*1024),words=[]
 // A 16-cell grid fits signed 16-bit local coordinates, including the
 // overhanging ends. Delta coding keeps short street segments compact.
 function add(kind,points){
  words.push(layers.indexOf(kind),points.length)
  for(let i=0;i<points.length;i++){
   const value=Math.round(points[i])-Math.round(i<2?origin[i]:points[i-2])
   if(!Number.isSafeInteger(value)||Math.abs(value)>32767)throw Error('Invalid grid '+key)
   words.push(value)
  }
 }
 for(const [offset,length] of ranges){
  const features=JSON.parse(gunzipSync(bytes.subarray(offset,offset+length)))
  for(const f of features){
   if(f[0]==='r'&&!indoor.has(f[4])){
    const flags=f[2],line=f[5]
    const kind=flags&32?'private':flags&8?'paths':flags&1?'main':flags&2?'tracks':'roads'
    add(kind,line)
    if(flags&4&&!(flags&40))add('bridges',line)
    count++
   }else if(f[0]==='w'||f[0]==='o'){
    // Overlapping water relations must reinforce one another. Keep
    // opposite winding only for interior rings such as lagoon islands.
    for(const [index,ring] of f[1].entries()){
     let area=0
     for(let i=0,j=ring.length-2;i<ring.length;j=i,i+=2)
      area+=ring[j]*ring[i+1]-ring[i]*ring[j+1]
     if((area>0)!==(index===0)){
      const reversed=[]
      for(let i=ring.length-2;i>=0;i-=2)reversed.push(ring[i],ring[i+1])
      add('water',reversed)
     }else add('water',ring)
    }
   }else if(f[0]==='s'&&f[1]>=2)add('canals',f[2])
  }
 }
 if(!words.length)continue
 const data=gzipSync(new Int16Array(words))
 await writeFile('public/streets/'+key+'.gz',data)
 keys.push(key)
 total+=data.length
}
await writeFile('src/streetGrids.json',JSON.stringify({size,layers,keys})+'\n')
console.log(keys.length,'street grids,',count,'road sections,',total,'bytes')
