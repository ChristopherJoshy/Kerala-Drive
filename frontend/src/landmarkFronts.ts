import {Color} from 'three/webgpu'
import type {House} from './map.ts'

type V=[number,number,number]
type Surface={quad:(a:V,b:V,c:V,d:V,color:Color,u?:number,v?:number)=>void}
type Wall=(u:number,y:number,out?:number)=>V

// Coordinates identify the first vertex of a particular mapped ring. The
// index selects the photographed wall, not whichever road happens to be
// closest. Never apply these elevations to a similarly named neighbour.
// Wikimedia Commons photo IDs are listed in docs/architecture.md.
type Elevation={face:number,end?:number,kind:string,colour:number,wings?:number[]}
const elevations=new Map<string,Elevation>([
 ['74500.5,32035.5',{face:4,kind:'palai-school',colour:0xfff9e9,wings:[0,1,2,3,5,6,7,8]}],
 ['70618.8,35381.9',{face:6,kind:'sleeva',colour:0xe6eeeb,wings:[0,1,2,3,4,5,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22]}],
 ['85338.5,34772.7',{face:2,kind:'aruvithura',colour:0xfffcf3,wings:[0,4,5,6,7,8,9,10,11,12,13,14,15]}],
 ['103667.1,167499.7',{face:1,kind:'fort-school',colour:0xf6f3df}],
 ['-68692.2,-209013.6',{face:5,kind:'sunrise',colour:0xffe5b2}],
 ['75898.3,128131.4',{face:3,kind:'br-hospital',colour:0xfffae7}],
 ['61027.1,64942.8',{face:8,kind:'dental',colour:0xe6e6e1,wings:[6,10]}],
 ['90302.9,52261.2',{face:12,kind:'research',colour:0xb55a42,wings:[10,14]}],
 ['47936.8,76609.2',{face:3,kind:'mgm',colour:0xffe5dd,wings:[1,5]}],
 ['101997.3,167445.9',{face:3,kind:'ananthapuri',colour:0xf3f3ea}],
 ['23439.4,-18240.8',{face:3,kind:'vadakkekara',colour:0x99cbae}],
 ['75506.7,31517.9',{face:4,kind:'pala-terminal',colour:0xcb8572}],
 ['58883.9,61488',{face:0,kind:'changanassery',colour:0xfffbf4}],
 ['58918.1,44690.3',{face:2,kind:'vimalagiri',colour:0x8d8070}],
 ['38545.5,35471.8',{face:0,kind:'cherthala',colour:0x63bba4}],
 ['104756.8,165428',{face:11,kind:'palayam',colour:0xf2f1f5}],
 ['56899.9,48297.6',{face:0,end:3,kind:'kottayam-lulu',colour:0xe4b567}],
])
export function landmark(h:House):Elevation|undefined{
 const ring=h[2]
 // Road clearance changes the first vertex on these two sites. Identify
 // the actual surviving wall rather than relying on a clipped vertex ID.
 if(h[7]==="St. Joseph's Block"){
  for(let i=0;i<ring.length;i+=2){
   const j=(i+2)%ring.length
   if((ring[i]===79661.9&&ring[i+1]===30248.3&&ring[j]===79642.6&&ring[j+1]===30244.6)||
      (ring[j]===79661.9&&ring[j+1]===30248.3&&ring[i]===79642.6&&ring[i+1]===30244.6))
    return {face:i/2,kind:'sjcet',colour:0xfff4d6}
  }
 }
 if(h[3]==='school'&&ring.length===12&&Math.abs(ring[0]-37792.6)<1&&Math.abs(ring[1]-54640.8)<1&&
    Math.abs(ring[8]-37819.3)<1&&Math.abs(ring[9]-54611)<1)return {face:5,kind:'thathampally',colour:0xf7f7ef}
 return elevations.get(ring[0]+','+ring[1])
}


// The flanking towers, curved office block and podium are separate OSM
// parts. Fit the glazed entrance and barrel canopy to their surveyed axis.
export function thampanoor(point:(x:number,z:number,y:number)=>V,h:number,plaster:Surface,glass:Surface,metal:Surface){
 const ivory=new Color(0xfff7dc),navy=new Color(0x172838),blue=new Color(0x354d63),bronze=new Color(0x816649)
 const p=(u:number,y:number,out=0)=>point(104816.45+.9904*u-.138*out,167243.5+.138*u+.9904*out,h+y)
 const panel=(batch:Surface,x:number,X:number,y:number,Y:number,d:number,c:Color)=>
  batch.quad(p(x,y,d),p(X,y,d),p(X,Y,d),p(x,Y,d),c,(X-x)/3,(Y-y)/3)
 // The two office wings curve back from the entrance to the lift towers.
 const curve=[[-8.6,35.2],[-8.1,33.1],[-5.2,27.3],[-.9,22.3],[3.9,18.9],[28.6,18.2],[31.7,19.8],[36.3,23.5],[39.9,28.1],[42.4,33.3],[43.7,39]]
 for(let k=1;k<curve.length;k++){
  const [x,z]=curve[k-1],[X,Z]=curve[k],width=Math.hypot(X-x,Z-z)
  const pos=(t:number,y:number,d:number)=>point(104800+x+(X-x)*t-(Z-z)*d/width,167200+z+(Z-z)*t+(X-x)*d/width,h+y)
  for(let i=0;i<7;i++){
   const y=12+i*3
   glass.quad(pos(0,y,.18),pos(1,y,.18),pos(1,y+2.85,.18),pos(0,y+2.85,.18),blue,width/3,.95)
   metal.quad(pos(0,y+2.85,.22),pos(1,y+2.85,.22),pos(1,y+3,.22),pos(0,y+3,.22),navy,width/3,.12)
  }
  const n=Math.ceil(width/1.65)
  for(let j=0;j<n;j++){
   const l=j/n,r=l+.075/width
   metal.quad(pos(l,12,.25),pos(r,12,.25),pos(r,33,.25),pos(l,33,.25),navy,.12,7)
  }
 }
 for(const sign of [-1,1]){
  const x=sign*16.6
  panel(glass,x-5.6,x+5.6,.1,11.6,.45,blue)
  for(let j=-5;j<=5;j++)panel(metal,x+j-.052,x+j+.052,0,11.6,.59,navy)
  for(let j=0;j<4;j++)panel(metal,x-5.7,x+5.7,j*3,j*3+.16,.64,ivory)
  panel(plaster,x-5.7,x+5.7,11,12,.69,ivory)
 }
 panel(glass,-11.25,11.25,.1,15.4,.73,navy)
 for(let j=-10;j<=10;j++)panel(metal,j-.058,j+.058,0,14,.83,bronze)
 for(let j=1;j<5;j++)panel(metal,-11.25,11.25,j*2.75,j*2.75+.14,.86,bronze)
 const arc=(k:number,r:number,d:number)=>p(r*Math.cos(k*Math.PI/32),13.6+r*Math.sin(k*Math.PI/32),d)
 for(let i=0;i<32;i++){
  glass.quad(p(0,13.6,.92),arc(i,10.9,.92),arc(i+1,10.9,.92),p(0,13.6,.92),blue)
  metal.quad(arc(i,10.9,.9),arc(i+1,10.9,.9),arc(i+1,10.9,5),arc(i,10.9,5),navy,.42,1.4)
  plaster.quad(arc(i,10.9,5),arc(i,11.4,5),arc(i+1,11.4,5),arc(i+1,10.9,5),ivory,.45,.25)
  metal.quad(arc(i,11.4,5),arc(i+1,11.4,5),arc(i+1,11.4,-7),arc(i,11.4,-7),blue,.45,4)
  if(i%2===0)metal.quad(arc(i,.1,1),arc(i,10.8,1),arc(i+.11,10.8,1),arc(i+.11,.1,1),navy)
 }
}

export function landmarkFront(kind:string,at:Wall,width:number,base:number,top:number,
 plaster:Surface,glass:Surface,metal:Surface,roof:Surface){
 const colour=(v:number)=>new Color(v)
 const ivory=colour(0xfffae5),brown=colour(0x482621),dark=colour(0x172332),brass=colour(0xc19b50)
 const grey=colour(0x786d60),tile=colour(0xffe2ce),blue=colour(0x294960)
 const h=top-base,mid=width/2
 // All distances are local to the actual wall centre.
 const p=(u:number,y:number,d=.08)=>at(mid+u,base+y,d)
 const rect=(mat:Surface,l:number,r:number,y:number,Y:number,c:Color,d=.08)=>
  mat.quad(p(l,y,d),p(r,y,d),p(r,Y,d),p(l,Y,d),c,Math.abs(r-l)/3,(Y-y)/3)
 const box=(u:number,r:number,y:number,Y:number,c:Color,d:number,back=0)=>{
  rect(plaster,u-r,u+r,y,Y,c,d)
  for(const a of [u-r,u+r])
   plaster.quad(p(a,y,back),p(a,y,d),p(a,Y,d),p(a,Y,back),c,(d-back)/3,(Y-y)/3)
  for(const b of [y,Y])
   plaster.quad(p(u-r,b,back),p(u+r,b,back),p(u+r,b,d),p(u-r,b,d),c,r/1.5,(d-back)/3)
 }
 const cross=(x:number,y:number,s:number,d:number)=>{
  rect(metal,x-.06*s,x+.06*s,y,y+1.7*s,brass,d)
  rect(metal,x-.53*s,x+.53*s,y+1.03*s,y+1.16*s,brass,d+.02)
 }
 const arch=(x:number,y:number,r:number,height:number,c:Color,d:number)=>{
  const spring=y+height-r*1.4
  rect(glass,x-r,x+r,y,spring,c,d)
  for(const side of [-1,1]){
   rect(plaster,x+side*r,x+side*(r+.13),y,spring,ivory,d+.03)
   const rim=(t:number,radius:number)=>p(x+side*radius*(1-t*t),spring+radius*t*1.4,d+.03)
   for(let k=0;k<8;k++){
    const a=k/8,b=(k+1)/8
    glass.quad(p(x,spring,d),rim(a,r),rim(b,r),p(x,spring+r*1.4,d),c)
    plaster.quad(rim(a,r),rim(b,r),rim(b,r+.13),rim(a,r+.13),ivory)
   }
  }
  if(c!==brown)for(const s of [-.5,0,.5])rect(metal,x+s*r-.035,x+s*r+.035,y,spring+r*.78,ivory,d+.06)
 }
 const rose=(x:number,y:number,r:number,d:number)=>{
  for(let i=0;i<32;i++){
   const point=(a:number,size:number)=>p(x+size*Math.cos(a*Math.PI/16),y+size*Math.sin(a*Math.PI/16),d)
   glass.quad(point(i,0),point(i,r),point(i+1,r),point(i+1,0),i%2?blue:dark)
   plaster.quad(point(i,r),point(i,r+.16),point(i+1,r+.16),point(i+1,r),ivory)
   if(i%2===0)metal.quad(point(i,.12),point(i,r),point(i+.24,r),point(i+.24,.12),brass)
  }
 }
 const spire=(x:number,y:number,r:number,rise:number,c:Color)=>{
  const rim=(i:number,t:number)=>p(x+Math.cos(i*Math.PI/4)*r*(1-t),y+t*rise,.45+Math.sin(i*Math.PI/4)*r*(1-t))
  for(let i=0;i<8;i++)metal.quad(rim(i,0),rim(i+1,0),rim(i+1,1),rim(i,1),c,r/2,rise/3)
  cross(x,y+rise,.75,.46)
 }
 // St Thomas High School, Palai. The projecting centre bay is a
 // separate surveyed wall. Keep the openings aligned across its returns.
 if(kind==='palai-school'||kind==='palai-school-wing'){
  const centre=kind==='palai-school'
  const cream=colour(0xfff9e9),umber=colour(0x57372c)
  const n=centre?3:Math.max(1,Math.round(width/3.05)),bay=width/n
  rect(plaster,-mid,mid,0,h,cream,0)
  for(let j=0;j<3;j++){
   const y=h*j/3,Y=h*(j+1)/3
   for(let k=0;k<n;k++){
    const x=(k+.5)*bay-mid,r=Math.min(1.02,bay*.35)
    if(j===0&&centre){
     rect(glass,x-r,x+r,0,Y-.36,brown,.1)
     rect(metal,x-.04,x+.04,0,Y-.36,brass,.15)
    }else if(j===1){
     rect(glass,x-r*.84,x+r*.84,y+.68,Y-.51,centre?blue:dark,.09)
     for(let b=-2;b<=2;b++)rect(metal,x+b*r*.31-.035,x+b*r*.31+.035,y+.68,Y-.5,ivory,.13)
    }else arch(x,y+.58,r,Y-y-.92,dark,.08)
    if(j===2)box(x,r+.1,y+.45,y+.57,grey,.17)
   }
   box(0,mid,Y-.18,Y,cream,.24)
  }
  for(const sign of [-1,1])box(sign*(mid-.2),.17,0,h,ivory,.29)
  const eave=(y:number,d:number)=>{
   roof.quad(p(-mid-.32,y+.19,0),p(mid+.32,y+.19,0),p(mid+.32,y-.18,d),p(-mid-.32,y-.18,d),umber,width/2,1)
   rect(plaster,-mid-.32,mid+.32,y-.34,y-.18,brown,d)
  }
  eave(h,.93)
  if(centre){
   for(let i=0;i<6;i++){
    const y=-(i+1)*.17
    box(0,mid+.09*i,y-.14,y+.17,i%2?grey:tile,1.56+.32*i)
   }
   eave(h/3+.26,1.84)
   box(0,1.52,h/3+.22,h*.65,cream,.26)
   cross(0,h/3+.69,.84,.31)
   for(const sign of [-1,1])box(sign*(mid-.53),.16,0,h/3,ivory,1.4,1.08)
  }else if(width>12){
   eave(h*.35,.68)
   // White balustrade along the raised court.
   box(0,mid,-.16,0,grey,.92)
   box(0,mid,.73,.83,cream,.91,.76)
   const count=Math.floor(width/.39)
   for(let i=0;i<count;i++)box(width*(i+.5)/count-mid,.056,0,.73,cream,.87,.78)
  }
  return
 }
 // Mar Sleeva Medicity. Dark ribbon glazing wraps the angled wings
 // behind the white slab ends. The inner returns carry turquoise fins.
 if(kind==='sleeva'||kind==='sleeva-wing'){
  const cyan=colour(0x078cb2),slab=colour(0xe6eeeb),navy=colour(0x122136)
  const front=kind==='sleeva'
  rect(plaster,-mid,mid,0,h,slab,0)
  const floors=7,bays=Math.max(2,Math.round(width/2.5))
  for(let j=0;j<floors;j++){
   const y=j*h/floors,top=(j+1)*h/floors
   rect(glass,-mid,mid,y+.15,top-.8,navy,.1)
   for(let k=1;k<bays;k++){
    const x=width*k/bays-mid
    rect(metal,x-.04,x+.04,y+.16,top-.76,blue,.16)
   }
   box(0,mid,top-1.13,top-.12,slab,.6)
   rect(metal,-mid,mid,top-.16,top,navy,.63)
  }
  box(0,mid,h-.13,h+.46,cyan,.32)
  box(0,mid,h+.46,h+.62,slab,.48)
  if(front||width<10)for(const side of [-1,1]){
   box(side*(mid-.75),.7,0,h+.58,cyan,.83)
   box(side*(mid-.75),.27,1.1,h-.66,blue,.92)
  }
  if(front){
   box(0,mid*.65,3.26,3.8,slab,2.25)
   for(const side of [-1,1])box(side*(mid*.65-.2),.13,-1,3.26,slab,2.04,1.76)
   box(0,mid*.65,-.39,.04,slab,2.36)
   box(0,mid*.71,-.76,-.19,slab,2.74)
   rect(metal,-mid*.65,mid*.65,3.35,3.6,cyan,2.28)
  }
  return
 }
 // Aruvithura St George's, west bell tower and the nave arcades.
 if(kind==='aruvithura'||kind==='aruvithura-wing'){
  const front=kind==='aruvithura',white=colour(0xfffcf3),stone=colour(0xd3cbb9)
  const height=front?22.6:h
  box(0,mid,0,height,white,.12,front?-3.45:0)
  if(front){
   // Rear of the freestanding portion above the nave roof.
   rect(plaster,-mid,mid,h,height,white,-3.45)
   arch(0,.08,1.47,5.7,brown,.21)
   for(let i=0;i<5;i++)box(0,2+i*.11,-(i+2)*.17,-i*.17,stone,.76+i*.32)
   rose(0,7.45,.83,.23)
   arch(0,10.2,1.19,3.87,dark,.24)
   // Bell, lip and suspended clapper inside the central opening.
   for(let i=0;i<12;i++){
    const rim=(k:number,y:number,r:number)=>p(r*Math.cos(k*Math.PI/6),y,.88+r*Math.sin(k*Math.PI/6))
    metal.quad(rim(i,10.96,.69),rim(i+1,10.96,.69),rim(i+1,11.18,.48),rim(i,11.18,.48),brass)
    metal.quad(rim(i,11.18,.48),rim(i+1,11.18,.48),rim(i+1,12.1,.32),rim(i,12.1,.32),brass)
   }
   rect(metal,-.08,.08,12,13.25,brass,.91)
   rect(metal,-.085,.085,10.67,11.03,brass,.91)
   arch(0,15.29,1.13,3.15,stone,.24)
   for(const y of [5.92,9.2,14.36,18.9,21.98]){
    box(0,mid+.14,y,y+.25,stone,.4)
    box(0,mid+.17,y+.25,y+.39,white,.48)
   }
   for(const sign of [-1,1]){
    const x=sign*(mid-.43)
    box(x,.4,0,height+.24,white,.51)
    for(const y of [0,6.6,14.85])box(x,.49,y,y+.32,stone,.59)
    spire(x,height+.23,.5,1.73,ivory)
   }
   for(let k=-6;k<=6;k++)box(.47*k,.06,height+.12,height+1.02,white,.32)
   box(0,mid,height+1,height+1.19,ivory,.4)
   box(0,1.38,height+1.15,height+2.63,white,.24,-1.36)
   cross(0,height+2.58,1.36,.26)
  }else{
   const n=Math.max(1,Math.round(width/3.24))
   for(let i=0;i<n;i++){
    const x=(i+.5)*width/n-mid
    arch(x,.55,.82,3.54,blue,.2)
    arch(x,h-4.17,.91,3.12,stone,.2)
   }
   for(const y of [h*.47,h-.3])box(0,mid,y,y+.28,white,.48)
   if(width>8)for(const sign of [-1,1])spire(sign*(mid-.4),h,.38,1.54,white)
  }
  return
 }
 // Fort High School, south elevation. White masonry, blue timber shutters
 // and the deep name band between the two rows of openings.
 if(kind==='fort-school'){
  const navy=colour(0x17253b),teal=colour(0x24668e)
  rect(plaster,-mid,mid,0,h,ivory,0)
  box(0,mid,0,.54,navy,.15)
  box(0,mid,h*.358,h*.526,navy,.19)
  box(0,mid,h*.52,h*.542,ivory,.3)
  for(let k=-4;k<=4;k++){
   const x=k*width/9.7,r=width*.031
   for(let j=0;j<2;j++){
    const door=!j&&k%2===0
    const y=j?h*.63:door?.07:.88,Y=j?h*.9:h*.355
    box(x,r+.07,y-.055,Y+.06,navy,.07)
    rect(j||door?plaster:glass,x-r,x+r,y,Y,j||door?teal:dark,.1)
    for(let i=-2;i<=2;i++){
     const u=x+i*r/3
     rect(metal,u-.016,u+.016,y,Y,navy,.128)
    }
    if(door)rect(metal,x-.04,x+.04,y,Y,navy,.14)
   }
  }
  const edge=colour(0x67483a)
  box(0,mid+.48,h-.11,h+.03,edge,.61)
  return
 }
 // Sunrise Eye Care, Kannur. A three-storey glass bay sits inside a
 // pair of recessed ochre strips, above the shaded entrance steps.
 if(kind==='sunrise'){
  const cream=colour(0xffe5b2),gold=colour(0xb2783c),sky=colour(0x427da1)
  rect(plaster,-mid,mid,0,h,cream,0)
  rect(glass,-mid+.6,mid-.6,.25,h-1.2,blue,.08)
  const r=mid*.56
  box(0,r,3,h+.45,cream,.54)
  rect(glass,-r*.5,r*.5,4.65,h-.68,sky,.59)
  for(let j=-2;j<=2;j++)rect(metal,j*r/5-.028,j*r/5+.028,4.65,h-.68,dark,.63)
  for(let j=0;j<5;j++){
   const y=4.65+(h-5.33)*j/5
   rect(metal,-r*.5,r*.5,y,y+.05,dark,.64)
  }
  for(const s of [-1,1]){
   box(s*r*.72,r*.085,4.12,h-.51,gold,.65)
   for(let j=0;j<23;j++){
    const y=4.34+(h-5.2)*j/23
    rect(metal,s*r*.72-.19,s*r*.72+.19,y,y+.045,brown,.68)
   }
   box(s*(r-.22),.23,0,3.1,cream,.55)
   box(s*mid*.93,.29,0,h-.63,ivory,.48)
  }
  box(0,r+.27,2.87,3.09,ivory,1.48)
  for(let j=0;j<4;j++)box(0,r-.51,-.34,.62-.15*j,grey,1.05+j*.29)
  box(0,r+.24,h+.33,h+.55,cream,.99)
  return
 }
 if(kind==='br-hospital'){
  const sandstone=colour(0xaf8e79),saffron=colour(0xe6b468)
  rect(plaster,-mid,mid,0,h,ivory,0)
  for(const s of [-1,1]){
   box(s*mid*.858,mid*.142,0,h+.42,sandstone,.18)
   for(let i=1;i<24;i++)rect(plaster,s*mid*.858-mid*.142,s*mid*.858+mid*.142,i*h/24,i*h/24+.032,ivory,.22)
  }
  for(let j=0;j<3;j++){
   const y=j*h/3,Y=y+h/3
   for(let i=-3;i<=3;i++){
    const u=i*width/7.1,r=width/19
    rect(glass,u-r,u+r,y+.73,Y-.67,dark,.26)
    for(let t=-1;t<=1;t++)rect(metal,u+t*r*.5-.03,u+t*r*.5+.03,y+.73,Y-.67,ivory,.29)
    rect(metal,u-r,u+r,(y+Y)*.5,(y+Y)*.5+.065,ivory,.29)
   }
   box(0,mid,Y-.17,Y,ivory,.61)
  }
  for(const s of [-1,1])box(s*5.7,.34,0,3.1,saffron,2.6,1.98)
  box(0,7,2.95,3.44,saffron,2.95)
  box(0,mid*.74,h,h+1.27,ivory,.28)
  box(0,mid*.74,h+1.25,h+1.39,colour(0xbd4337),.31)
  return
 }
 if(kind==='dental'||kind==='dental-wing'||kind==='research'||kind==='research-wing'){
  const research=kind.startsWith('research'),tower=!kind.endsWith('-wing')
  const body=research?colour(0xb55a42):colour(0xe6e6e1),trim=research?ivory:colour(0x526480)
  const levels=research?8:7,bays=tower?3:4,r=width/bays
  const pediment=(x:number,y:number,r:number,rise:number,d:number)=>{
   plaster.quad(p(x-r,y,d),p(x+r,y,d),p(x,y+rise,d),p(x,y+rise,d),body,r,rise)
   for(const s of [-1,1]){
    const e=x+r*s
    plaster.quad(p(e,y,d+.04),p(x,y+rise,d+.04),p(x,y+rise+.19,d+.04),p(e,y+.19,d+.04),trim,r/2,.1)
    metal.quad(p(e,y+.19,d+.04),p(x,y+rise+.19,d+.04),p(x,y+rise+.19,-1),p(e,y+.19,-1),trim,r/2,1)
   }
  }
  rect(plaster,-mid,mid,0,h,body,0)
  for(let j=0;j<levels;j++){
   const y=h*j/levels,Y=h*(j+1)/levels
   box(0,mid,Y-.31,Y,trim,.55)
   for(let k=0;k<bays;k++){
    const u=(k+.5)*r-mid,door=!j&&tower&&k===1
    const lo=door?.09:y+(Y-y)*.32,hi=Y-(Y-y)*.26
    rect(glass,u-r*.355,u+r*.355,lo,hi,door?brown:blue,.12)
    for(let l=-2;l<=2;l++)rect(metal,u+l*r*.12-.054,u+l*r*.12+.054,lo,hi,ivory,.17)
    box(u,r*.393,lo-.12,lo,trim,.24)
    if(research||tower&&k===1)pediment(u,hi+.06,r*.43,.5,.29)
   }
  }
  for(let k=0;k<=bays;k++)box(k*r-mid,.14,0,h,trim,.39)
  if(tower){
   box(0,mid+.32,h-.23,h+.06,trim,.83)
   pediment(0,h+.06,mid+.26,research?2.5:2,.79)
   const y=research?6.3:4.5
   box(0,mid*.82,y-.35,y,trim,2.43)
   for(const s of [-1,1])for(const t of [.61,.73])box(s*mid*t,.18,0,y,ivory,2.31,1.94)
   if(research)pediment(0,y,mid*.82,2,2.41)
  }
  return
 }
 if(kind==='mgm'||kind==='mgm-wing'){
  const coral=colour(0xcd6256),pink=colour(0xffe5dd),sky=colour(0x3e839a)
  const tower=kind==='mgm',level=h/3
  rect(plaster,-mid,mid,0,h,pink,0)
  for(let j=0;j<3;j++){
   const y=j*level,Y=y+level
   if(tower){
    const r=j===0?mid*.75:mid*.28
    rect(glass,-r,r,y+(j?.84:.12),Y-.47,j?sky:dark,.08)
    for(let i=-1;i<=1;i++)rect(metal,i*r*.54-.04,i*r*.54+.04,y+(j?.84:.12),Y-.47,pink,.14)
   }else{
    rect(glass,-mid,mid,y+(j?1:.13),Y-.49,dark,.09)
    const n=Math.ceil(width/3.3)
    for(let k=0;k<=n;k++)box(k*width/n-mid,.095,y,Y,pink,.24)
   }
   const lip=tower?1.25:.89
   metal.quad(p(-mid,Y,.09),p(mid,Y,.09),p(mid,Y-.42,lip),p(-mid,Y-.42,lip),j===2?brown:coral,width/2,.58)
   box(0,mid,Y-.54,Y-.42,j===2?brown:coral,lip)
  }
  return
 }
 if(kind==='ananthapuri'){
  // The glass skin continues around the end of the three projecting fins.
  const silver=colour(0xc7cfd6),sky=colour(0x19679b),frame=colour(0x223449)
  const canopy=h*.22
  rect(glass,-mid,mid,0,canopy,dark,0)
  rect(glass,-mid,mid,canopy,h,sky,.06)
  for(let j=0;j<30;j++){
   const x=width*j/30-mid
   rect(metal,x,x+.078,canopy,h,frame,.17)
   if(j%2===0)rect(metal,x,x+.11,0,canopy,silver,.16)
  }
  for(let i=1;i<13;i++){
   const y=canopy+i*(h-canopy)/13
   rect(metal,-mid,mid,y,y+.073,frame,.19)
  }
  for(let k=0;k<3;k++){
   const y=canopy+(k+1)*(h-canopy)/4
   const half=mid*(.82-k*.055)
   box(0,half,y-.7,y+.42,silver,1.15)
   rect(metal,-half,half,y-.8,y-.7,frame,1.17)
   for(let j=-9;j<=9;j++){
    const x=half*j/10
    rect(metal,x-.025,x+.025,y-.7,y+.42,grey,1.17)
   }
  }
  for(let j=-2;j<=2;j++)box(j*mid*.47,.32,-.3,canopy,ivory,2.65,2.02)
  box(0,mid,canopy-.37,canopy+.79,ivory,3.14)
  box(0,mid,-2.1,.06,grey,2.9)
  for(let i=-14;i<=14;i++)rect(metal,i*mid/15-.03,i*mid/15+.03,canopy-.37,canopy+.79,grey,3.16)
  box(0,mid,h-.2,h+.09,frame,.29)
  return
 }
 if(kind==='sjcet'){
  const red=colour(0xb13a35),sand=colour(0xf2c097),slate=colour(0x243442)
  const r=mid*.163
  rect(plaster,-mid,mid,0,h,red,0)
  for(let j=0;j<4;j++){
   const y=h*j/4,Y=h*(j+1)/4
   rect(glass,-mid,mid,y+.62,Y-.58,dark,.08)
   box(0,mid,Y-.37,Y,ivory,.36)
   for(const side of [-1,1]){
    const x=side*mid*.57
    box(x,mid*.16,y,y+.81,red,.21)
    box(x,mid*.16,Y-.82,Y-.34,red,.21)
    for(const t of [-1,0,1])rect(metal,x+t*.66-.04,x+t*.66+.04,y+.8,Y-.8,slate,.24)
   }
  }
  const gable=(x:number,radius:number,y:number,rise:number,d:number,c:Color)=>{
   plaster.quad(p(x-radius,y,d),p(x+radius,y,d),p(x,y+rise,d),p(x,y+rise,d),c)
   for(const side of [-1,1]){
    const e=x+radius*side
    roof.quad(p(e,y,d+.24),p(x,y+rise,d+.24),p(x,y+rise,-5),p(e,y,-5),tile,radius/2,2.8)
    plaster.quad(p(e,y,d+.26),p(x,y+rise,d+.26),p(x,y+rise+.17,d+.26),p(e,y+.17,d+.26),ivory)
   }
  }
  for(const s of [-1,1]){
   for(const t of [.4,.73,.82,.91,.99])box(s*t*mid,.115,0,h,ivory,.63)
   const x=s*.284*mid
   box(x,mid*.115,0,h,ivory,.38)
   rect(glass,x-.52,x+.52,1,h-.74,slate,.42)
   gable(x,mid*.134,h,1.22,.54,slate)
   gable(s*mid*.77,mid*.26,h,1.44,.7,red)
  }
  // Continuous clay roof behind the two pairs of projecting gables.
  roof.quad(p(-mid,h+.03,.04),p(mid,h+.03,.04),p(mid,h+2.33,-6),p(-mid,h+2.33,-6),tile,width/2.6,2.6)
  roof.quad(p(-mid,h+2.33,-6),p(mid,h+2.33,-6),p(mid,h,-12),p(-mid,h,-12),tile,width/2.6,2.6)
  for(const s of [-1,1]){
   plaster.quad(p(s*mid,h,0),p(s*mid,h,-12),p(s*mid,h+2.33,-6),p(s*mid,h+2.33,-6),red,4,1)
  }
  const upper=h+2.9
  box(0,r,0,upper,sand,.87)
  gable(0,r+.17,upper,1.83,.95,sand)
  for(const s of [-1,1]){
   const x=s*r*.82
   rect(glass,x-.23,x+.23,0,upper,slate,.95)
   box(s*r,.096,0,upper,ivory,1.01)
   for(let i=1;i<4;i++){
    const y=h*i/4
    rect(glass,s*.35-.27,s*.35+.27,y+.76,y+2.26,dark,1.02)
   }
   box(s*2.33,.19,0,3.5,ivory,2.57,2.16)
  }
  rect(glass,-r,r,0,3.24,dark,1.07)
  box(0,2.81,3.19,3.75,ivory,2.9)
  const cy=h+1.35
  for(let j=0;j<24;j++){
   const at=(k:number,size:number)=>p(size*Math.sin(k*Math.PI/12),cy+size*Math.cos(k*Math.PI/12),1.12)
   plaster.quad(at(j,0),at(j,.58),at(j+1,.58),at(j+1,0),ivory)
   metal.quad(at(j,.58),at(j,.68),at(j+1,.68),at(j+1,.58),slate)
  }
  rect(metal,-.037,.037,cy,cy+.46,slate,1.15)
  rect(metal,0,.33,cy-.04,cy+.04,slate,1.15)
  return
 }
 if(kind==='vadakkekara'){
  const mint=colour(0x99cbae),timber=colour(0x55382a),sea=colour(0x38645e)
  rect(plaster,-mid,mid,0,h,mint,0)
  rect(plaster,-mid,mid,0,.52,sea)
  for(let j=0;j<8;j++){
   const x=width*((j+.5)/8-.5),door=j===1||j===4||j===6
   rect(glass,x-.75,x+.75,door?0:.98,h-.46,door?timber:dark,.11)
   for(let k=-2;k<=2;k++)rect(metal,x+k*.29-.024,x+k*.29+.024,door?0:.98,h-.46,timber,.14)
   box(x-width/16,.075,-.13,h-.29,timber,1.26,1.11)
  }
  box(0,mid,-.44,.09,grey,1.46)
  roof.quad(p(-mid,h,.01),p(mid,h,.01),p(mid,h-.4,1.64),p(-mid,h-.4,1.64),tile,width/2.6,.7)
  rect(plaster,-mid,mid,h-.55,h-.39,timber,1.64)
  const x=mid*.37
  for(const s of [-1,1]){
   const u=x+s*1.49
   roof.quad(p(u,h-.36,2.22),p(x,h+.54,2.22),p(x,h+.54,-1),p(u,h-.36,-1),tile,.68,1.35)
   plaster.quad(p(u,h-.36,2.22),p(x,h+.54,2.22),p(x,h+.42,2.22),p(u,h-.48,2.22),ivory)
  }
  return
 }
 if(kind==='thathampally'||kind==='thathampally-wing'){
  const c=colour(0xf7f7ef),grille=colour(0x252a31),wing=kind==='thathampally-wing'
  rect(plaster,-mid,mid,0,h,c,0)
  const n=wing?7:8
  for(let row=0;row<3;row++){
   const y=h*row/3,Y=y+h/3
   const bottom=row?y+.92:0
   rect(glass,-mid,mid,bottom,Y-.37,row===2&&!wing?grille:dark,.08)
   for(let i=0;i<=n;i++){
    const x=width*i/n-mid
    box(x,.135,y,Y,c,.49)
    if(i===n||row<1)continue
    if(row===2&&!wing){
     for(let k=1;k<10;k++)rect(metal,x+k*width/n/10-.027,x+k*width/n/10+.027,bottom,Y-.37,grey,.16)
    }else{
     for(let k=0;k<3;k++)rect(metal,x+.1,x+width/n-.1,y+.96+k*.14,y+1+k*.14,grey,.38)
    }
   }
   box(0,mid,Y-.4,Y,c,.7)
   if(row)box(0,mid,y,y+.84,c,.45)
  }
  if(wing){
   const x=mid-2.3
   box(x,1.03,h,h+2.2,c,.64)
   rect(glass,x-.68,x+.68,h+.33,h+1.81,dark,.7)
   box(x,1.34,h+2.17,h+2.37,grey,1.02,-1.2)
   cross(x,h+2.37,.57,.46)
  }
  return
 }
 if(kind==='pala-terminal'){
  // Recessed bays under the continuous passenger platform canopy.
  const coral=colour(0xb86451),ledge=h*.49
  rect(plaster,-mid,mid,0,h,coral,0)
  rect(glass,-mid,mid,0,ledge,dark)
  for(let i=0;i<18;i++){
   const a=width*i/18-mid,b=a+width/18
   rect(glass,a+.13,b-.13,h*.59,h*.83,blue,.13)
   rect(metal,a,a+.09,h*.56,h*.86,ivory,.18)
   if(i%2===0)box(a+.13,.16,0,ledge,ivory,1.15,.84)
  }
  box(0,mid,ledge-.19,ledge+.13,ivory,1.52)
  box(0,mid,h*.86,h,coral,.22)
  return
 }
 if(kind==='kottayam-lulu'){
  const ochre=colour(0xe4b567)
  rect(plaster,-mid,mid,0,h,ochre,0)
  // The grey end block is on the viewer's right. The mapped wall
  // runs right-to-left when seen from the forecourt.
  rect(plaster,-mid,-mid*.73,0,h,grey,.13)
  for(let i=0;i<4;i++)for(let j=0;j<3;j++){
   const x=-mid*(.95-.077*j)
   rect(glass,x-1.53,x+1.53,h*(.12+i*.2),h*(.21+i*.2),dark,.21)
  }
  for(let i=-8;i<10;i++){
   const x=mid*.09*i
   box(x,.1,0,h,colour(0xb88f51),.16)
  }
  box(0,mid*.45,0,h*.91,ochre,.32)
  rect(glass,-mid*.41,mid*.41,h*.51,h*.7,blue,.39)
  rect(glass,-mid*.24,mid*.24,0,h*.38,dark,.42)
  for(let n=-12;n<=12;n++){
   const x=n*mid*.033
   rect(metal,x-.07,x+.07,h*.51,h*.7,grey,.45)
   if(Math.abs(n)<=7)rect(metal,x-.045,x+.045,0,h*.38,grey,.47)
  }
  for(const y of [.51,.605,.7])box(0,mid*.42,h*y-.1,h*y+.12,ivory,.58)
  box(0,mid*.31,h*.37,h*.4,ivory,2.7)
  for(const x of [-.23,-.077,.077,.23]){
   box(mid*x,.21,0,h*.26,ivory,2.47,2.03)
   for(const s of [-1,1]){
    const a=mid*x,b=a+s*3.12
    plaster.quad(p(a-.21,h*.24,2.48),p(a+.21,h*.24,2.48),p(b+.21,h*.37,2.48),p(b-.21,h*.37,2.48),ivory)
   }
  }
  for(const s of [-1,1]){
   const x=s*mid*.57
   rect(glass,x-mid*.094,x+mid*.094,0,h*.27,dark,.26)
   for(let k=-3;k<=3;k++)rect(metal,x+1.42*k-.06,x+1.42*k+.06,0,h*.27,grey,.3)
   box(x,mid*.103,h*.27,h*.3,ivory,1.26)
  }
  return
 }
 const stone=kind==='vimalagiri',aqua=kind==='cherthala'
 const steps=(span:number,n:number)=>{
  for(let i=0;i<n;i++){
   const y=(n-i-1)*.15
   box(0,span+i*.04,i===n-1?-1.8:y-.15,y,grey,1.25+i*.34,i===0?0:1.25+(i-1)*.34)
  }
 }
 const wall=stone?grey:aqua?colour(0x5cbba6):ivory
 rect(plaster,-mid,mid,0,h,wall,0)
 if(kind==='changanassery'){
  // Three unequal ogee crowns and a pierced gallery above five doors.
  steps(mid*.98,9)
  for(let i=-2;i<=2;i++){
   const x=i*width*.18
   arch(x,.95,width*.045,h*.42,brown,.16)
   for(const s of [-1,0,1])rect(metal,x+s*.34-.03,x+s*.34+.03,h*.37,h*.44,ivory,.21)
  }
  for(let i=-2.5;i<=2.5;i++){
   const x=i*width*.18
   box(x,.19,1.12,h*.51,ivory,.73,.35)
   for(const y of [1.12,h*.51-.28])box(x,.26,y,y+.28,ivory,.79,.3)
  }
  box(0,mid,h*.51,h*.56,ivory,.8)
  for(let i=-25;i<=25;i++)rect(plaster,i*width/52-.05,i*width/52+.05,h*.56,h*.66,ivory,.75)
  box(0,mid,h*.66,h*.685,ivory,.8)
  for(const side of [-1,0,1]){
   const x=side*width*.32,r=width*.16,rise=side?3.8:6.1
   const edge=(k:number,s:number,o:number)=>p(x+s*(r*(1-k*k*(3-2*k))+.15+o),h+k*rise,.11+o*.4)
   for(let i=0;i<12;i++){
    const a=i/12,b=(i+1)/12
    plaster.quad(edge(a,-1,0),edge(a,1,0),edge(b,1,0),edge(b,-1,0),ivory)
    for(const s of [-1,1])plaster.quad(edge(a,s,0),edge(b,s,0),edge(b,s,.16),edge(a,s,.16),grey)
   }
   arch(x,h*.7,r*.42,h*.47,blue,.26)
   cross(x,h+rise,1.15,.3)
  }
  return
 }
 if(aqua){
  for(const side of [-1,1]){
   const x=mid*.79*side
   box(x,mid*.18,0,h,wall,.58)
   for(const y of [.13,.54])arch(x,h*y,.58,h*.29,blue,.64)
   spire(x,h,1.39,2.25,tile)
  }
  rose(0,h*.68,mid*.255,.34)
  arch(0,0,1.55,h*.33,brown,.25)
  for(const s of [-1,1])
   roof.quad(p(0,h*.43,.08),p(mid*.52*s,h*.26,.08),p(mid*.52*s,h*.26,1.34),p(0,h*.43,1.34),tile,2,1)
  cross(0,h,1.1,.21)
  return
 }
 const r=mid*.37,Y=h+(stone?8:12)
 box(0,r,0,Y,wall,.64)
 steps(mid*.91,3)
 // Nested stone reveals, projecting buttresses and the central doors.
 for(let i=2;i>=0;i--)arch(0,.24,r*(.53+i*.054),h*.42+i*.19,i===0?brown:stone?grey:ivory,.74+(2-i)*.085)
 for(const s of [-1,1]){
  box(s*(r-.29),.2,0,h*.46,wall,1.03)
  box(s*(r-.29),.29,0,.83,grey,1.12)
  rect(metal,s*.22-.038,s*.22+.038,1.16,1.62,brass,.96)
 }
 rect(plaster,-.044,.044,.25,h*.38,dark,.95)
 for(const s of [-1,1]){
  arch(mid*s*.67,stone?.95:.24,r*.37,h*.34,stone?blue:brown,.18)
  arch(mid*s*.67,h*.46,r*.33,h*.39,blue,.22)
  box(s*(r-.09),.16,0,Y+.66,wall,.83)
  box(s*mid*.9,.35,0,h+.56,wall,.65)
  spire(s*mid*.9,h+.56,.56,stone?5:2.4,dark)
  arch(s*r*.42,h+1.5,r*.26,Y-h-2.6,dark,.75)
 }
 for(const y of [h*.46,h,Y])box(0,r+.25,y-.24,y,wall,.91)
 if(stone){
  arch(0,h*.56,r*.49,h*.37,blue,.86)
  for(const s of [-1,1])spire(s*(r-.09),Y+.66,.5,4,dark)
  spire(0,Y,r,12,dark)
 }
 else{
  rose(0,h*.75,Math.min(1.36,r*.6),.85)
  for(const s of [-1,1])spire(s*(r-.09),Y+.66,.46,1.45,grey)
  cross(0,Y,1.8,.53)
 }
}
