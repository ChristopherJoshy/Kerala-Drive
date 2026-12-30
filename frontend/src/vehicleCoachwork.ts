import {Assembly,type Finish,type Vec} from './vehicleSurfaces.ts'
import type {ColorRepresentation} from 'three/webgpu'

export type Style='rally'|'roadster'|'tourer'|'trail'|'wedge'|'pickup'|'camper'|'classic'|'electric'|'street'|'commuter'|'van'|'cargo'|'taxi'
 |'bubble'|'estate'|'expedition'|'targa'|'electricGT'|'prototype'
export type Shape={
 style:Style,width:number,length:number,height:number,belt:number,wheel:number,
 /** Front glass foot, front roof edge, rear roof edge, rear glass foot. */
 cabin:readonly[number,number,number,number],
 color:ColorRepresentation,accent:ColorRepresentation
}

type Profile=[noseDrop:number,tailDrop:number,corner:number,pinch:number,haunch:number,crown:number]
const profiles:Record<Style,Profile>={
 rally:[.108,.035,.174,.071,.047,.049],roadster:[.124,.039,.217,.083,.065,.065],
 tourer:[.106,.055,.169,.083,.074,.048],trail:[.044,.027,.120,.033,.061,.028],
 wedge:[.153,.049,.081,.088,.082,.027],pickup:[.034,.032,.077,.016,.016,.025],
 camper:[.055,.044,.139,.026,.021,.041],classic:[.041,.049,.115,.036,.026,.044],
 electric:[.148,.069,.219,.043,.041,.053],street:[.124,.052,.136,.069,.058,.042],
 commuter:[.117,.064,.182,.038,.035,.044],van:[.047,.052,.104,.018,.025,.035],
 cargo:[.024,.020,.089,.020,.031,.027],taxi:[.103,.062,.134,.029,.024,.036],
 bubble:[.083,.098,.218,.028,.018,.08],estate:[.121,.029,.15,.048,.045,.037],
 expedition:[.061,.039,.101,.021,.073,.038],targa:[.13,.076,.218,.083,.078,.055],
 electricGT:[.16,.134,.25,.087,.057,.046],prototype:[.148,.061,.103,.14,.116,.031]
}

const clamp=(t:number)=>Math.min(1,Math.max(0,t))
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t
const smooth=(t:number)=>clamp(t)**2*(3-2*clamp(t))
export const isSport=(style:Style)=>['rally','roadster','street','tourer','wedge','electric','estate','targa','electricGT','prototype'].includes(style)
export const isVan=(style:Style)=>['camper','van','pickup','cargo'].includes(style)
export const openCabin=(style:Style)=>style==='roadster'||style==='targa'
export const electricBody=(style:Style)=>style==='electric'||style==='electricGT'||style==='bubble'
export const highClearance=(style:Style)=>style==='trail'||style==='expedition'

export function coachwork(s:Shape,axles:readonly number[]){
 const {style,width,length,belt,wheel,cabin}=s
 const H=width*.5,L=length*.5
 const [nose,tail,corner,pinch,hips,crown]=profiles[style]
 const [front,,,rear]=cabin.map(t=>t*L)
 const arch=wheel+(isSport(style)?.035:.047)
 const sill=highClearance(style)?.49:wheel*(isSport(style)?.69:.75)
 const hood=(z:number)=>{
  const t=z/L
  return belt-nose*smooth((-t-.57)/.43)-tail*smooth((t-.73)/.27)
   +(style==='prototype'?.035*Math.exp(-Math.pow((t-.44)/.22,2)):0)
 }
 const face=(sign:number,x:number,y:number)=>sign*(L-corner*(Math.abs(x)/H)**2.8
  -.076*smooth((y-hood(sign*L)+.11)/.14)-.096*smooth((hood(sign*L)-.34-y)/.25))
 const side=(z:number)=>{
  const t=z/L
  const wideCurve=openCabin(style)||electricBody(style)
  const tailWidth=(wideCurve?.139:.084)*smooth((t-.78)/.22)
  const frontWidth=(wideCurve?.155:.101)*smooth((-t-.76)/.24)
  const swell=hips*Math.exp(-Math.pow((z-axles[1])/.43,2))+hips*.58*Math.exp(-Math.pow((z-axles[0])/.44,2))
  return H*(1-tailWidth-frontWidth-pinch*Math.exp(-Math.pow((t-.02)/.37,2)))+swell
 }
 const skirt=(z:number)=>Math.max(sill,...axles.map(c=>{
  const dx=Math.abs(z-c)
  return dx<arch?wheel+Math.sqrt(arch**2-dx**2):sill
 }))
 const section=(z:number)=>{
  const y=hood(z),x=side(z)
  const cut=Math.min(y-.126,skirt(z)),depth=y-cut
  return [
   [x*.911,cut,z],[x*.979,cut+depth*.16,z],[x,cut+depth*.52,z],
   [x*.997,y-.098,z],[x*.981,y-.041,z],[x*.912,y,z]
  ] as Vec[]
 }
 const sidePoint=(z:number,t:number,sign:number,offset=0):Vec=>{
  const row=section(z),j=Math.min(row.length-2,Math.floor(t*(row.length-1))),f=t*(row.length-1)-j
  const [a,b]=[row[j],row[j+1]]
  return [sign*(lerp(a[0],b[0],f)+offset),lerp(a[1],b[1],f),z]
 }
 const deck=(z:number,lateral:number,w=side(z)*.912):Vec=>{
  const bevel=clamp((Math.abs(z/L)-.71)/.29)
  return [w*lateral,hood(z)+crown*(1-lateral*lateral)*(1-bevel*.53),z]
 }
 function wrap(p:Vec):Vec{
  const [x,y,z]=p
  const t=smooth((Math.abs(z)/L-.81)/.19),sign=Math.sign(z)
  return [x,y,z+(face(sign,x,y)-sign*L)*t]
 }
 return {sill,front,rear,arch,hood,face,section,sidePoint,skirt,deck,wrap}
}

export type Body=ReturnType<typeof coachwork>

export function paintBody(a:Assembly,s:Shape,b:Body,axles:readonly number[],far:boolean){
 const {style,width,length,color,accent}=s,L=length*.5
 const steps=far?15:23
 const stations=new Set(Array.from({length:steps},(_,i)=>L*(i*2/(steps-1)-1)))
 stations.add(b.front);stations.add(b.rear)
 for(const z of axles){
  const n=far?6:11
  for(let i=0;i<n;i++)stations.add(z+(b.arch-.0001)*Math.cos(i*Math.PI/(n-1)))
  stations.add(z+b.arch+.001);stations.add(z-b.arch-.001)
 }
 const sorted=[...stations].filter(z=>Math.abs(z)<=L).sort((a,b)=>a-b)
 for(const k of [-1,1]){
  const rows=sorted.map(z=>b.section(z).map(([x,y,z])=>b.wrap([x*k,y,z])))
  a.loft('paint',color,rows,[k,0,0])
  if(!far){
   const opening=['rally','street','trail','camper','taxi','bubble','estate','prototype'].includes(style)
   const edge=sorted.filter(z=>z>=axles[0]-.18&&z<=axles[1]+.19)
   if(opening&&edge.length>1)a.loft('paint',accent,edge.map(z=>[
    b.sidePoint(z,.71,k,.004),b.sidePoint(z,.76,k,.004)
   ]),[k,0,0])
   for(const z of axles){
    const n=12
    const arch=Array.from({length:n},(_,i)=>z+(b.arch-.002)*Math.cos(i*Math.PI/(n-1))).reverse()
    const rugged=highClearance(style)||style==='rally'
    a.loft(rugged?'rubber':'paint',rugged?0x30303d:color,arch.map(z=>{
     const [x,y]=b.sidePoint(z,0,k)
     return [[x*.989,y+.021,z],[x+k*.012,y+.009,z],[x+k*.012,y-.013,z],[x-k*.046,y-.023,z]]
    }),[k,.1,0])
   }
   const left=axles[0]+b.arch+.02,right=axles[1]-b.arch-.02
   if(right>left){
    const samples=Array.from({length:7},(_,i)=>lerp(left,right,i/6))
    a.loft('rubber',style==='classic'?0x594d56:0x242332,samples.map(z=>[
     b.sidePoint(z,0,k,.024),b.sidePoint(z,.105,k,.029),b.sidePoint(z,.151,k,.001)
    ]),[k,0,0])
   }
  }
 }
 for(const [a0,a1] of [[-L,b.front],[b.rear,L]]){
  const rows=sorted.filter(z=>z>=a0&&z<=a1).map(z=>[-1,-.76,-.37,0,.37,.76,1].map(v=>b.wrap(b.deck(z,v))))
  if(rows.length>1)a.loft('paint',color,rows,[0,1,0])
  if(!far&&a0===-L&&a1-a0>.34){
   for(const sign of [-1,1]){
    const ridge=Array.from({length:9},(_,i)=>{
     const u=i/8,z=lerp(a0+.088,a1-.032,u)
     const rise=Math.sin(Math.PI*u)*(isSport(style)?.023:.012)
     const centre=.50+.22*smooth(u)
     return [-.082,0,.037].map((v,j)=>{
      const p=b.wrap(b.deck(z,sign*(centre+v)))
      p[1]+=.002+(j===1?rise:0)
      return p
     })
    })
    a.loft('paint',color,ridge,[0,1,0])
   }
  }
 }
 const margins=sorted.filter(z=>z>=b.front&&z<=b.rear)
 if(margins.length>1)for(const k of [-1,1]){
  a.loft('paint',color,margins.map(z=>{
   const [x,y]=b.deck(z,k),d=x-k*.12
   return [[x,y,z],[d,y+.009,z]]
  }),[0,1,0])
 }
 for(const sign of [-1,1]){
  const z=sign*L,row=b.section(z)
  const rows=row.map(([w,y])=>[-1,-.79,-.50,0,.50,.79,1].map(t=>{
   const crown=b.deck(z,t)[1]-b.hood(z)
   return b.wrap([w*t,y+(y===row.at(-1)![1]?crown:0),z])
  }))
  a.loft('paint',color,rows,[0,0,sign])
 }
 a.box('rubber',0x171b28,[0,b.sill-.023,0],[width*.72,.084,length*.82])
}

export function fascia(a:Assembly,b:Body,end:number,xs:readonly number[],bottom:readonly number[],top:readonly number[],
 finish:Finish,color:ColorRepresentation,offset=.012){
 a.loft(finish,color,xs.map((x,i)=>[
  [x,bottom[i],b.face(end,x,bottom[i])+end*offset],
  [x,top[i],b.face(end,x,top[i])+end*offset]
 ]),[0,0,end])
}
