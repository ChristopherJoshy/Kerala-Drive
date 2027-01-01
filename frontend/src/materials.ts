import * as T from 'three/webgpu'

// Shared linear data maps. Packed ARM reads R=AO, G=Roughness, B=Metalness.
// Normals are OpenGL tangent-space (+X right, +Y up, +Z out) derived from
// the exact same periodic height field so relief, crevices and sheen agree.
const size=256
const tau=2*Math.PI
function dataMap(data:Uint8Array,anisotropy=4){
 const map=new T.DataTexture(data,size,size)
 map.wrapS=map.wrapT=T.RepeatWrapping
 map.magFilter=T.LinearFilter
 map.minFilter=T.LinearMipmapLinearFilter
 map.colorSpace=T.NoColorSpace
 map.anisotropy=anisotropy
 map.generateMipmaps=true
 map.needsUpdate=true
 return map
}
function rng(seed:number){
 let s=seed|0
 return ()=>{s=(Math.imul(s,1664525)+1013904223)|0;return (s>>>0)/4294967296}
}
function periodicNoise(grid:number,seed:number){
 const r=rng(seed),cells=new Float32Array(grid*grid)
 for(let i=0;i<cells.length;i++)cells[i]=r()
 return (u:number,v:number)=>{
  const x=u*grid,y=v*grid,a=Math.floor(x),b=Math.floor(y)
  const fx=x-a,fy=y-b,sx=fx*fx*(3-2*fx),sy=fy*fy*(3-2*fy)
  const x0=((a%grid)+grid)%grid,x1=(x0+1)%grid
  const y0=((b%grid)+grid)%grid,y1=(y0+1)%grid
  const top=cells[y0*grid+x0]*(1-sx)+cells[y0*grid+x1]*sx
  const bot=cells[y1*grid+x0]*(1-sx)+cells[y1*grid+x1]*sx
  return top*(1-sy)+bot*sy
 }
}
function fbm(layers:[number,number,number][]){
 const octaves=layers.map(([g,w,s])=>[periodicNoise(g,s),w] as const)
 const norm=layers.reduce((n,[,w])=>n+w,0)||1
 return (u:number,v:number)=>{
  let sum=0
  for(const [fn,w] of octaves)sum+=fn(u,v)*w
  return sum/norm
 }
}
function clamp01(v:number){return v<0?0:v>1?1:v}
function packNormals(height:Float32Array,strength=1){
 const normal=new Uint8Array(height.length*4)
 const at=(x:number,y:number)=>height[(y&(size-1))*size+(x&(size-1))]
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const dx=(at(x-1,y)-at(x+1,y))*strength,dy=(at(x,y-1)-at(x,y+1))*strength
  const n=127/Math.hypot(dx,dy,1)
  normal.set([Math.round(127.5+n*dx),Math.round(127.5+n*dy),Math.round(127.5+n),255],4*(y*size+x))
 }
 return dataMap(normal)
}

type FinishKind='paint'|'rubber'|'fabric'|'metal'|'glass'|'clay'|'stucco'|'laterite'|'mangalore'|'corrugated'|'teak'|'concrete'
function finish(kind:FinishKind){
 const height=new Float32Array(size*size)
 const arm=new Uint8Array(height.length*4)
 const rand=rng(
  kind==='stucco'?1901:kind==='laterite'?2903:kind==='mangalore'?3907:
  kind==='corrugated'?4909:kind==='teak'?5923:kind==='concrete'?6947:7531
 )
 const macro=fbm([[4,.5,101],[8,.3,211],[16,.2,313]])
 const micro=fbm([[24,.45,419],[48,.35,521],[96,.2,631]])
 const streaks=periodicNoise(18,733)
 const k=tau/size
 let strength=1
 for(let y=0;y<size;y++){
  const brush=rand(),v=y/size
  for(let x=0;x<size;x++){
   const u=x/size,grain=rand(),i=y*size+x
   let h=.5,ao=1,rough=.85,metal=0
   if(kind==='clay'){
    h=.42*grain+.36*Math.sin(y*k*23+Math.sin(x*k*5)*.64)**2+.22*brush
    ao=.84+.16*h
    rough=1-(56/255)*h
   }else if(kind==='fabric'){
    h=.5+.36*Math.sin(x*k*48)*Math.sin(y*k*48)+.25*(grain-.5)
    ao=.82+.18*h
    rough=1-(56/255)*h
   }else if(kind==='metal'){
    h=.62*brush+.38*grain
    ao=.92+.08*h
    rough=1-(56/255)*h
    metal=1
   }else if(kind==='rubber'){
    h=.44*grain+.24*rand()+.32*Math.max(0,Math.cos(x*k*9+Math.sin(y*k*6)))**8
    ao=.78+.22*h
    rough=1-(56/255)*h
   }else if(kind==='glass'){
    h=.5+.25*Math.sin(x*k*7+Math.sin(y*k*3))*Math.cos(y*k*9)+.48*(grain-.5)
    ao=1
    rough=1-(12/255)*h
   }else if(kind==='paint'){
    h=.5+.25*Math.sin(x*k*7+Math.sin(y*k*3))*Math.cos(y*k*9)+.48*(grain-.5)
    ao=.96+.04*h
    rough=1-(29/255)*h
   }else if(kind==='stucco'){
    // Fine Kerala limewash/plaster: soft trowel arcs, sand micro-grain,
    // delicate vertical monsoon rain-runoff streaks in roughness & AO.
    const swirl=.5+.5*Math.sin((u*7+macro(u,v)*1.3)*tau)*Math.cos((v*5-macro(v,u)*.9)*tau)
    const sand=micro(u,v)*.68+grain*.32
    const drip=Math.pow(clamp01(streaks(u*2.5,v*.25)),2.2)
    h=.42*sand+.34*swirl+.24*macro(u,v)-.08*drip
    ao=.88+.12*clamp01(h)-.07*drip
    rough=.76+.21*(1-sand)-.11*drip+.04*swirl
    strength=1.15
   }else if(kind==='laterite'){
    // Authentic Kerala porous red laterite block masonry: staggered
    // running-bond courses, recessed mortar joints & cellular stone pits.
    const rows=4,cols=2
    const rowIdx=Math.floor(v*rows),fy=v*rows-rowIdx
    const uShift=u*cols+(rowIdx&1)*.5,fx=uShift-Math.floor(uShift)
    const mortarY=fy<.075||fy>.925,mortarX=fx<.035||fx>.965
    const mortar=mortarX||mortarY
    const edgeY=Math.min(fy,1-fy)/.075,edgeX=Math.min(fx,1-fx)/.035
    const bevel=clamp01(Math.min(edgeX,edgeY))
    const rawPit=micro(u*2,v*2)*1.25+grain*.22-.62
    const pit=rawPit<.02?clamp01((.02-rawPit)*7.5):0
    const face=macro(u,v)
    h=mortar?.14+.09*micro(u*3,v*3):(.55+.26*face+.19*bevel-.38*pit-.08*grain)
    ao=mortar?.48+.12*micro(u*3,v*3):clamp01(.82+.18*bevel-.42*pit)
    rough=mortar?.96:.78+.19*pit+.06*(1-face)-.05*bevel
    strength=2.45
   }else if(kind==='mangalore'){
    // Overlapping ridged Mangalore clay pantiles: curved vertical channels,
    // horizontal course overlap lips, subtle crevice AO & moss roughness.
    const courses=6,cols=12
    const fy=(v*courses)%1,fx=(u*cols)%1
    const channel=.5+.5*Math.cos((fx-.5)*tau)
    const ridge=Math.pow(channel,.72)
    const stepLip=fy<.13?fy/.13:1
    const overlap=.28+.72*fy
    const weathering=macro(u*1.5,v*1.5)
    h=.58*ridge*stepLip+.22*overlap+.14*micro(u,v)+.06*grain
    ao=clamp01(.46+.36*ridge+.18*stepLip-.08*weathering)
    rough=.58+.26*(1-ridge)+.14*weathering-.09*micro(u,v)
    strength=2.2
   }else if(kind==='corrugated'){
    // Sinusoidal corrugated roofing sheet with crisp ribs & light sheen.
    const rib=.5+.5*Math.sin(u*tau*16)
    const seam=Math.abs(((v*2)%1)-.5)<.018?-.22:0
    const oxide=macro(u*2,v*2)
    h=.74*rib+.16*brush+.1*grain+seam
    ao=clamp01(.66+.34*rib+seam*.5)
    rough=.26+.28*oxide+.12*(1-rib)+.06*grain
    metal=.82-.28*oxide
    strength=2.35
   }else if(kind==='teak'){
    // Warm weathered tropical teak wood grain with subtle plank seams.
    const planks=4,fp=(u*planks)%1
    const seam=fp<.022||fp>.978
    const fiber=.5+.5*Math.sin((u*28+macro(u*2,v*.5)*2.6)*tau)
    const pores=micro(u*4,v*.8)
    h=seam?.12:.52*fiber+.3*pores+.18*grain
    ao=seam?.46:.78+.18*fiber+.06*pores
    rough=seam?.94:.60+.28*(1-fiber)+.09*pores
    strength=1.55
   }else{
    // Poured/rendered architectural concrete: fine aggregate, pinholes, faint trowel.
    const agg=micro(u*2,v*2)*.6+grain*.4
    const pin=agg<.19?(.19-agg)*3.5:0
    h=.58*macro(u,v)+.42*agg-.32*pin
    ao=clamp01(.82+.18*macro(u,v)-.28*pin)
    rough=.72+.23*(1-agg)+.06*pin
    strength=1.25
   }
   height[i]=h
   arm.set([Math.round(clamp01(ao)*255),Math.round(clamp01(rough)*255),Math.round(clamp01(metal)*255),255],i*4)
  }
 }
 const armTexture=dataMap(arm)
 return {roughnessMap:armTexture,normalMap:packNormals(height,strength)}
}
export const finishes={
 clay:finish('clay'),paint:finish('paint'),rubber:finish('rubber'),fabric:finish('fabric'),
 metal:finish('metal'),glass:finish('glass'),
 stucco:finish('stucco'),laterite:finish('laterite'),mangalore:finish('mangalore'),
 corrugated:finish('corrugated'),teak:finish('teak'),concrete:finish('concrete')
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
