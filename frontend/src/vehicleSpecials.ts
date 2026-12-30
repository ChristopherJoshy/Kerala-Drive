import {TorusGeometry} from 'three/webgpu'
import {Assembly,type Vec} from './vehicleSurfaces.ts'
import type {Body,Shape} from './vehicleCoachwork.ts'

const carbon=0x242536,steel=0xadb4bd

export function specialCoachwork(a:Assembly,s:Shape,b:Body,far:boolean){
 const {style,width,length,height,belt,cabin,color,accent}=s
 const L=length*.5,W=width*.5
 if(style==='bubble'){
  for(const side of [-1,1]){
   const pts=[.24,.47,.75,.92].map(z=>z*L)
   a.loft('paint',accent,pts.map(z=>[b.sidePoint(z,.29,side,.006),b.sidePoint(z,.42,side,.009)]),[side,0,0])
  }
  return
 }
 if(style==='estate'){
  for(const side of [-1,1]){
   const x=side*W*.54,railY=height+.10
   const [front,back]=[cabin[1]*L+.10,cabin[2]*L-.19]
   a.rod('trim',steel,[x,railY,front],[x*.96,railY,back],.023,7)
   for(const z of [front+.07,back-.07]){
    a.rod('rubber',carbon,[x,height-.022,z],[x,railY,z],.032,7)
   }
   if(!far){
    const begin=-L*.48,end=L*.55
    a.loft('trim',0x8e9c9d,[begin,0,end].map(z=>[b.sidePoint(z,.23,side,.01),b.sidePoint(z,.29,side,.011)]),[side,0,0])
   }
  }
  return
 }
 if(style==='expedition'){
  const start=L*cabin[3]+.11,back=L*.68,middle=(start+back)*.5
  for(const side of [-1,1]){
   const x=side*W*.72
   a.rod('trim',0x51515a,[x,belt+.05,start],[x*.97,belt+.55,start+.14],.039,8)
   a.rod('trim',0x51515a,[x*.97,belt+.55,start+.14],[x,belt+.10,back],.036,8)
   if(!far)a.rod('trim',carbon,[x,belt+.07,start+.081],[x,belt+.325,middle],.027,7)
  }
  a.rod('trim',0x51515a,[-W*.70,belt+.55,start+.14],[W*.70,belt+.55,start+.14],.039,8)
  const roofZ=L*cabin[1]+.21,roofY=height+.078
  a.box('rubber',carbon,[0,roofY,roofZ],[.70,.088,.096],.029)
  for(const wall of [-1,1]){
   a.box('trim',0x575b66,[wall*.27,roofY-.043,roofZ],[.067,.09,.111],.018)
  }
  for(let i=0;i<5;i++)a.box('white',0xffd494,[(i-2)*.128,roofY+.003,roofZ-.051],[.088,.029,.02],.007)
  return
 }
 if(style==='targa'){
  const z=L*cabin[2],top=height-.041
  for(const side of [-1,1]){
   const x=side*W*.67
   a.rod('trim',steel,[x,belt-.015,z-.036],[x*.76,top,z+.021],.042,9,.031)
   a.loft('paint',color,[z+.056,z+.19,L*cabin[3]+.039,L*.714].map((station,i)=>{
    const [dx,y]=b.deck(station,side*.71)
    const crest=i===0?top-.113:i===1?top-.202:y+.051
    return [[dx+side*.06,y,station],[dx+side*.035,crest,station],[dx-side*.043,crest-.031,station],
     [dx-side*.083,y+.004,station]]
   }),[side,.4,0])
   if(!far)for(let i=0;i<5;i++){
    const position=L*.70+i*.046
    const [x,y,z]=b.deck(position,side*.39)
    a.box('rubber',carbon,[x,y+.012,z],[.198-i*.009,.016,.018],.006)
   }
  }
  a.rod('trim',steel,[-W*.509,top,z+.021],[W*.509,top,z+.021],.033,9)
  return
 }
 if(style==='electricGT'){
  for(const side of [-1,1]){
   const samples=[-L*.51,-L*.22,L*.21,L*.56]
   a.loft('trim',0x566e8e,samples.map(z=>[b.sidePoint(z,.092,side,.021),b.sidePoint(z,.206,side,.027)]),[side,0,0])
  }
  return
 }
 if(style==='prototype'){
  const back=L*.852,upper=b.deck(back,0)[1]+.32
  const span=[-W*.934,-W*.724,-W*.38,0,W*.38,W*.724,W*.934]
  const wing=span.map(x=>[
   [x,upper-.018,back-.14],[x,upper+.055,back-.057],[x,upper+.044,back+.105],[x,upper-.019,back+.165]
  ] as Vec[])
  a.loft('paint',accent,wing,[0,1,0])
  a.loft('rubber',carbon,wing.map(row=>row.map(([x,y,z])=>[x,y-.021,z])),[0,-1,0])
  for(const side of [-1,1]){
   const x=side*W*.567
   a.rod('trim',carbon,[x,b.deck(back,side*.58)[1]-.032,back+.078],[x*.94,upper+.002,back-.036],.032,7)
   const end=side*W*.932
   a.box('paint',color,[end,upper+.015,back],[.030,.102,.289],.013,-.09)
   const samples=[.27,.40,.58,.71].map(t=>t*L)
   a.loft('rubber',carbon,samples.map(z=>[b.sidePoint(z,.28,side,.009),b.sidePoint(z,.633,side,.014)]),[side,0,0])
  }
  for(const side of [-1,1]){
   const rows=[.22,.39,.58,.77].map((t,i)=>{
    const z=t*L,y=b.deck(z,0)[1],top=[height-.133,height-.153,belt+.189,belt+.116][i]
    return [[side*.013,y,z],[side*.011,top,z]] as Vec[]
   })
   a.loft('paint',color,rows,[side,0,0])
  }
  if(!far){
   const z=b.face(1,.37,b.sill+.075)+.04
   a.add('trim',0xf0a14a,new TorusGeometry(.032,.007,5,12).translate(.37,b.sill+.075,z))
  }
 }
}
