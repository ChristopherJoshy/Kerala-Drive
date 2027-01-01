import {streetFurniture,vergeSites} from './streetscape.ts'
import {SpacingRegistry,treeRoadClearance} from './roadConstraints.ts'
import {roughSky} from './lighting.ts'
import {Barriers} from './contact.ts'
import * as T from 'three/webgpu'
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js'
import {paddy,riceMaturity,ricePlot} from './terrain.ts'
import {uniform,sin,mix,normalView,normalViewGeometry,cameraPosition,positionGeometry,positionWorld,modelPosition,positionLocal,texture,texture3D,smoothstep,vec3,float,attribute,interleavedGradientNoise,screenCoordinate} from 'three/tsl'
import {Atlas,clamp,roadWidth,type Segment} from './map.ts'

export function random(seed:number){
 let v=seed|0
 return ()=>{v=(Math.imul(v,1664525)+1013904223)|0;return (v>>>0)/4294967296}
}
const V=T.Vector3
const tau=Math.PI*2
const up=new V(0,1,0)
export const viewer=uniform(new V())
export const reach=uniform(245)
export const breeze=uniform(new V())
export const plantWetness=uniform(0)
export const sunDirection=uniform(new V(0,1,0))
export const sunlight=uniform(1)
const scatter=random(4137)
const field=new T.Data3DTexture(Uint8Array.from({length:48**3},()=>255*scatter()),48,48,48)
field.format=T.RedFormat
field.wrapS=field.wrapT=field.wrapR=T.RepeatWrapping
field.magFilter=field.minFilter=T.LinearFilter
field.needsUpdate=true
// Sample in undeformed object space so the grain and leaf edges move with the wind.
const grain=texture3D(field,positionGeometry.mul(.34)).r
// Scalar relief for the centre rib and secondary veins. Mipmaps integrate
// fine ribs at distance. The leaf outline is entirely geometric.
const veins=new Uint8Array(64*128)
for(let y=0;y<128;y++)for(let x=0;x<64;x++){
 const t=y/127,u=Math.abs(x-31.5)/32
 const rib=Math.exp(-u*38)*(1-.62*t)
 const branch=Math.max(0,Math.cos((t-.32*u-.12*u*u)*tau*10))**12
 veins[y*64+x]=Math.round(255*(.31+.29*t+.31*rib+.14*branch*(1-u)))
}
const leafRelief=new T.DataTexture(veins,64,128,T.RedFormat)
leafRelief.minFilter=T.LinearMipmapLinearFilter;leafRelief.magFilter=T.LinearFilter
leafRelief.generateMipmaps=true;leafRelief.needsUpdate=true
// Anchor stems at the root. The bend attribute uses the original height of
// each vertex, before the instance transform raises it to mountain altitude.
function sway(){
 const base=positionLocal.add(modelPosition)
 const phase=base.x.mul(.117).add(base.z.mul(.078)).add(breeze.z)
 const gust=sin(phase.add(breeze.x)).add(sin(phase.mul(.37).sub(breeze.x.mul(.63))).mul(.44))
 const flutter=sin(phase.mul(7).add(breeze.x.mul(3.3)).add(base.y)).mul(.17)
 const bend=gust.add(flutter).mul(attribute('bend','float')).mul(breeze.y)
 return positionLocal.add(vec3(bend,bend.abs().mul(-.16),bend.mul(.47)))
}
const distance=positionWorld.xz.sub(viewer.xz).length()
// Complementary coverage in the overlap keeps the crown at its actual
// elevation and avoids drawing both sets of leaves at full density.
const treeRange=uniform(1)
const fadeStart=36,fadeEnd=48
export function setPlantRange(low:boolean){
 treeRange.value=low?.66:1
 reach.value=low?154:254
}
function trees(detail:boolean,skyline=false){
 const mat=new T.MeshStandardNodeMaterial({vertexColors:true,side:T.DoubleSide})
 if(!detail)mat.envNode=roughSky
 mat.positionNode=sway()
 const threshold=interleavedGradientNoise(screenCoordinate.xy)
 const coarse=skyline?smoothstep(.68,1.04,distance.div(reach)):smoothstep(fadeStart,fadeEnd,distance.div(treeRange))
 const horizon=skyline?smoothstep(2.65,3.5,distance.div(reach)):smoothstep(reach.mul(.78),reach,distance)
 const coverage=detail?threshold.greaterThanEqual(coarse):threshold.lessThan(coarse).and(threshold.greaterThanEqual(horizon))
 // Grain runs along trunks. Leaf clusters use their own green vertex tint
 // and a rougher finish on the underside. No alpha-tested shell up close.
 const c=attribute('color','vec3')
 const foliage=c.g.greaterThan(c.r)
 // Both sides of a leaf use the shoot's canopy normal. The bark keeps its
 // outward-facing normal, including the shaded side of each branch.
 mat.normalNode=foliage.select(normalViewGeometry,normalView)
 // Sample the grain in the rest frame of each branch.
 const frequency=foliage.select(vec3(.128,.177,.128),vec3(.88,.085,.88))
 const surface=texture3D(field,positionGeometry.mul(frequency)).r
 // Smaller clusters of leaves catch sunlight independently of each bough.
 const fleck=texture3D(field,positionGeometry.mul(vec3(.27,.49,.27))).r
 const leafNoise=surface.mul(.64).add(fleck.mul(.36))
 const clusters=smoothstep(.28,.74,leafNoise)
 // Gently open only extreme grazing silhouettes so geometric palm fronds
 // and broadleaf crowns stay lush instead of turning into speckled dots.
 const edge=normalViewGeometry.z.abs()
 const clear=leafNoise.add(edge.mul(.42)).greaterThan(.22)
 mat.maskNode=coverage.and(foliage.not().or(clear))
 const wood=surface.mul(.82).add(fleck.mul(.18))
 const detailNoise=foliage.select(detail?clusters.mul(.72).add(texture(leafRelief).r.mul(.28)):clusters,wood)
 // Cool emerald undersides and warm sunlit new growth on outer crowns.
 // Use undeformed local height so a gust never repaints the foliage.
 const wash=smoothstep(.19,.82,positionGeometry.y.mul(.055).add(detailNoise.mul(.31)))
 const colour=mix(vec3(.46,.78,1.28),vec3(1.32,1.10,.68),wash)
  .mul(mix(vec3(.74,.89,1.05),vec3(1.22,1.12,.88),smoothstep(.27,.72,surface)))
 mat.colorNode=foliage.select(colour,vec3(1)).mul(detailNoise.mul(.54).add(.72)).mul(float(1).sub(plantWetness.mul(.18)))
 mat.aoNode=detailNoise.mul(.34).add(.62)
 // Warm subsurface leaf translucency when backlit by the tropical sun.
 const view=cameraPosition.sub(positionWorld).normalize()
 const transmission=view.dot(sunDirection).negate().max(0).pow(3.6).mul(sunlight).mul(1.18)
 mat.emissiveNode=foliage.select(c.mul(vec3(1.42,1.56,.49)).mul(transmission),vec3(0))
 mat.roughnessNode=mix(float(.97).sub(detailNoise.mul(.19)),float(.52),foliage.select(plantWetness.mul(.78),plantWetness.mul(.35)))
 mat.metalnessNode=float(0)
 return mat
}
function lowPlants(start:number,end:number,leaf=false){
 const m=new T.MeshStandardNodeMaterial({vertexColors:true,side:T.DoubleSide})
 m.envNode=roughSky
 const d=positionLocal.xz.add(modelPosition.xz).sub(viewer.xz).length()
 const flatten=smoothstep(1.3,2.6,d).oneMinus().mul(positionGeometry.y.max(0)).mul(.8)
 m.positionNode=sway().sub(vec3(0,smoothstep(start,end,d).mul(2.2).add(flatten),0))
 m.normalNode=normalViewGeometry
 const relief=leaf?texture(leafRelief).r.mul(.62).add(grain.mul(.38)):grain
 const fresh=smoothstep(.08,.61,positionGeometry.y)
 m.colorNode=mix(vec3(.54,.75,.94),vec3(1.29,1.19,.83),fresh).mul(relief.mul(.48).add(.72).sub(plantWetness.mul(.15)))
 m.aoNode=positionGeometry.y.mul(.48).add(.54).clamp()
 m.roughnessNode=float(.97).sub(relief.mul(leaf?.33:.16)).sub(plantWetness.mul(.23)).sub(attribute('bend','float').mul(.19))
 return m
}
const verge=lowPlants(48,82),blades=lowPlants(21,39),shortBlades=lowPlants(13,26)
const shoots=lowPlants(15,26,true)
const nearTree=trees(true),farTree=trees(false),skylineTree=trees(false,true)
const shapes=new Map<string,T.BufferGeometry>()

// All vegetation is geometry. Vary the crown, taper, branch angles and leaf
// colours per seed. Nearby plants get individual leaflets and secondary limbs.
function plant(kind:string,detail:boolean,variant:number){
 const key=kind+detail+variant
 const cached=shapes.get(key)
 if(cached)return cached
 const r=random((variant+7)*89135)
 const xyz:number[]=[],colors:number[]=[],rounded:number[]=[],leaves:number[]=[]
 function tri(a:T.Vector3,b:T.Vector3,c:T.Vector3,col:T.Color,shade=1){
  xyz.push(a.x,a.y,a.z,b.x,b.y,b.z,c.x,c.y,c.z)
  for(let i=0;i<3;i++)colors.push(col.r*shade,col.g*shade,col.b*shade)
 }
 function limb(a:T.Vector3,b:T.Vector3,w:number,t:number,col:T.Color){
  const n=w>.18?(detail?10:6):detail?5:3
  const direction=b.clone().sub(a).normalize()
  // Overlap the rings inside the joint. Successive taper axes differ on
  // leaning trunks, otherwise the gap between them exposes the sky.
  const start=a.clone().addScaledVector(direction,-w*.46)
  const end=b.clone().addScaledVector(direction,t*.46)
  const side=new V().crossVectors(direction,Math.abs(direction.y)>.93?new V(0,0,1):up).normalize()
  const across=new V().crossVectors(side,direction)
  if(!detail&&kind==='tree'&&w<=.18){
   // A tapered cross keeps the thin branch connected from all angles.
   // The main trunk still has a full circular section.
   for(const axis of [side,across]){
    tri(start.clone().addScaledVector(axis,-w),start.clone().addScaledVector(axis,w),end,col)
   }
   return
  }
  const ring=(i:number)=>side.clone().multiplyScalar(Math.cos(tau*i/n)).addScaledVector(across,Math.sin(tau*i/n))
  for(let i=0;i<n;i++){
   const u=ring(i),v=ring(i+1)
   const A=start.clone().addScaledVector(u,w),B=start.clone().addScaledVector(v,w)
   const C=end.clone().addScaledVector(v,t),D=end.clone().addScaledVector(u,t)
   const first=xyz.length
   tri(A,D,B,col);tri(B,D,C,col)
   let offset=first
   for(const s of [u,u,v,v,u,v]){rounded.push(offset,s.x,s.y,s.z);offset+=3}
  }
 }
 const palm=kind==='palm'||kind==='skyline'
 const bark=new T.Color(palm?0xa27d57:0x735249)
 const leaf=new T.Color().setHSL(.25+r()*.121,.54+r()*.19,.121+r()*.05)
 if(kind==='hedge'||kind==='shoots')leaf.set(variant%2?0x68a333:0x47872d)
 // The same lobed envelope surrounds every spray at both distances.
 // Vary the shape of each ring and the direction of the upper fringe,
 // keeping blue shade under the branch and yellow-green new growth above.
 function crown(center:T.Vector3,w:number,h:number){
  const seed=random(Math.round((center.x+center.y*7+center.z*13+variant)*3719))
  const tree=kind==='tree'
  const count=tree?8:7
  const width=tree?w*1.43:w*.98,height=tree?h*(.83+seed()*.42):h*.86
  const offset=seed()*tau,stretch=.68+.46*seed()
  const tilt=(seed()-.5)*.52,slant=(seed()-.5)*.52
  const sun=tree?.62+.042*center.y:.91
  const ring=(t:number,rad:number,factor:number,angle:number)=>{
   const x=Math.cos(angle)*rad,z=Math.sin(angle)*rad
   const point=new V(center.x+width*(x+slant*t),center.y+(t+tilt*x)*height,center.z+width*z*stretch)
   const light=factor*sun
   const normal=new V(x*.85,.45+t*.97,z*.85).normalize()
   const pigment=new T.Color(leaf.r*light*(.86+t*.28),leaf.g*light,leaf.b*light*(1-t*.34))
   return {point,normal,pigment}
  }
  const toe=ring(-.59,.17,.29,offset)
  const peak=ring(.77,.24,1.31,offset+2)
  const lower=[],upper=[]
  for(let i=0;i<count;i++){
   const a=offset+tau*(i+.16*seed())/count
   lower.push(ring(-.53+.52*seed(),.57+.57*seed(),.38+.37*seed(),a))
   upper.push(ring(.15+.57*seed(),.49+.49*seed(),.79+.59*seed(),a+.32))
  }
  function face(a:typeof toe,b:typeof toe,c:typeof toe){
   for(const {point:p,normal:n,pigment:color} of [a,b,c]){
    rounded.push(xyz.length,n.x,n.y,n.z)
    xyz.push(p.x,p.y,p.z)
    colors.push(color.r,color.g,color.b)
   }
  }
  for(let i=0;i<count;i++){
   const j=(i+1)%count
   face(toe,lower[i],lower[j])
   face(lower[i],upper[i],lower[j])
   face(lower[j],upper[i],upper[j])
   face(upper[i],peak,upper[j])
   // Keep projecting tips on the coarse model as well. Unequal sprays
   // break up the outline without adding a second shell or leaf cards.
   if(i%2===0){
    const theta=offset+tau*(i+.44)/count
    const tip=ring(.12+.49*seed(),1.02+.18*seed(),.92+.32*seed(),theta)
    face(lower[i],upper[i],tip)
   }
  }
  if(!detail)return
  for(let i=0;i<count;i++){
   const theta=offset+tau*i/count
   const out=new V(Math.cos(theta),0,Math.sin(theta)),side=new V(-out.z,0,out.x)
   const scale=(tree?.98:.66)*(.81+seed()*.38)
   const rng=random((i+3)*47317+Math.floor(theta*11))
   for(let j=0;j<2;j++){
    const shoot=theta+j*2.4
    const root=(j?upper[i]:lower[i]).point
    const bud=root.clone().addScaledVector(out,.18*scale)
    const exposure=sun*(.58+.66*j+.15*seed())
    tri(root.clone().addScaledVector(side,-.024),root.clone().addScaledVector(side,.024),bud,bark)
    const amount=4
    for(let k=0;k<amount;k++){
     const a=k*tau/amount+shoot+rng()*.57
     const dir=new V(Math.cos(a),.46*rng()-.19,Math.sin(a))
     const length=scale*(.38+.28*rng())
     const breadth=length*(.23+.12*rng())
     const edge=new V(-dir.z,rng()*.7-.35,dir.x).multiplyScalar(breadth)
     const base=bud.clone().addScaledVector(dir,-length*.12)
     const mid=bud.clone().addScaledVector(dir,length*(.38+.18*rng()))
     mid.y+=length*(.07+.16*rng())
     const tip=bud.clone().addScaledVector(dir,length)
     tip.y-=length*(.06+rng()*.35)
     const light=exposure*(.59+rng()*.64)
     const first=xyz.length
     leaves.push(first/3)
     tri(base,mid.clone().sub(edge),tip,leaf,light)
     tri(base,tip,mid.clone().add(edge),leaf,light)
     // A shared normal around the shoot softens the tiny leaf highlights.
     for(let k=first;k<xyz.length;k+=3)rounded.push(k,out.x*.46+dir.x*.43,.46+.46*j,out.z*.46+dir.z*.43)
    }
   }
  }
 }
 if(kind==='banana'){
  // A short layered pseudostem and broad blades with drooping, split
  // margins. Both distances use the same crown height and leaf axes.
  const stalk=new T.Color(variant?0x8b9842:0x909051)
  const joint=new V(.08,2.13,.03)
  limb(new V(0,-.32,0),joint,.155,.083,stalk)
  const count=detail?10:6
  for(let k=0;k<count;k++){
   const a=k*2.4+variant*.42,dir=new V(Math.cos(a),0,Math.sin(a)),side=new V(-dir.z,0,dir.x)
   const angle=.47+.8*(k%5)/4
   const col=new T.Color(k===0?0x9fa332:k%3?0x479d48:0x90c640)
   const mid=(t:number)=>joint.clone().addScaledVector(dir,(2.06-angle*.62)*t).addScaledVector(up,t*(angle*2.3-1.47*t))
   const n=detail?7:2
   for(let j=0;j<n;j++){
    const t=j/n,u=(j+1)/n
    const edge=(s:number,v:number)=>{
     const w=Math.sin(v*Math.PI)**.52*.36
     return mid(v).addScaledVector(side,w*s).addScaledVector(up,-w*.42)
    }
    const p=mid(t),q=mid(u)
    for(const side of [-1,1]){
     const cut=detail&&j>2&&j%3===0?.024:0
     const l=edge(side,t+cut),r=edge(side,u)
     if(j)tri(p,l,q,col,.8+.1*side)
     if(j<n-1)tri(q,l,r,col,.85+.1*side)
    }
   }
  }
 }else if(palm){
  const lean=(r()-.5)*4
  const stem=(t:number)=>new V(lean*(t*t*(3-2*t)),11*t,.42*Math.sin(t*4))
  const skyline=kind==='skyline'
  const segments=skyline?1:detail?9:3
  for(let i=0;i<segments;i++)limb(stem(i/segments),stem((i+1)/segments),.24-.12*i/segments,.24-.12*(i+1)/segments,bark)
  const top=stem(1)
  if(detail){
   // Ring scars just below the crown and two pendant bunches of nuts.
   for(const t of [.83,.88,.92,.95,.975]){
    const radius=.253-.12*t
    limb(stem(t),stem(t+.006),radius,radius+.019,new T.Color(0x855534))
   }
   for(let j=0;j<8;j++){
    const a=variant+j*Math.PI+j*.37
    const centre=top.clone().add(new V(.39*Math.cos(a),-.45-(j%3)*.18,.39*Math.sin(a)))
    const colour=new T.Color(j%3?0x9b9931:0xc8902e)
    const tip=centre.clone().addScaledVector(up,-.18)
    const cap=centre.clone().addScaledVector(up,.18)
    for(let i=0;i<5;i++){
     const rim=(t:number)=>centre.clone().add(new V(.134*Math.cos(t*tau/5),0,.134*Math.sin(t*tau/5)))
     tri(cap,rim(i),rim(i+1),colour,1.04)
     tri(tip,rim(i+1),rim(i),colour,.67)
    }
    tri(top,cap,cap.clone().add(new V(.067,0,.03)),bark)
   }
  }
  const count=skyline?11:18
  for(let i=0;i<count;i++){
   const r=random(variant*71831+i*98321+97)
   const a=i*2.4+r()*.41,dir=new V(Math.cos(a),0,Math.sin(a)),side=new V(-dir.z,0,dir.x)
   const slope=i/count,len=(3.7+1.8*r())*(1-.39*slope)
   const col=new T.Color().setHSL(.26-.046*slope+r()*.041,.64,.116+.17*slope+r()*.034)
   const twist=(r()-.5)*.76
   const spine=(t:number)=>top.clone().addScaledVector(dir,len*t).addScaledVector(side,twist*t*t)
    .addScaledVector(up,len*t*(.39+1.25*slope-t*1.07))
   if(skyline){
    const mid=spine(.46),left=mid.clone().addScaledVector(side,.91),right=mid.clone().addScaledVector(side,-.91)
    tri(top,left,right,col,.82);tri(right,left,spine(1),col)
    continue
   }
   const steps=detail?20:4
   // Join adjacent distant frond sections along the exact same edge.
   // Disconnected leaflets turn into flashing holes at subpixel sizes.
   const rim=(t:number,s:number)=>{
    const w=.92*Math.sin(t*Math.PI)**.69
    return spine(t).addScaledVector(side,s*w).addScaledVector(dir,w*.52).addScaledVector(up,(-.76+twist*s)*w)
   }
   for(let j=0;j<steps;j++){
    const t=j/steps,mid=spine(t),next=spine((j+1)/steps)
    const width=.85*Math.sin((j+.5)*Math.PI/steps)**.63
    for(const s of [-1,1]){
     if(!detail){
      const p=rim(t,s),q=rim((j+1)/steps,s)
      if(j)tri(mid,next,p,col,.85)
      if(j<steps-1)tri(next,q,p,col,.96)
      continue
     }
     const tip=mid.clone().addScaledVector(side,s*width).addScaledVector(dir,.48*width).addScaledVector(up,-width*(.57+r()*.37-twist*s))
     const end=tip.clone().addScaledVector(next.clone().sub(mid),.54)
     tri(mid,next,tip,col,.83+r()*.37);tri(next,tip,end,col)
    }
   }
  }
 }else if(kind==='tree'){
  const seed=random(7281+variant*647)
  const fork=new V(seed()-.5,2.75+seed()*1.7,seed()-.5)
  const top=new V(seed()*1.5-.75,9+seed()*4.2,seed()-.5)
  const foot=new V(0,1.46,0)
  limb(new V(0,-2,0),foot,.5,.29,bark);limb(foot,fork,.29,.21,bark);limb(fork,top,.215,.053,bark)
  crown(top,1.91,1.46)
  if(detail)for(let i=0;i<6;i++){
   const a=i*tau/6+variant,x=Math.cos(a),z=Math.sin(a)
   const shoulder=new V(x*.38,.52+.2*Math.sin(a*4),z*.38)
   const toe=new V(x*.93,-1.86,z*.93)
   limb(toe,shoulder,.14,.217,bark)
   limb(shoulder,foot,.21,.124,bark)
  }
  const count=8+variant%3
  const spread=[.93,1.18,.99,1.26][variant]
  for(let i=0;i<count;i++){
   const f=i/count,theta=i*2.4+seed()*.85
   const rad=(2.36+1.63*seed())*(1-(variant%2?.37:.69)*f*f)*spread
   const start=fork.clone().lerp(top,f*.89)
   const end=new V(Math.cos(theta)*rad,top.y*(.48+.49*f+(variant%2?.13*(1-f):0))+seed()*.96,Math.sin(theta)*rad)
   const elbow=start.clone().lerp(end,.57).addScaledVector(up,.19-seed()*.86)
   elbow.x+=.46*Math.sin(theta);elbow.z-=.46*Math.cos(theta)
   limb(start,elbow,.152-.064*f,.086,bark);limb(elbow,end,.089,.025,bark)
   const w=1.52+seed()*.78
   crown(end,w,1.27+seed()*.87)
   const offset=seed()-.83
   if(i%2===0){
    const twig=elbow.clone().lerp(end,.44)
    twig.x+=Math.sin(theta)*w*.86;twig.z-=Math.cos(theta)*w*.86;twig.y+=offset
    limb(elbow,twig,.063,.017,bark)
    crown(twig,w*.74,.71+w*.28)
   }
  }
 }else if(kind==='hedge'||kind==='shoots'){
  // Pruned tea has a continuous, rounded plucking table. A separate
  // close-range batch grows curled leaf pairs from that same surface.
  const point=(theta:number,t:number)=>{
   const rr=(.99-.14*t*t+.047*Math.sin(theta*5+variant)+.054*Math.cos(theta*3))*Math.sqrt(1-Math.max(0,t)**2)
   return new V(Math.cos(theta)*rr,.63+.57*t+.049*Math.sin(theta*4+variant)*(1-t),Math.sin(theta)*rr*.84)
  }
  if(kind==='hedge'){
   const rings=[-1.52,-.39,.25,.77,1]
   for(let i=0;i<12;i++)for(let j=0;j<rings.length-1;j++){
    const a=tau*i/12,b=tau*(i+1)/12
    const p=point(a,rings[j]),q=point(b,rings[j]),u=point(a,rings[j+1]),v=point(b,rings[j+1])
    const first=xyz.length,shade=.45+.16*j+r()*.22
    tri(p,u,q,leaf,shade)
    if(j<rings.length-2)tri(q,u,v,leaf,shade)
    for(let k=first;k<xyz.length;k+=3)rounded.push(k,xyz[k],Math.max(.14,(xyz[k+1]-.52)*2),xyz[k+2])
   }
  }else for(let i=0;i<92;i++){
   const a=i*2.4,t=.12+.88*r(),root=point(a,t)
   const dir=new V(Math.cos(a)*.06,.11,Math.sin(a)*.08)
   const bud=root.clone().add(dir)
   tri(root.clone().addScaledVector(dir,-.58),root.clone().add(new V(.012,-.04,0)),bud,bark)
   for(let j=0;j<3;j++){
    const angle=a+j*2.18+r()*.62,dx=Math.cos(angle),dz=Math.sin(angle)
    const base=bud.clone().addScaledVector(dir,-.24*j),length=.109+.068*r()
    const mid=base.clone().add(new V(dx*.34,.37,dz*.54).multiplyScalar(length))
    const tip=base.clone().add(new V(dx*.66,.66-j*.25,dz).multiplyScalar(length))
    const cross=new V(-dz*.17,-.05,dx*.29).multiplyScalar(length)
    const first=xyz.length,shade=(1.64-.31*j)*(.59+.81*r())
    leaves.push(first/3)
    tri(base,mid.clone().sub(cross),tip,leaf,shade)
    tri(base,tip,mid.add(cross),leaf,shade)
    for(let k=first;k<xyz.length;k+=3)rounded.push(k,dx*.6,.86,dz*.6)
   }
  }
 }else if(kind==='ginger'){
  // Long folded leaves in a fan on both sides of a curved pseudostem.
  // The folded edge and hanging tip cast real silhouettes at the verge.
  for(let j=0;j<3;j++){
   const a=j*2.4,axis=new V(Math.cos(a),0,Math.sin(a))
   const start=axis.clone().multiplyScalar(.14)
   const tip=start.clone().addScaledVector(axis,.31).addScaledVector(up,.67+.45*r())
   const side=new V(-axis.z,0,axis.x)
   tri(start.clone().addScaledVector(side,-.028),start.clone().addScaledVector(side,.028),tip,bark)
   for(let k=0;k<6;k++){
    const root=start.clone().lerp(tip,.32+k*.13)
    const dir=axis.clone().multiplyScalar(.67).addScaledVector(side,(k%2?1:-1)*(.52+r()*.6)).normalize()
    const len=.64+r()*.39-.045*k
    const rib=root.clone().addScaledVector(dir,len*.54).addScaledVector(up,.12+.057*k)
    const end=root.clone().addScaledVector(dir,len).addScaledVector(up,-.19+.096*k)
    const col=new T.Color(k>3?0x81b643:variant?0x408443:0x287850)
    for(const sign of [-1,1]){
     const fold=rib.clone().add(new V(-dir.z*sign,-.49,dir.x*sign).multiplyScalar(.12*len))
     tri(root,rib,fold,col,.66+.08*k)
     tri(fold,rib,end,col,.89+.075*k)
    }
   }
  }
 }else if(kind==='grass'||kind==='rice'){
  const rice=kind==='rice'
  for(let i=0;i<11;i++){
   const a=r()*tau,v=new V(Math.cos(a),0,Math.sin(a))
   const base=v.clone().multiplyScalar(r()*(rice?.16:.38))
   const len=rice?.54+r()*.26:.19+r()*.38,lean=rice?.09+r()*.09:.08+r()*.33
   const side=new V(-v.z,0,v.x).multiplyScalar(.009+r()*.017)
   const mid=base.clone().addScaledVector(v,lean*.29).addScaledVector(up,len*.63)
   const tip=base.clone().addScaledVector(v,lean).addScaledVector(up,len)
   const c=new T.Color().setHSL(.201+.081*r(),.48+.24*r(),.174+.13*r())
   const left=mid.clone().addScaledVector(side,-.64),right=mid.clone().addScaledVector(side,.64)
   const first=xyz.length
   if(detail&&!rice){
    // The outer verge carries the same density with one triangle per blade.
    tri(base.clone().sub(side),tip,base.add(side),c,.96)
   }else{
    tri(base,left,right,c,.81)
    tri(left,tip,right,c,1.08)
   }
   for(let k=first;k<xyz.length;k+=3)rounded.push(k,v.x*.53,.8,v.z*.53)
   if(rice&&i%4===0){
    // A bent panicle with yellow-green spikelets on alternating sides.
    const stem=tip.clone().addScaledVector(v,.07).addScaledVector(up,.06)
    const seed=new T.Color(0xdab558)
    tri(tip,stem.clone().sub(side),stem.clone().add(side),seed)
    for(let k=0;k<3;k++){
     const end=stem.clone().addScaledVector(v,.046).addScaledVector(up,-.012-.017*k)
     tri(stem,end,end.clone().addScaledVector(side,k%2?1.6:-1.6).addScaledVector(up,-.024),seed,1.1-.12*k)
     stem.copy(end)
    }
   }
  }
 }else if(kind==='flowers'){
  for(let i=0;i<7;i++){
   const foot=new V((r()-.5)*.61,0,(r()-.5)*.61)
   const top=foot.clone().add(new V(r()*.24-.12,.37+r()*.39,r()*.24-.12))
   tri(foot,top,foot.clone().add(new V(.014,0,.01)),leaf)
   const petal=new T.Color([0xfff2cc,0xffb321,0xe84c6f][variant%3])
   for(let j=0;j<5;j++){
    const q=j*tau/5
    const edge=(angle:number)=>top.clone().add(new V(.069*Math.cos(angle),.035,.069*Math.sin(angle)))
    tri(top,edge(q-.53),edge(q+.53),petal,1.36)
   }
  }
 }else{
  crown(new V(0,.49,0),1.02,.78)
  crown(new V(.52,.51,.34),.71,.62)
 }
 let g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
 const short=kind==='grass'||kind==='rice'||kind==='flowers'
 const bend=new Float32Array(xyz.length/3)
 for(let i=0;i<bend.length;i++){
  const y=Math.max(0,xyz[i*3+1])
  bend[i]=short?y*y*.34:kind==='shoots'||kind==='hedge'?y*y*.043:Math.min(1,y*y/115)*(kind==='palm'?1.05:.68)
 }
 g.setAttribute('bend',new T.BufferAttribute(bend,1))
 if(detail&&!short){
  const uv=new Float32Array(bend.length*2)
  for(const start of leaves)uv.set([.5,0,0,.5,.5,1,.5,0,.5,1,1,.5],start*2)
  g.setAttribute('uv',new T.BufferAttribute(uv,2))
 }
 g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
 g.computeVertexNormals()
 const normals=g.getAttribute('normal')
 for(let i=0;i<rounded.length;i+=4)normals.setXYZ(rounded[i]/3,rounded[i+1],rounded[i+2],rounded[i+3])
 if(rounded.length){
  const unindexed=g
  g=mergeVertices(unindexed)
  unindexed.dispose()
 }
 g.userData.lowPlant=short||kind==='hedge'||kind==='shoots'||kind==='vergeBush'||kind==='ginger'
 g.userData.kind=kind
 shapes.set(key,g)
 return g
}

// A city spawn can have no meadow in view until the far side of a flyover.
// Compile with the same instance attributes and shadow settings as real grass.
export function grassSamples(low:boolean){
 return [verge,low?shortBlades:blades,shoots].map(material=>{
  const mesh=new T.InstancedMesh(material===shoots?plant('shoots',true,0):plant('grass',false,0),material,1)
  mesh.setColorAt(0,new T.Color())
  mesh.layers.set(1);mesh.receiveShadow=true
  return mesh
 })
}

type PlantSet={matrices:T.Matrix4[],tints:T.Color[],roots:number[]}
function plantBatch(geo:T.BufferGeometry,mat:T.Material,set:PlantSet,outer:number,inner=0){
 const mesh=new T.InstancedMesh(geo,mat,set.matrices.length)
 mesh.renderOrder=12
 set.matrices.forEach((m,i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,set.tints[i])})
 if(geo.userData.lowPlant)mesh.layers.set(1)
 mesh.userData.radius=outer
 mesh.userData.inner=inner
 // Retain the uncompacted order across camera changes and origin shifts.
 mesh.userData.source={...set,indices:Uint32Array.from(set.matrices,(_,i)=>i)}
 return mesh
}

export function* grove(atlas:Atlas,ox:number,oz:number,detail:boolean,low:boolean){
 const r=random(ox*537+oz*7183)
 const g=new T.Group(),m=new T.Matrix4(),q=new T.Quaternion(),v=new V()
 const sets=new Map<T.BufferGeometry,PlantSet>()
 function add(kind:string,x:number,z:number,y:number,size:number,angle:number,ratio=1,height=size,buried=.21){
  const solid=kind==='tree'||kind==='palm'
  const geo=plant(kind,detail,Math.abs(Math.floor(x+z))%(kind==='tree'?4:kind==='flowers'?3:2))
  let set=sets.get(geo)
  if(!set){set={matrices:[],tints:[],roots:[]};sets.set(geo,set)}
  if(solid)set.roots.push(y+buried)
  q.setFromAxisAngle(up,angle)
  m.compose(v.set(x-ox,y,z-oz),q,new V(size*ratio,height,size*(.86+Math.abs(Math.sin(x))*.28)))
  set.matrices.push(m.clone())
  const shade=.72+.38*Math.abs(Math.sin(z*7+x*.19))
  const warm=.22*Math.sin(x*.28+z*.14)
  const coolShift=kind==='tree'||kind==='palm'?.07*Math.cos(x*.13-z*.21):0
  set.tints.push(new T.Color(shade*(1+warm-coolShift),shade*(1.02+coolShift*.6),shade*(.94-warm+coolShift*1.2)))
 }
 const registry=new SpacingRegistry(16)
 const mapped=atlas.trees?.[Math.floor(ox/128)+'_'+Math.floor(oz/128)]??[]
 // Palai forecourt. The palms and flowering borders flank the steps
 // in the street photograph. Their precise positions are estimates.
 if(Math.abs(ox-74636)<150&&Math.abs(oz-32425)<150){
  for(const side of [-1,1])for(let i=0;i<12;i++){
   const d=1.6+i*.61,u=side*(6.95+i*.25)
   const x=74635.75+.289*u-.957*d,z=32424.65+.957*u+.289*d
   if(x<ox||x>=ox+128||z<oz||z>=oz+128||atlas.blocked(x,z)||atlas.road(x,z).edge<1)continue
   const y=atlas.surface(x,z)-.22
   add('bush',x,z,y,1.18+.19*Math.cos(i),i)
   if(detail)add('flowers',x,z,y+.38,1.6,i)
   if(i===9)add('palm',x,z,y,1.17+.14*side,i)
  }
 }
 // The Palai college photograph shows low flowering beds beyond the
 // entrance canopy. Follow the mapped wall and leave a clear door approach.
 if(Math.abs(ox-79652)<150&&Math.abs(oz-30253)<150){
  for(const side of [-1,1])for(let k=0;k<9;k++){
   const u=side*(3.45+k*.65),d=6.55+.13*(k-4)**2
   const x=79652.25+.982*u-.188*d,z=30246.45+.188*u+.982*d
   if(x<ox||x>=ox+128||z<oz||z>=oz+128||atlas.blocked(x,z)||atlas.water(x,z)||atlas.road(x,z).edge<1.35)continue
   const y=atlas.surface(x,z)-.18
   add('bush',x,z,y,.81+.14*Math.cos(k),k)
   if(detail)add('flowers',x,z,y+.27,1.43,k)
  }
 }
 // Research Square, Amal Jyothi. The photograph shows bushes either
 // side of the covered entry and tall trees towards the ends of the wings.
 if(Math.abs(ox-90323)<155&&Math.abs(oz-52242)<155){
  for(const side of [-1,1])for(let j=0;j<=9;j++){
   const u=side*(4.6+j*.87),d=3.8+Math.sin(j*.39)*1.2
   const x=90322.65+.806*u-.591*d,z=52242.55-.591*u-.806*d
   if(x<ox||x>=ox+128||z<oz||z>=oz+128||atlas.blocked(x,z)||atlas.water(x,z)||atlas.road(x,z).edge<1.25)continue
   const y=atlas.surface(x,z)-.21
   if(j===9){
    if(!mapped.some(([X,Z])=>Math.hypot(X-x,Z-z)<4))add('tree',x,z,y,.93,j,1,1.32)
   }else{
    add('bush',x,z,y,.82+.17*Math.sin(j),j)
    if(detail)add('flowers',x,z,y+.39,1.12,j)
   }
  }
 }
 for(const [x,z,kind,height] of mapped){
  if(atlas.road(x,z).edge<.85||atlas.blocked(x,z)||atlas.water(x,z))continue
  const observed=height||atlas.satellite?.canopy(x,z)
  if(kind==='tree'||kind==='palm')registry.forceInsert(x,z,kind==='palm'?.85:1.05,kind)
  add(kind,x,z,atlas.surface(x,z)-.5,1,variation(x,z)*tau,1,observed?clamp(observed/12,.38,2.3):1,.5)
 }
 // Orchard rows are aligned to the world grid across streaming boundaries.
 for(let i=4;i<128;i+=8)for(let j=4;j<128;j+=8){
  const x=ox+i+variation(ox+i,oz+j)*1.8,z=oz+j+variation(oz+j,ox+i)*1.8
  const use=atlas.landuse(x,z)
  if(!['palm','rubber'].includes(use)||atlas.road(x,z).edge<2||atlas.water(x,z)||atlas.blocked(x,z))continue
  const kind=use==='rubber'?'tree':'palm'
  const scale=.88*(.85+.31*variation(x,z)),canopy=atlas.satellite?.canopy(x,z)
  registry.forceInsert(x,z,kind==='palm'?.85:1.05,kind)
  add(kind,x,z,atlas.surface(x,z)-.42,scale,variation(z,x)*tau,1,canopy&&canopy>=4?clamp(canopy/12,.4,2.3):scale,.42)
 }
 // Gather street lamp & planter sites before infill so random trees/palms
 // never clip poles, lamps, or raised planters while keeping near/far identical.
 const roads=new Set<Segment>()
 for(let i=-32;i<=160;i+=32)for(let j=-32;j<=160;j+=32)
  for(const s of atlas.at(ox+i,oz+j).roads)if(!(s.road[2]&12))roads.add(s)
 const placed:{x:number,z:number,y:number,angle:number,dx:number,dz:number,lamp:boolean}[]=[]
 for(const site of vergeSites(atlas,roads,ox,oz)){
  const {x,z,lamp}=site
  if(placed.some(p=>(p.x-x)**2+(p.z-z)**2<42)||mapped.some(([a,b])=>(a-x)**2+(b-z)**2<10))continue
  placed.push(site)
  if(lamp)registry.forceInsert(x,z,.65,'lamp')
  else if((atlas.satellite?.canopy(x,z)??0)<=3)registry.forceInsert(x,z,1.15,'planter')
 }
 // Rows retain the same origin across 128 m tiles. The crop is mapped,
 // but the row direction and spacing are estimates. Fast mode thins rows.
 for(const crop of ['banana','coffee']){
  if(!atlas.hasPlot?.(ox,oz,crop))continue
  const banana=crop==='banana',step=(banana?2:2.5)*(low?2:1),stride=(banana?3:2.5)*(low?2:1)
  let count=0
  for(let X=Math.ceil(ox/step)*step;X<ox+128;X+=step)
   for(let Z=Math.ceil(oz/stride)*stride;Z<oz+128;Z+=stride){
    if(++count%128===0)yield
    if(atlas.landuse(X,Z)!==crop||atlas.road(X,Z).edge<2||atlas.water(X,Z)||atlas.blocked(X,Z))continue
    const scale=(banana?1:1.36)*(.85+.31*variation(X,Z))
    add(banana?'banana':'bush',X,Z,atlas.surface(X,Z)-.24,scale,variation(Z,X)*tau)
   }
 }
 // The strongest height near a candidate better locates the crown than
 // a random point at its edge. Keep the same budget and cell ownership
 // on both detail levels. Mapped trees and plantations were placed above.
 const occupied=new Uint8Array(32*32),peaks=atlas.satellite?.crowns?.(ox,oz)??[]
 for(let i=0;i<=(low?98:156);i++){
  if(i%64===63)yield
  let x=ox+128*r(),z=oz+128*r()
  const choice=r(),size=.65+r()*.65,theta=r()*tau
  const peak=peaks[i]
  if(peak){x=peak.x;z=peak.z}
  let canopy=peak?.height??atlas.satellite?.canopy(x,z),cell=-1
  if(canopy!==undefined){
   if(canopy<2)continue
   const u=Math.floor((x-ox)/4),v=Math.floor((z-oz)/4)
   let a=u,b=v
   if(!peak&&canopy>=4){
    for(let col=Math.max(0,u-1);col<=Math.min(31,u+1);col++)
     for(let row=Math.max(0,v-1);row<=Math.min(31,v+1);row++){
      if(col===u&&row===v)continue
      const y=atlas.satellite.canopy(ox+4*col+2,oz+4*row+2)
      if(y!==undefined&&y>canopy){canopy=y;a=col;b=row}
     }
    x+=4*(a-u);z+=4*(b-v)
   }
   cell=a+32*b
   if(occupied[cell])continue
  }
  const roadInfo=atlas.road(x,z),edge=roadInfo.edge
  if(edge<1.9||atlas.water(x,z))continue
  const use=atlas.landuse(x,z)
  if(atlas.blocked(x,z)||!['','u','f','scrub'].includes(use)||mapped.some(([a,b])=>(a-x)**2+(b-z)**2<20))continue
  const forest=use==='f'
  // Mapped trees take priority. For infill, vary density with measured
  // vegetation, especially coconut gardens inside residential polygons.
  const pixel=canopy===undefined?atlas.satellite?.sample(x,z):undefined
  const green=pixel?clamp((pixel.ndvi-.22)/.5,0,1):undefined
  const density=canopy!==undefined?(forest?.92:use==='u'?.52:.73):
   forest?.46+.54*(green??1):use==='u'?.025+.33*(green??.1):.13+.52*(green??.4)
  if(!peak&&choice<1-density)continue
  const y=atlas.surface(x,z)
  const short=canopy!==undefined?canopy<4:choice>.82&&use!=='u'
  // Tall, connected crowns in a town should not all become coconut
  // palms. Use the surrounding height cells as a crown-width estimate.
  // Keep isolated peaks slender and retain the existing broadleaf budget.
  let broad=false
  if(use==='u'&&y<110&&canopy!==undefined&&canopy>=7&&i<=39&&edge>=4.7){
   const threshold=canopy*.67
   const high=(u:number,v:number)=>Number((atlas.satellite.canopy(u,v)??0)>=threshold)
   broad=high(x-4,z)+high(x+4,z)+high(x,z-4)+high(x,z+4)>=3
  }
  const kind=use==='scrub'||edge<(peak?2.7:4)||short?'bush':!broad&&y<110&&(peak||choice<.72||use==='u')?'palm':'tree'
  if(kind==='tree'&&(i>(forest?86:39)||edge<4.7))continue
  if(kind==='bush'&&i>94)continue
  // Enforce road-class clearance on real mapped segments and prevent infill
  // trunks/canopies from overlapping lamps, planters, mapped trees, or each other.
  if(roadInfo.s&&edge<treeRoadClearance(kind,roadInfo.s.road[1],roadInfo.s.road[2]))continue
  const crownRadius=kind==='bush'?.5:kind==='palm'?.9:1.1
  if(!registry.canPlace(x,z,crownRadius,kind))continue
  registry.forceInsert(x,z,crownRadius,kind)
  const scale=size*(kind==='bush'?1.35:.96)
  const height=canopy!==undefined&&kind!=='bush'?clamp((canopy+.65)/12,.4,2.4):scale
  if(cell>=0)occupied[cell]=1
  add(kind,x,z,y-(kind==='bush'?.36:.75),scale,theta,1,height,.75)
 }
 const lamps:T.Matrix4[]=[],pots:T.Matrix4[]=[]
 const fixed=new Barriers()
 for(const site of placed){
  const {x,z,y,angle,dx,dz,lamp}=site
  if(lamp){
   if(!detail){
    lamps.push(new T.Matrix4().makeRotationY(angle).setPosition(x-ox,y,z-oz))
   }
   continue
  }
  // Keep measured trees clear. Raised beds are decorative and fitted
  // to the width of the paved verge.
  if((atlas.satellite?.canopy(x,z)??0)>3)continue
  if(!detail){
   pots.push(new T.Matrix4().makeRotationY(angle).setPosition(x-ox,y,z-oz))
   fixed.add(x-dx*.73,z-dz*.73,x+dx*.73,z+dz*.73,.44,y,y,y+.38)
  }
  const theta=variation(x,z)*tau
  // A small ornamental palm fits inside a wide planter. Allow room for
  // the fronds without overhanging either a lane or a nearby building.
  if(theta>1.8&&![[-2,0],[2,0],[0,-2],[0,2]].some(([u,v])=>atlas.blocked(x+u,z+v))){
   add('palm',x,z,y+.12,.37,theta,1,.42+.13*variation(z,x),.19)
  }
  for(const side of [-1,1])add('bush',x+dx*side*.49,z+dz*side*.49,y+.19,.55,theta+side,.9,.69)
  if(detail){
   add('ginger',x,z,y+.24,.98,theta)
   for(const side of [-1,1])add('flowers',x+dx*side*.59,z+dz*side*.59,y+.54,.85,theta)
  }
 }
 if(pots.length)g.userData.fixtures=fixed
 if(lamps.length)g.add(streetFurniture(true,lamps))
 if(pots.length)g.add(streetFurniture(false,pots))
 if(detail){
  // Sample both verges in metres along each mapped segment. A common seed
  // for each segment preserves plant positions as the next block streams in.
  for(const s of roads){
   const rng=random(s.road[4]^Math.round(s.x*10)^Math.round(s.z*10))
   for(let t=0;t<s.length;t+=low?1.3:.58)for(const sign of [-1,1]){
    if(sign===-1&&t%32<(low?1.3:.58))yield
    const along=Math.min(s.length,t+rng()*.38),gap=.83+rng()*1.46
    const side=sign*(roadWidth(s.road,s.index,along/s.length)*.5+gap)
    const x=s.x+s.dx*along-s.dz*side,z=s.z+s.dz*along+s.dx*side
    const n=rng(),theta=rng()*tau
    if(x<ox||x>=ox+128||z<oz||z>=oz+128)continue
    const use=atlas.landuse(x,z)
    if(use==='yard'||use==='pitch'||use==='u'||atlas.road(x,z).edge<.69||atlas.water(x,z)||atlas.blocked(x,z))continue
    const y=atlas.surface(x,z)-.21
    if(gap>1.35&&paddy(use,y))continue
    const bloom=Math.sin(x*.45+Math.sin(z*.8))+Math.sin(z*.32)>.34
    if(bloom&&n<.72)add('flowers',x,z,y,.83+n*.68,theta)
    if(gap>1.7&&n<.38)add(n<.15?'ginger':'vergeBush',x,z,y-.11,.69+n*.97,theta)
    add('grass',x,z,y,.9+n*.82,theta)
   }
  }
  // Plant staggered contour rows on cultivated upland plots.
  for(let i=0;i<128;i+=low?6:4)for(let j=0;j<128;j+=low?5:3){
   if(j===0&&i%16===0)yield
   const x=ox+i,z=oz+j+Math.sin(x*.065)*2
   const use=atlas.landuse(x,z)
   if(use!=='t'||atlas.road(x,z).edge<(low?3.4:2.4)||atlas.blocked(x,z)||atlas.water(x,z))continue
   const y=atlas.surface(x,z)-.31,size=1+.14*r(),angle=.12*Math.cos(x*.065),ratio=low?2.5:1.78
   add('hedge',x,z,y,size,angle,ratio)
   add('shoots',x,z,y,size,angle,ratio)
  }
  for(let i=0;i<(low?540:1640);i++){
   if(i%96===95)yield
   const x=ox+128*r(),z=oz+128*r(),edge=atlas.road(x,z).edge
   if(edge<1.05||edge>8&&i%2!==0||atlas.water(x,z)||atlas.blocked(x,z))continue
   const use=atlas.landuse(x,z)
   if(['u','e','yard','pitch'].includes(use))continue
   const y=atlas.surface(x,z)
   if(paddy(use,y))continue
   if(edge<5&&r()<.22)add('flowers',x,z,y-.2,.87+r()*.51,r()*tau)
   if(edge>2.2&&edge<16&&i%7===0&&use!=='t')add('ginger',x,z,y-.21,.71+r()*.56,r()*tau)
   for(let k=0;k<(low?1:2);k++)add('grass',x+r()*.7,z+r()*.6,y-.23,.6+r()*.85,r()*tau)
  }
 }
 for(const [geo,set] of sets){
  const tips=geo.userData.kind==='shoots'
  const mat=tips?shoots:geo.userData.lowPlant?verge:detail?nearTree:farTree
  // Compact both levels before submission. Exclude the middle of the
  // coarse ring where the detailed model completely covers it.
  const range=low?.66:1
  const outer=tips?31:detail?geo.userData.lowPlant?90:fadeEnd*range+13:reach.value+13
  const mesh=plantBatch(geo,mat,set,outer,detail?0:Math.max(0,fadeStart*range-13))
  mesh.castShadow=detail&&!low&&!geo.userData.lowPlant;mesh.receiveShadow=detail
  g.add(mesh)
 }
 for(const mesh of g.children){
  if(mesh instanceof T.InstancedMesh&&mesh.castShadow){
   // The colour views use a prefix of the sun's instance list. Keep the
   // full set for the orthographic shadow pass, even behind the driver.
   mesh.userData.shadowOnly=[]
   mesh.onBeforeRender=(_renderer,_scene,camera)=>{
    if(camera instanceof T.PerspectiveCamera)mesh.count-=mesh.userData.shadowOnly.length
   }
   mesh.onAfterRender=(_renderer,_scene,camera)=>{
    if(camera instanceof T.PerspectiveCamera)mesh.count+=mesh.userData.shadowOnly.length
   }
  }
 }
 g.position.set(ox,0,oz)
 g.userData.detail=detail
 return g
}


const bounds=new T.Sphere()
type PlantSpan={id:number,start:number,count:number,matrix:number,tint:number,x:number,y:number,z:number}
type GroveBatch={mesh?:T.InstancedMesh,items:T.InstancedMesh[],previous:PlantSpan[],total:number}
export type GroveBatches=Map<T.BufferGeometry,Map<T.Material,Map<number,GroveBatch>>>

// Multiple visibility sweeps can precede one submission. Keep the union of
// their edits until Three acknowledges the upload on each attribute.
function changedInstances(attr:T.InstancedBufferAttribute,start:number,end:number){
 start*=attr.itemSize;end*=attr.itemSize
 if(attr.updateRanges.length){
  const old=attr.updateRanges[0]
  start=Math.min(start,old.start);end=Math.max(end,old.start+old.count)
  attr.clearUpdateRanges()
 }
 attr.addUpdateRange(start,end-start)
 attr.needsUpdate=true
}

/** Combine compacted tile instances without recopying unchanged tile spans. */
export function batchGroves(groups:Iterable<T.Group>,root:T.Group,batches:GroveBatches){
 for(const group of groups)for(const source of group.children){
  if(!(source instanceof T.InstancedMesh)||!source.userData.source||source.userData.shadowOnly||source.castShadow||Array.isArray(source.material))continue
  source.visible=false
  if(!group.visible||!source.count)continue
  let materials=batches.get(source.geometry)
  if(!materials){materials=new Map();batches.set(source.geometry,materials)}
  let variants=materials.get(source.material)
  if(!variants){variants=new Map();materials.set(source.material,variants)}
  const variant=source.renderOrder*2**34+source.layers.mask*4+Number(source.receiveShadow)*2+Number(!!source.instanceColor)
  let batch=variants.get(variant)
  if(!batch){batch={items:[],previous:[],total:0};variants.set(variant,batch)}
  batch.items.push(source);batch.total+=source.count
 }
 for(const [geometry,materials] of batches)for(const [material,variants] of materials)for(const batch of variants.values()){
  const {items,previous,total}=batch
  let mesh=batch.mesh
  if(!total){
   if(mesh){mesh.visible=false;mesh.count=0}
   previous.length=0
   continue
  }
  if(!mesh||mesh.instanceMatrix.count<total){
   if(mesh){root.remove(mesh);mesh.dispose()}
   const first=items[0],capacity=Math.max(16,2**Math.ceil(Math.log2(total)))
   mesh=batch.mesh=new T.InstancedMesh(geometry,material,capacity)
   mesh.renderOrder=first.renderOrder
   mesh.layers.mask=first.layers.mask
   mesh.receiveShadow=first.receiveShadow
   if(first.instanceColor)mesh.instanceColor=new T.InstancedBufferAttribute(new Float32Array(capacity*3),3)
   mesh.frustumCulled=false
   root.add(mesh)
   previous.length=0
  }
  mesh.visible=true;mesh.count=total
  let slot=0,begin=total,end=0
  const out=mesh.instanceMatrix.array
  for(let i=0;i<items.length;i++){
   const source=items[i],{id,count,instanceMatrix,instanceColor}=source
   const {x,y,z}=source.parent!.position,matrix=instanceMatrix.version,tint=instanceColor?.version??-1
   const last=previous[i]
   if(!last||last.id!==id||last.start!==slot||last.count!==count||last.matrix!==matrix||last.tint!==tint||last.x!==x||last.y!==y||last.z!==z){
    begin=Math.min(begin,slot);end=slot+count
    out.set(instanceMatrix.array.subarray(0,count*16),slot*16)
    for(let j=slot*16+12;j<end*16;j+=16){out[j]+=x;out[j+1]+=y;out[j+2]+=z}
    if(instanceColor)mesh.instanceColor!.array.set(instanceColor.array.subarray(0,count*3),slot*3)
    instanceMatrix.clearUpdateRanges();instanceColor?.clearUpdateRanges()
    previous[i]={id,start:slot,count,matrix,tint,x,y,z}
   }
   slot+=count
  }
  if(begin<end){
   changedInstances(mesh.instanceMatrix,begin,end)
   if(mesh.instanceColor)changedInstances(mesh.instanceColor,begin,end)
  }
  previous.length=items.length
  items.length=0;batch.total=0
 }
}

export function trimGrove(g:T.Group,x:number,z:number,view?:T.Frustum,mirror?:T.Frustum,walls?:import('./visibility.ts').WallCuller,rear?:T.Frustum){
 const ox=x-g.userData.x,oz=z-g.userData.z
 for(const mesh of g.children){
  if(!(mesh instanceof T.InstancedMesh)||!mesh.userData.source)continue
  const {matrices,tints,indices}=mesh.userData.source
  // Compute the full bounds once, before compacting the instance buffer.
  // Three must still be able to rediscover instances when the camera turns.
  if(!mesh.boundingSphere){
   mesh.computeBoundingSphere()
   mesh.boundingSphere!.radius+=3
  }
  const shape=mesh.geometry.boundingSphere!
  const shadowOnly:number[]|undefined=mesh.userData.shadowOnly
  if(shadowOnly)shadowOnly.length=0
  const lowPlant=mesh.geometry.userData.lowPlant
  if(view&&!shadowOnly){
   // Reject a whole species batch before touching any per-instance data.
   bounds.copy(mesh.boundingSphere!)
   bounds.center.add(g.position);bounds.radius+=lowPlant?6:12
   if((lowPlant||!rear?.intersectsSphere(bounds))&&
      ((!view.intersectsSphere(bounds)&&(lowPlant||!mirror?.intersectsSphere(bounds)))||
      (!mirror&&walls?.hidden(bounds)))){
    mesh.count=0;mesh.visible=false
    continue
   }
  }
  const outer=mesh.userData.radius**2,inner=mesh.userData.inner**2
  let count=0,first=Infinity,last=-1
  const include=(i:number)=>{
   if(indices[count]!==i){
    indices[count]=i;first=Math.min(first,count);last=count
    mesh.setMatrixAt(count,matrices[i])
    if(tints)mesh.setColorAt(count,tints[i])
   }
   count++
  }
  for(let i=0;i<matrices.length;i++){
   const m=matrices[i],v=m.elements
   const d=(v[12]-ox)**2+(v[14]-oz)**2
   if(d>outer||d<inner)continue
   if(view){
    bounds.copy(shape).applyMatrix4(m)
    bounds.center.add(g.position)
    // Pad for wind and camera translation, then for the angular tolerance
    // of the cached frustum. A fixed 12 m margin dwarfs nearby shrubs.
    const padding=lowPlant?4:5.5+Math.sqrt(d)*.025
    bounds.radius+=padding
    const inRear=!lowPlant&&rear?.intersectsSphere(bounds)
    const outside=!view.intersectsSphere(bounds)&&(lowPlant||!mirror?.intersectsSphere(bounds))
    bounds.radius-=padding-(lowPlant?1:3)
    if(!inRear&&(outside||!mirror&&walls?.active&&walls.hidden(bounds))){
     shadowOnly?.push(i)
     continue
    }
   }
   include(i)
  }
  if(shadowOnly)for(const i of shadowOnly)include(i)
  mesh.count=count;mesh.visible=count>0
  if(last>=first){
   const length=last-first+1
   mesh.instanceMatrix.addUpdateRange(first*16,length*16)
   mesh.instanceMatrix.needsUpdate=true
   if(mesh.instanceColor){
    mesh.instanceColor.addUpdateRange(first*3,length*3)
    mesh.instanceColor.needsUpdate=true
   }
  }
 }
}

// The distant forest is a continuous, world-aligned canopy. Its small-scale
// relief comes from a 3D scalar field even where triangles are several metres
// across. Overlapping samples at tile boundaries keep lighting continuous.
const distantMaterial=new T.MeshStandardNodeMaterial({vertexColors:true,side:T.DoubleSide})
distantMaterial.envNode=roughSky
const farLimit=reach.mul(7)
const groundDistance=positionLocal.xz.add(modelPosition.xz).sub(viewer.xz).length()
const forestCoverage=smoothstep(reach.mul(.5),reach.mul(.88),groundDistance)
 .mul(smoothstep(farLimit.mul(.7),farLimit,groundDistance).oneMinus())
// Sink the forest surface under the hillside at both edges. A screen-space
// discard produces a conspicuous repeating dot pattern after upscaling.
distantMaterial.positionNode=positionLocal.sub(vec3(0,forestCoverage.oneMinus().mul(31),0))
// Exactly three and eleven repeats per 512 m cell. Sampling the
// undeformed mesh avoids a travelling texture during the horizon fade.
const canopyNoise=texture3D(field,positionGeometry.mul(3/512)).r
 .add(texture3D(field,positionGeometry.mul(11/512)).r.mul(.64))
const density=attribute('density','float')
// Break up the long, straight edge of a forest cell. Depth is written
// only by solid geometry, with the finer terrain continuing below.
distantMaterial.maskNode=density.add(canopyNoise.mul(.22)).greaterThan(.39)
distantMaterial.colorNode=mix(vec3(.69,.83,1.09),vec3(1.39,1.28,.81),smoothstep(.59,1.09,canopyNoise))
 .mul(mix(vec3(1.84,1.31,.98),vec3(1),smoothstep(.22,.93,density)))
distantMaterial.aoNode=canopyNoise.mul(.22).add(.55)
distantMaterial.roughnessNode=float(.99).sub(canopyNoise.mul(.1)).sub(plantWetness.mul(.16))
function variation(i:number,j:number){
 let n=Math.imul(i,1597334677)^Math.imul(j,3812015801)
 n=Math.imul(n^(n>>>16),0x21f0aaad)
 return ((n^(n>>>15))>>>0)/4294967296
}
export function* woods(atlas:Atlas,ox:number,oz:number,low:boolean){
 const group=new T.Group(),n=low?24:48,spacing=512/n
 const points:number[]=[],colors:number[]=[],cover:number[]=[],indices:number[]=[]
 const palms:T.Matrix4[]=[]
 const stride=low?2:3
 for(let i=0;i<=n;i++)for(let j=0;j<=n;j++){
  // A 512 m patch samples up to 2,401 terrain and canopy locations.
  // Yield between row pairs so the driver can keep steering while it loads.
  if(!j&&i%2)yield
  const x=ox+i*spacing,z=oz+j*spacing
  const noise=variation(x,z),h=atlas.height(x,z)
  const use=atlas.coverCode(x,z)
  // WorldCover also maps coconut groves on the low coastal plain. Dropping
  // every forest below 6 m left the horizon bare beyond the last palm.
  const pixel=atlas.satellite?.sample(x,z)
  const measured=atlas.satellite?.canopy(x,z)
  const dense=(measured===undefined?use===10&&(pixel?.ndvi??1)>.23:measured>=4&&use!==80)&&!['yard','pitch'].includes(atlas.landuse(x,z))
  const upland=clamp((h-4)/21,0,1)
  const crown=7.9+noise*3.5+1.43*Math.sin(x*.087+Math.cos(z*.083))
  // Limit lowland canopy height where individual palm crowns are drawn.
  // A high return can be a single emergent tree. Let it influence a
  // stand's height without lifting an entire 10–21 m cell to its tip.
  const height=measured===undefined?crown:clamp(measured*.68+crown*.23,0,15.5)
  const y=h+(dense?2+noise*2.4+upland*(height-2-noise*2.4):-.85)
  if(dense&&upland<1&&i<n&&j<n&&i%stride===0&&j%stride===0){
   const px=(i+noise*stride)*spacing,pz=(j+variation(z,x)*stride)*spacing
   const tree=atlas.satellite?.canopy(ox+px,oz+pz)
   const X=ox+px,Z=oz+pz
   if((tree===undefined?atlas.coverCode(X,Z)===10:tree>=5)&&atlas.coverCode(X,Z)!==80&&
      !atlas.water(X,Z)&&!atlas.blocked(X,Z)&&!['yard','pitch'].includes(atlas.landuse(X,Z))&&atlas.road(X,Z).edge>1.9){
    const m=new T.Matrix4().makeRotationY(noise*tau)
    m.scale(new V(1.12,tree===undefined?.73+.57*variation(x+17,z):clamp(tree/12,.45,2.25),1.1))
    m.setPosition(px,atlas.height(ox+px,oz+pz)-.46,pz)
    palms.push(m)
   }
  }
  points.push(i*spacing,y,j*spacing)
  const light=.55+noise*.44+variation(z,x)*.37
  colors.push((.026+(pixel?.r??.04)*.32)*light,(.106+(pixel?.g??.08)*.58)*light,(.055+(pixel?.b??.04)*.34)*light)
  cover.push(dense?1:0)
  const k=i*(n+1)+j
  if(i*j&&(cover[k]||cover[k-1]||cover[k-n-1]||cover[k-n-2])){
   indices.push(k-n-2,k-n-1,k,k-n-2,k,k-1)
  }
 }
 if(indices.length){
  // Break up the upland skyline with irregular crowns growing out of the
  // continuous canopy. Share its texture, fade, index buffer and draw call.
  // The same 32 m lattice survives a quality change.
  for(let i=0;i<16;i++)for(let j=0;j<16;j++){
   const x=ox+i*32,z=oz+j*32,r=variation(x+7,z+13)
   if(r<(low?.66:.33))continue
   const px=(i+r)*32,pz=(j+variation(z+9,x))*32
   const k=Math.round(px/spacing)*(n+1)+Math.round(pz/spacing)
   if(!cover[k]||points[3*k+1]<26)continue
   const y=points[3*k+1],width=4+r*4,tall=3.2+variation(x,z)*5.1
   const tip=cover.length
   for(let v=-1;v<6;v++){
    const angle=r*tau+v*tau/6,top=v<0
    const radius=top?0:width*(.86+.29*variation(x+v,z))
    points.push(px+radius*Math.cos(angle),y+(top?tall:-2.8),pz+radius*Math.sin(angle))
    const light=top?1.26:.71
    colors.push(colors[k*3]*light,colors[k*3+1]*light,colors[k*3+2]*light)
    cover.push(1)
    if(!top)indices.push(tip,tip+1+(v+1)%6,tip+1+v)
   }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geo.setAttribute('density',new T.Float32BufferAttribute(cover,1))
  geo.setIndex(indices);geo.computeVertexNormals()
  const forest=new T.Mesh(geo,distantMaterial)
  forest.renderOrder=11
  group.add(forest)
 }
 if(palms.length){
  const mesh=new T.InstancedMesh(plant('skyline',false,1),skylineTree,palms.length)
  palms.forEach((m,i)=>mesh.setMatrixAt(i,m))
  group.add(mesh)
 }
 return group
}

// Invert the field coordinates used in the soil shader. Own each hill of
// rice at its final position, including the slight stagger along the row.
function riceHills(atlas:Atlas,ox:number,oz:number,low:boolean,set:PlantSet,transform:T.Object3D){
 const {width,length,row,stride,skew}=ricePlot
 const a=ox+oz*skew,b=oz-ox*skew,det=1+skew*skew
 const angle=-Math.atan(skew)
 for(let i=Math.floor(a/row);i<Math.ceil((a+16*(1+skew))/row);i++){
  const u=(i+.5)*row
  if(Math.abs(u-width*(Math.floor(u/width)+.5))<1.35)continue
  for(let j=Math.floor((b-16*skew)/stride);j<Math.ceil((b+16)/stride);j++){
   if(low&&(i+j)%2!==0)continue
   const v=(j+.38+.24*variation(i,j))*stride
   if(Math.abs(v-length*(Math.floor(v/length)+.5))<1.35)continue
   const x=(u-skew*v)/det,z=(v+skew*u)/det
   if(x<ox||x>=ox+16||z<oz||z>=oz+16)continue
   const use=atlas.landuse(x,z)
   if(use!=='i'&&use!=='a'||atlas.road(x,z).edge<2||atlas.blocked(x,z)||atlas.water(x,z))continue
   const h=atlas.surface(x,z,-Infinity)
   if(!paddy(use,h))continue
   const maturity=riceMaturity(u,v),size=variation(j,i+11),gold=maturity**3
   transform.position.set(x-ox,h-.36,z-oz)
   transform.rotation.set(0,angle+(size-.5)*.8,0)
   transform.scale.set(.95,1.15+.25*maturity+.21*size,1.54)
   transform.updateMatrix()
   set.matrices.push(transform.matrix.clone())
   const light=.86+.35*variation(i+19,j)
   set.tints.push(new T.Color(light*(.93+.71*gold),light*(1.16-.33*gold),light*.62))
  }
 }
}

// Clump geometry is shared. Only the 16 m squares near the driver carry
// individual blades, so the cost stays bounded for long drives.
export function meadow(atlas:Atlas,ox:number,oz:number,low:boolean){
 const g=new T.Group(),r=random(ox*53+oz*385+47),transform=new T.Object3D()
 const n=low?98:250
 const sets:PlantSet[]=[{matrices:[],tints:[],roots:[]},{matrices:[],tints:[],roots:[]}]
 let rice=false
 for(let i=0;i<n;i++){
  const x=ox+r()*16,z=oz+r()*16
  const use=atlas.landuse(x,z)
  if(use==='i'||use==='a'&&paddy(use,atlas.surface(x,z,-Infinity))){rice=true;continue}
  if(use==='yard'||use==='pitch'||use==='e'||use==='u'||use==='t'||use==='wetland'||atlas.road(x,z).edge<1.25||atlas.blocked(x,z)||atlas.water(x,z))continue
  const height=.63+.18*Math.sin(x*.58+z*.35)+r()*.37
  transform.position.set(x-ox,atlas.surface(x,z)-.22,z-oz)
  transform.rotation.set(0,r()*tau,0);transform.scale.set(1.25,height,1.25);transform.updateMatrix()
  sets[0].matrices.push(transform.matrix.clone())
  const light=.72+r()*.51
  sets[0].tints.push(new T.Color(light*.93,light*1.05,light*.87))
 }
 if(rice)riceHills(atlas,ox,oz,low,sets[1],transform)
 for(const [i,set] of sets.entries())if(set.matrices.length){
  // Include the entire vertex fade plus clump width and camera travel.
  const mesh=plantBatch(plant(i?'rice':'grass',false,0),low?shortBlades:blades,set,(low?26:39)+4)
  mesh.receiveShadow=true
  g.add(mesh)
 }
 return g
}
