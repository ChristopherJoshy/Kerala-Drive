import * as T from 'three/webgpu'

// Shared linear data maps. The G channel modulates the material's calibrated
// roughness. Derive normals from the same periodic height field.
const size=256
function dataMap(data:Uint8Array){
 const map=new T.DataTexture(data,size,size)
 map.wrapS=map.wrapT=T.RepeatWrapping
 map.magFilter=T.LinearFilter
 map.minFilter=T.LinearMipmapLinearFilter
 map.anisotropy=4
 map.generateMipmaps=true
 map.needsUpdate=true
 return map
}
function finish(kind:'paint'|'rubber'|'fabric'|'metal'|'glass'|'clay'){
 const height=new Float32Array(size*size)
 const rough=new Uint8Array(height.length*4),normal=new Uint8Array(rough.length)
 let seed=7531
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296
 const k=2*Math.PI/size
 for(let y=0;y<size;y++){
  const brush=rand()
  for(let x=0;x<size;x++){
   const grain=rand()
   const h=kind==='clay'?.42*grain+.36*Math.sin(y*k*23+Math.sin(x*k*5)*.64)**2+.22*brush:
    kind==='fabric'?.5+.36*Math.sin(x*k*48)*Math.sin(y*k*48)+.25*(grain-.5):
    kind==='metal'?.62*brush+.38*grain:
    kind==='rubber'?.44*grain+.24*rand()+.32*Math.max(0,Math.cos(x*k*9+Math.sin(y*k*6)))**8:
    .5+.25*Math.sin(x*k*7+Math.sin(y*k*3))*Math.cos(y*k*9)+.48*(grain-.5)
   const i=y*size+x
   height[i]=h
   const contrast=kind==='glass'?12:kind==='paint'?29:56
   rough.set([255,255-contrast*h,0,255],i*4)
  }
 }
 const at=(x:number,y:number)=>height[(y&(size-1))*size+(x&(size-1))]
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const dx=at(x-1,y)-at(x+1,y),dy=at(x,y-1)-at(x,y+1)
  const n=127/Math.hypot(dx,dy,1)
  normal.set([Math.round(127.5+n*dx),Math.round(127.5+n*dy),Math.round(127.5+n),255],4*(y*size+x))
 }
 return {roughnessMap:dataMap(rough),normalMap:dataMap(normal)}
}
export const finishes={
 clay:finish('clay'),paint:finish('paint'),rubber:finish('rubber'),fabric:finish('fabric'),
 metal:finish('metal'),glass:finish('glass')
}

// A continuous oblique projection gives unwrapped detail to all three
// principal faces, without splitting vertices or changing authored UVs.
function projectUV(g:T.BufferGeometry,channel:string){
 if(g.hasAttribute(channel))return
 const p=g.getAttribute('position'),uv=new Float32Array(p.count*2)
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
  uv[i*2]=x+.71*z
  uv[i*2+1]=y-.63*z
 }
 g.setAttribute(channel,new T.BufferAttribute(uv,2))
}

// Palette GLBs use a single texel per face for colour. Keep those UVs on
// channel 0 and sample surface detail on a separate, metre-scale channel.
const palettePaint=finishes.paint.roughnessMap.clone()
const paletteTyre=finishes.rubber.roughnessMap.clone()
palettePaint.channel=paletteTyre.channel=1
export function textureVehicle(g:T.BufferGeometry,m:T.MeshStandardMaterial,wheel=false){
 for(const map of [m.map,m.normalMap,m.roughnessMap,m.metalnessMap,m.emissiveMap]){
  if(map&&m.name!=='colormap')map.anisotropy=Math.max(8,map.anisotropy)
 }
 if(m.name==='colormap'){
  projectUV(g,'uv1')
  m.roughnessMap??=wheel?paletteTyre:palettePaint
  return
 }
 projectUV(g,'uv')
 if(m.roughnessMap)return
 const kind=/glass|window|screen|glas$|lamp/i.test(m.name)||m.transparent?'glass':
  /tyre|tire|rubber/i.test(m.name)?'rubber':
  /leather|carpet|fabric|interior/i.test(m.name)?'fabric':
  /metal|chrome|rim|hub/i.test(m.name)?'metal':'paint'
 const maps=finishes[kind]
 m.roughnessMap=maps.roughnessMap
 if(!m.normalMap&&!m.bumpMap&&kind!=='glass'){
  m.normalMap=maps.normalMap
  m.normalScale.setScalar(kind==='paint'?.028:kind==='rubber'?.23:kind==='fabric'?.32:.09)
 }
}
