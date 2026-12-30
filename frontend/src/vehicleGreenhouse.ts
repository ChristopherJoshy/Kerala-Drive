import {MathUtils,SphereGeometry,type ColorRepresentation} from 'three/webgpu'
import {Assembly,type Vec} from './vehicleSurfaces.ts'
import {isVan,openCabin,highClearance,type Body,type Shape} from './vehicleCoachwork.ts'
import {placeMirror} from './vehicleMirrors.ts'
import type {Group} from 'three/webgpu'

const dark=0x242332
const steel=0xa7afc0
const tween=MathUtils.lerp

export function glasshouse(a:Assembly,s:Shape,b:Body,far:boolean,body:Group,player:boolean){
 const {style,width,length,height,belt,color,accent,cabin}=s
 const L=length*.5,W=width*.5,van=isVan(style)
 const [f,p,q,r]=cabin.map(z=>z*L)
 const frontY=b.deck(f,0)[1],rearY=b.deck(r,0)[1]
 const roofY=height-(van||highClearance(style)?.064:.084)
 const foot=W*(style==='prototype'?.687:van?.867:.831)
 const roof=foot*(van||highClearance(style)?.942:style==='rally'||style==='estate'?.876:style==='prototype'?.706:.808)
 const glass=far?'farGlass':'glass',tint=far?0x30475e:0x64849b
 const roofColor=style==='camper'||style==='classic'||style==='bubble'?accent:color
 const closed=!openCabin(style)
 const stations=[-1,-.84,-.48,0,.48,.84,1]
 function light(end:number,level:number,u:number):Vec{
  const front=end<0,lowZ=front?f:r,topZ=front?p:q
  const lower=front?frontY:rearY
  const crown=1-u*u
  const y=tween(lower-.02*(1-crown),roofY+.043*crown,level)
  const z=tween(lowZ,topZ,level)+end*(van?.038:.084)*crown*Math.sin(Math.PI*(.24+level*.46))
  return [u*tween(foot*(front?1:.975),roof*(front?1:.959),level),y,z]
 }
 function trace(points:Vec[],r:number,tone:ColorRepresentation,finish:'rubber'|'paint'|'trim'){
  for(let i=1;i<points.length;i++)a.rod(finish,tone,points[i-1],points[i],r,far?5:7)
 }
 for(const end of closed?[-1,1]:[-1]){
  const rows=[0,.34,.68,1].map(t=>stations.map(u=>light(end,t,u)))
  a.loft(glass,tint,rows,[0,.4,end])
  trace(rows[0],van?.021:.014,dark,'rubber')
  trace(rows[3],van?.028:.023,roofColor,'paint')
  if(!far&&end===1&&!['pickup','cargo'].includes(style)){
   // Fit a raised stop lamp to the curve of the actual rear glass.
   const lens=(t:number,u:number,offset:number):Vec=>{
    const [x,y,z]=light(1,t,u)
    return [x,y+.007,z+offset]
   }
   const span=van?.18:.27
   a.loft('rubber',dark,[-span,0,span].map(u=>[lens(.78,u,.012),lens(.9,u,.012)]),[0,1,1])
   a.loft('red',0xed233b,[-span*.9,0,span*.9].map(u=>[lens(.805,u,.017),lens(.87,u,.017)]),[0,1,1])
  }
 }
 if(closed){
  const cross=[0,.18,.38,.60,.82,1]
  const roofRows=cross.map(t=>stations.map(u=>{
   const A=light(-1,1,u),B=light(1,1,u),bump=Math.sin(t*Math.PI)*(van?.041:style==='bubble'?.126:.077)
   return [tween(A[0],B[0],t),tween(A[1],B[1],t)+bump,tween(A[2],B[2],t)] as Vec
  }))
  if(style==='electric'||style==='electricGT'){
   a.loft('paint',roofColor,roofRows.map(row=>row.slice(0,2)),[0,1,0])
   a.loft('paint',roofColor,roofRows.map(row=>row.slice(-2)),[0,1,0])
   const glassRows=roofRows.map(row=>row.slice(1,-1))
   if(style==='electricGT'){
    a.loft(glass,0x283855,glassRows.slice(0,3),[0,1,0])
    a.loft('paint',color,glassRows.slice(2,4),[0,1,0])
    a.loft(glass,0x283855,glassRows.slice(3),[0,1,0])
   }else a.loft(glass,0x283855,glassRows,[0,1,0])
  }else a.loft('paint',roofColor,roofRows,[0,1,0])
  if(player&&!far){
   const lining=style==='prototype'?0x55596a:style==='classic'?0x726053:0x575663
   const headliner=roofRows.map(row=>row.map(([x,y,z])=>[x*.994,y-.032,z] as Vec))
   if(style==='electricGT'||style==='electric'){
    a.loft('textile',lining,headliner.map(row=>row.slice(0,2)),[0,-1,0])
    a.loft('textile',lining,headliner.map(row=>row.slice(-2)),[0,-1,0])
    if(style==='electricGT')a.loft('textile',lining,headliner.slice(2,4),[0,-1,0])
   }else a.loft('textile',lining,headliner,[0,-1,0])
  }
  for(const side of [-1,1]){
   const edge=side===1?stations.length-1:0
   trace(roofRows.map(row=>row[edge]),van?.021:.016,roofColor,'paint')
  }
 }
 for(const side of [-1,1]){
  const A=light(-1,0,side),B=light(-1,1,side),C=light(1,1,side),D=light(1,0,side)
  const pillar=van?.043:highClearance(style)?.04:.034
  trace([A,light(-1,.54,side),B],pillar,roofColor,'paint')
  if(closed){
   const sill=(t:number):Vec=>[side*(foot+Math.sin(Math.PI*t)*.014),tween(A[1],D[1],t),tween(f,r,t)]
   const top=(t:number):Vec=>[tween(B[0],C[0],t),tween(B[1],C[1],t)+.076*Math.sin(t*Math.PI),tween(p,q,t)]
   a.loft(glass,tint,[[A,B],[sill(.24),top(.15)],[sill(.54),top(.52)],[sill(.77),top(.80)],[D,C]],[side,0,0])
   trace([C,light(1,.57,side),D],pillar*(van?1.13:1.3),roofColor,'paint')
   trace([sill(.54),top(.52)],pillar*.94,dark,'rubber')
   if(!van)a.panel('paint',roofColor,[C,D,sill(.911),top(.876)].map(([x,y,z])=>[x+side*.009,y,z]),[side,0,0])
   trace([A,sill(.44),sill(.75),D],van?.018:.012,dark,'rubber')
   if(van)trace([sill(.80),top(.84)],pillar*.68,dark,'rubber')
  }else{
   trace([A,[side*foot,belt+.006,q]],.016,dark,'rubber')
   if(!far&&style!=='targa'){
    const hx=side*W*.445
    trace([[hx-.105,belt+.01,q-.03],[hx-.084,belt+.188,q],[hx,belt+.265,q+.018],
     [hx+.083,belt+.209,q+.024],[hx+.106,belt+.014,q+.046]],.032,steel,'trim')
   }
  }
  if(!far){
   const mirrorZ=style==='classic'?f-.37:f+.205
   const root=b.sidePoint(mirrorZ,.988,side)
   const mount:Vec=[root[0]-side*.026,root[1]-.029,mirrorZ+.016]
   a.add('rubber',dark,new SphereGeometry(1,9,5).scale(.036,.044,.058).translate(...mount))
   const x=root[0]+side*(player?.253:.158),y=root[1]+(player?.156:.101)
   a.rod('rubber',dark,mount,[x-side*(player?.109:.043),y-.015,mirrorZ],.029,8,.018)
   const mirrorShape:Vec=[van||highClearance(style)?.202:.216,van||highClearance(style)?.112:.087,.091]
   if(player){
    placeMirror(body,side<0?'mirror_left':'mirror_right',[x,y,mirrorZ+.065],...mirrorShape,color,side*-.26,-.04)
   }else{
    a.add('paint',color,new SphereGeometry(1,12,8).scale(.104,.053,.085).translate(x,y,mirrorZ))
    a.add('trim',0xb8c1cf,new SphereGeometry(1,12,8).scale(.081,.039,.012).translate(x,y+.004,mirrorZ+.073))
   }
  }
 }
 if(!far){
  trace([light(-1,.05,-.58),light(-1,.138,.16)],.0086,dark,'rubber')
  trace([light(-1,.059,-.04),light(-1,.171,.67)],.008,dark,'rubber')
  if(style==='rally'||style==='electric')trace([light(1,.046,-.51),light(1,.146,.31)],.009,dark,'rubber')
 }
}
