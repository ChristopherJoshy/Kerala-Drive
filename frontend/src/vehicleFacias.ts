import {Assembly,type Vec} from './vehicleSurfaces.ts'
import {fascia,isSport,isVan,electricBody,highClearance,type Shape,type Body} from './vehicleCoachwork.ts'
import {TorusGeometry} from 'three/webgpu'

const graphite=0x262433,black=0x191a24,machined=0x9ea6b5
export function vehicleFace(s:Shape,b:Body,end:number){
 const y=b.hood(end*s.length*.5)
 const lampY=end<0?y-(isVan(s.style)?.137:.108):y-.106
 const mainWidth=s.width*(s.style==='roadster'||electricBody(s.style)?.79:.846)
 return {lampY,mainWidth}
}

export function vehicleFascias(a:Assembly,s:Shape,b:Body,far:boolean,player:boolean){
 const {style,width,length,height,accent,color,cabin}=s,W=width*.5,L=length*.5
 const front=vehicleFace(s,b,-1),rear=vehicleFace(s,b,1)
 const n=isSport(style),utility=isVan(style)||highClearance(style),battery=electricBody(style)
 for(const end of [-1,1]){
  const {mainWidth,lampY}=end<0?front:rear
  const x=mainWidth*.5,low=Math.max(b.sill+.023,lampY-(n?.235:.228)),upper=lampY-.092
  const span=[-x,-x*.77,-x*.37,0,x*.37,x*.77,x]
  fascia(a,b,end,span,[low+.050,low+.011,low,low+.007,low,low+.011,low+.05],
   [upper+.016,upper+.037,upper+.025,upper+.025,upper+.025,upper+.037,upper+.016],'paint',color,.028)
  fascia(a,b,end,span.map(v=>v*.87),[low+.044,low+.031,low+.017,low+.020,low+.017,low+.031,low+.044],
   [upper+.003,upper+.012,upper+.009,upper+.009,upper+.009,upper+.012,upper+.003],'rubber',graphite,.034)
  if(!far){
   // Fold the lip back into the coachwork rather than hanging a flat
   // strip below the bumper. Leave the number plate and pipes clear.
   const edge=span.map(v=>v*.94)
   a.loft('rubber',black,edge.map((v,i)=>{
    const y=low+(i===0||i===6?.042:i===1||i===5?.007:-.009)
    const z=b.face(end,v,y)
    const reach=end*(n?.072:.049)
    return [[v,y-.023,z-end*.024],[v,y-.016,z+reach],[v,y+.009,z+reach],[v,y+.023,z]]
   }),[0,0,end])
   for(const side of [-1,1]){
    const xs=[.53,.68,.83].map(t=>side*x*t)
    const y=low+.067
    fascia(a,b,end,xs,[y-.026,y-.035,y-.017],[y+.021,y+.031,y+.038],'rubber',black,.043)
    fascia(a,b,end,xs,[y-.009,y-.014,y+.008],[y+.009,y+.008,y+.024],
     end===1?'red':'trim',end===1?0xb81d36:machined,.048)
   }
  }
  const plateY=low+.046
  const plateX=[-.168,-.133,0,.133,.168]
  fascia(a,b,end,plateX,plateX.map(()=>plateY-.019),plateX.map(()=>plateY+.076),'rubber',black,.036)
  if(!far&&end===-1){
   const grilleW=style==='trail'?.38:style==='classic'?.31:.338
   if(!battery){
    const grill=[-grilleW,-grilleW*.68,0,grilleW*.68,grilleW]
    fascia(a,b,end,grill,grill.map((x)=>lampY-.073+Math.abs(x)*.044),grill.map(x=>lampY+.046-Math.abs(x)*.057),'rubber',black,.022)
    for(let i=0;i<3;i++){
     const y=lampY-.043+i*.032
     fascia(a,b,end,grill.map(x=>x*.93),grill.map(()=>y-.0025),grill.map(()=>y+.0037),'trim',0x687382,.029)
    }
   }
  }
  if(style==='electric'||style==='electricGT'){
   const x=[-mainWidth*.48,-mainWidth*.32,0,mainWidth*.32,mainWidth*.48]
   fascia(a,b,end,x,x.map(v=>lampY+Math.abs(v)*.066-.023),x.map(v=>lampY+Math.abs(v)*.066+.025),'rubber',0x1b2335,.017)
   fascia(a,b,end,x,x.map(v=>lampY+Math.abs(v)*.066-.011),x.map(v=>lampY+Math.abs(v)*.066+.017),
    end===-1?'white':'red',end===-1?0xc4ddf9:0xd43c60,.023)
   continue
  }
  if(style==='estate'&&end===1){
   for(const side of [-1,1]){
    const x=side*mainWidth*.43
    const xs=[x-side*.027,x,x+side*.047]
    fascia(a,b,end,xs,[lampY-.052,lampY-.075,lampY-.058],[lampY+.074,lampY+.103,lampY+.083],'rubber',black)
    fascia(a,b,end,xs,[lampY-.042,lampY-.059,lampY-.045],[lampY+.063,lampY+.089,lampY+.073],'red',0xdf293f,.027)
   }
  }
  const round=['rally','roadster','classic','trail','camper','bubble'].includes(style)
  for(const side of [-1,1]){
   const endX=mainWidth*.485,inside=mainWidth*(style==='rally'?.209:.247),mid=(inside+endX)*.5
   const xs=[inside,mid,endX].map(x=>side*x)
   const lift=style==='wedge'||style==='street'||style==='commuter'?.069:style==='classic'?.014:.029
   const m=[lampY-.015,lampY+.014,lampY+lift]
   const top=m.map((y,i)=>y+(i===2?.022:.069))
   const bottom=m.map((y,i)=>y-(i===2?.057:.050))
   fascia(a,b,end,xs,bottom,top,'rubber',black,.021)
   if(round&&end<0){
    const cy=m[1],position=b.face(end,side*mid,cy)-.021
    const r=style==='trail'?.092:style==='rally'?.076:.062
    a.rod('trim',machined,[side*mid,cy,position],[side*mid,cy,position-.023],r,far?10:20)
    a.rod('white',style==='rally'?0xffedb9:0xe5edee,[side*mid,cy,position-.023],[side*mid,cy,position-.032],r*.84,far?10:18)
    if(style==='rally'&&!far){
     const inn=inside-.029,z=b.face(-1,side*inn,cy-.021)-.039
     a.rod('white',0xffd08b,[side*inn,cy-.021,z+.009],[side*inn,cy-.021,z],.029,12)
    }
   }else if(style!=='estate'||end!==1){
    const emit=end===-1?'white':'red'
    const tone=end===-1?(style==='tourer'?0xffd8a6:0xe5eef7):0xd72e49
    const sweep=xs.map((x,i)=>x-side*(i===2?.013:-.01))
    fascia(a,b,end,sweep,m.map(y=>y-.008),m.map((y,i)=>y+(i===2?.011:.027)),emit,tone,.027)
    if(!far){
     fascia(a,b,end,sweep,m.map(y=>y-.036),m.map(y=>y-.023),end===-1?'paint':'red',end===-1?0xf2a54c:0x972a4a,.028)
    }
   }
  }
  if(end===1&&!far&&!battery){
   const double=player&&n
   const y=low+.003
   const pipe=.043+(utility?.007:0)
   for(const side of double?[-1,1]:[-1]){
    const x=mainWidth*side*(style==='wedge'?.24:.346)
    const z=b.face(1,x,y)+.053
    a.rod('trim',machined,[x,y,z-.11],[x,y,z],pipe,14)
    a.rod('rubber',0x131624,[x,y,z],[x,y,z+.001],pipe*.76,14)
   }
  }
 }
 if(['rally','wedge','street'].includes(style)){
  const z=style==='rally'?cabin[2]*L+.062:L*.82
  const h=style==='rally'?height+.006:b.hood(z)+(style==='wedge'?.208:.053)
  const max=W*(style==='rally'?.754:.863)
  const x=[-max,-max*.74,0,max*.74,max]
  a.loft('paint',style==='rally'?color:accent,x.map(v=>{
   const wingTip=Math.abs(v)/max,top=h+wingTip*wingTip*.047
   return [[v,top-.035,z-.145+wingTip*.055],[v,top+.026,z-.067+wingTip*.034],
    [v,top+.017,z+.061-wingTip*.013],[v,top-.004,z+.155-wingTip*.053]]
  }),[0,1,0])
  a.loft('rubber',graphite,x.map(v=>{
   const t=Math.abs(v)/max
   return [[v,h+t*t*.047-.036,z-.145+t*.055],[v,h+t*t*.047-.032,z+.029],
    [v,h+t*t*.047-.003,z+.155-t*.053]]
  }),[0,-1,0])
  if(style!=='street')for(const side of [-1,1]){
   const y=style==='rally'?height-.044:b.hood(z)
   a.box('trim',graphite,[side*max*.66,(y+h)*.5,z],[.105,h-y+.022,.184],.012,-.13)
  }
 }
 if(style==='rally'&&!far){
  const y=Math.max(.24,rear.lampY-.242),x=width*.181
  const z=b.face(1,x,y)+.052
  a.add('trim',0xe3a839,new TorusGeometry(.037,.009,6,13).rotateY(.16).translate(x,y,z))
 }
}

export function numberPlatePosition(s:Shape,b:Body,end:number):Vec{
 const {lampY}=vehicleFace(s,b,end)
 const y=Math.max(b.sill+.023,lampY-.234)+.072
 return [0,y,b.face(end,0,y)+end*.045]
}
