import * as T from 'three/webgpu'
import {Assembly,contactShade,vehicleLabel,type Vec} from './vehicleSurfaces.ts'
import {person} from './people.ts'
import {selectedCar,regional,vehicleScale,type PlayerCarId} from './vehicleCatalog.ts'
import {coachwork,paintBody,isSport,openCabin,highClearance,type Body,type Shape,type Style} from './vehicleCoachwork.ts'
import {numberPlatePosition,vehicleFace,vehicleFascias} from './vehicleFacias.ts'
import {glasshouse} from './vehicleGreenhouse.ts'
import {specialCoachwork} from './vehicleSpecials.ts'
import {cockpitHands,cockpitWheel,wheelRadius} from './vehicleCockpit.ts'
import {cabinTrim,premiumDashboard} from './vehicleDashboard.ts'
import {cockpitShifter} from './vehicleGearshift.ts'

type CarKey=[Style,number,number,number,number,number,readonly[number,number,number,number],T.ColorRepresentation]

type Regional=(typeof regional)[number]
type Original=Exclude<PlayerCarId,Regional['id']>
const playerShapes:Record<Original,CarKey>={
 sundown:['rally',1.81,3.99,1.415,.863,.33,[-.65,-.28,.48,.821],0xffe8c5],
 lagoon:['roadster',1.77,3.73,1.225,.751,.321,[-.60,-.24,.31,.60],0xf5cc8a],
 kaveri:['tourer',1.91,4.58,1.31,.832,.349,[-.40,-.03,.43,.773],0xd7d4c4],
 monsoon:['trail',1.91,4.12,1.98,1.12,.41,[-.56,-.41,.78,.91],0xf0dfbc],
 scarlet:['wedge',1.98,4.47,1.19,.746,.339,[-.751,-.288,.302,.79],0x3b2548],
 pepper:['pickup',1.51,3.57,1.76,.96,.292,[-.91,-.80,-.14,-.12],0xffebd1],
 coconut:['camper',1.81,4.28,2.04,1.09,.348,[-.92,-.75,.76,.94],0xffebcd],
 backwater:['classic',1.83,4.72,1.48,.92,.353,[-.43,-.25,.42,.65],0xf0deab],
 neelam:['electric',1.94,4.61,1.45,.84,.355,[-.58,-.24,.36,.87],0xd9e1ff],
 firefly:['street',1.88,4.29,1.305,.815,.335,[-.49,-.14,.34,.69],0xffdc9f],
 thumba:['bubble',1.64,3.31,1.565,.826,.284,[-.81,-.445,.47,.862],0x394158],
 ponmudi:['estate',1.84,4.62,1.465,.865,.34,[-.57,-.24,.74,.931],0xb8c4bb],
 periyar:['expedition',1.93,4.84,1.935,1.135,.407,[-.54,-.378,.222,.328],0xf0cb83],
 anila:['targa',1.85,4.23,1.263,.785,.335,[-.66,-.315,.28,.52],0xe9dcd1],
 kadal:['electricGT',1.98,4.81,1.365,.828,.369,[-.632,-.272,.315,.91],0x8bdcea],
 nilgiri:['prototype',2.01,4.63,1.166,.705,.336,[-.76,-.34,.115,.658],0xe2b363]
}

type TrafficKind='auto'|'bus'|'sedan'|'suv'|'taxi'|'truck'|'van'
type RoadSpec=[CarKey,T.ColorRepresentation,T.ColorRepresentation]
const roadShapes:Record<Exclude<TrafficKind,'auto'|'bus'>,readonly[RoadSpec,RoadSpec]>={
 sedan:[
  [['commuter',1.63,3.62,1.47,.85,.285,[-.58,-.26,.57,.86],0xefe7d9],0xa3c878,0xb25646],
  [['classic',1.73,4.38,1.49,.89,.313,[-.46,-.23,.38,.64],0xdacbb7],0x678d99,0xc48f67]
 ],
 suv:[
  [['trail',1.82,4.09,1.86,1.06,.369,[-.55,-.36,.71,.92],0x282e37],0x7c8d94,0x855940],
  [['commuter',1.84,4.25,1.70,1.02,.352,[-.63,-.26,.57,.88],0xc8d2d4],0xcd9d62,0x875e6e]
 ],
 taxi:[
  [['taxi',1.66,4.04,1.5,.855,.29,[-.48,-.21,.43,.64],0xf2ad29],0xf5ebdb,0xefdcaf],
  [['van',1.78,4.36,1.83,1.02,.325,[-.77,-.53,.66,.91],0xe6b331],0xe7e9dd,0xb3c3c4]
 ],
 van:[
  [['van',1.74,4.11,1.91,1.03,.313,[-.91,-.72,.77,.94],0xc5d1d3],0x9dbece,0xe7dcca],
  [['camper',1.79,4.17,2.04,1.11,.327,[-.9,-.72,.67,.91],0xf3e7ce],0xbe735c,0x69a5a0]
 ],
 truck:[
  [['pickup',1.65,4.39,1.84,.93,.315,[-.91,-.76,-.21,-.15],0xecc978],0x5f9e8b,0xdaa251],
  [['cargo',2.15,5.58,2.74,1.22,.397,[-.93,-.83,-.33,-.28],0xe5b855],0x467e99,0xbd6338]
 ]
}

const dark=0x252942,black=0x1e212a,metal=0xa0a9b5,chrome=0xd5dce2,cream=0xf4e7cd
const rearGlass=0x345364,openGlass=0x63869a,rubber=0x20232c
export function vehicleSeed(value:string|number){
 if(typeof value==='number')return (Math.imul(value,1664525)+1013904223)>>>0
 let h=2166136261
 for(let i=0;i<value.length;i++)h=Math.imul(h^value.charCodeAt(i),16777619)
 return h>>>0
}
export function trafficVariant(seed:string|number){return vehicleSeed(seed)%4}

function scaleVehicle(root:T.Group){
 root.scale.setScalar(vehicleScale)
 const data=root.userData
 data.modelScale=vehicleScale
 for(const key of ['nose','length','width','height','track','wheelbase','frontAxle','tyreRadius']){
  if(typeof data[key]==='number')data[key]*=vehicleScale
 }
 for(const key of ['eye','bonnet','headlights','gauge']){
  if(data[key])data[key]=data[key].map((n:number)=>n*vehicleScale)
 }
 return root
}

function shape(entry:CarKey,color:T.ColorRepresentation):Shape{
 const [style,width,length,height,belt,wheel,cabin,accent]=entry
 return {style,width,length,height,belt,wheel,cabin,accent,color}
}
function covers(style:Style){return style==='pickup'||style==='cargo'||style==='expedition'}
function vanlike(style:Style){return style==='camper'||style==='van'||style==='pickup'||style==='cargo'}
function lamp(assembly:Assembly,front:boolean,x:number,y:number,z:number,w:number,h:number,round:boolean,tint?:number){
 const dz=front?-1:1
 assembly.box('rubber',dark,[x,y,z],[w+.033,h+.026,.05],round?.062:.017)
 if(round){
  assembly.rod('trim',chrome,[x,y,z],[x,y,z+dz*.034],w*.51,12)
  assembly.rod(front?'white':'red',tint??(front?0xffecba:0xdf2433),[x,y,z+dz*.033],[x,y,z+dz*.048],w*.44,12)
 }else assembly.box(front?'white':'red',tint??(front?0xfff0c3:0xe02c41),[x,y,z+dz*.033],[w,h,.031],.011)
}

function tyre(a:Assembly,r:number,width:number,side:number,detail:boolean,style:Style,center:Vec=[0,0,0]){
 const half=width*.5,live=isSport(style),segments=detail?24:14
 const rim=r*(highClearance(style)?.635:live?.766:.684)
 const thick=detail&&live?side*.013:0
 const profile=(points:readonly (readonly [number,number])[])=>new T.LatheGeometry(
  points.map(([u,v])=>new T.Vector2(u,v)),segments).rotateZ(-Math.PI/2).rotateZ(thick).translate(...center)
 a.add('rubber',0x201f28,profile([
  [rim,-half],[r*.853,-half],[r*.942,-half*.93],[r*.988,-half*.69],[r,-half*.39],
  [r,half*.39],[r*.988,half*.69],[r*.942,half*.93],[r*.853,half],[rim,half]
 ]))
 const face=side*(half+.002)
 const rimOutline:[number,number][]=[
  [rim*.88,face-side*.024],[rim,face-side*.007],[rim*.993,face+side*.010],
  [rim*.928,face+side*.011],[rim*.869,face-side*.021]
 ]
 a.add('trim',live?0xa7acb7:0x95969f,profile(side<0?rimOutline.reverse():rimOutline))
 const p=(x:number,y=0,z=0):Vec=>[center[0]+x-y*thick,center[1]+y+x*thick,center[2]+z]
 a.rod('trim',0x555769,p(face-side*.042),p(face-side*.028),rim*.797,segments)
 a.rod('trim',live?0xa5a8b5:0xabadb9,p(face-side*.029),p(face+side*.011),rim*.27,14)
 const count=live?10:detail?7:5
 for(let i=0;i<count;i++){
  const t=i*Math.PI*2/count+.12,tip=t+(live?.137:.055)
  const sin=Math.sin(t),cos=Math.cos(t),s0=Math.sin(tip),c0=Math.cos(tip)
  const u=rim*.25,v=rim*.9,f=face+side*.005
  a.panel('trim',i%2===0?0xc0c2cb:0x9da0ae,[p(f,sin*u-.017,cos*u-.014),p(f,sin*u+.016,cos*u+.011),
   p(f-side*.011,s0*v+.017,c0*v+.014),p(f-side*.011,s0*v-.016,c0*v-.011)],[side,0,0])
 }
 if(detail&&live){
  const t=.65
  a.box('paint',style==='rally'?0xe9a23e:0xc34c52,p(face-side*.027,Math.sin(t)*rim*.69,Math.cos(t)*rim*.69),
   [.026,.083,.071],.017,.19)
  a.rod('trim',0x43485a,p(face+side*.01),p(face+side*.014),rim*.092,10)
 }
}

// Nearby steering and suspension need a separate local axle. The far
// model merges the identical tyre into the body to keep draw calls down.
function rollingTyre(body:T.Group,name:string,centre:Vec,r:number,width:number,side:number,style:Style,detail=false){
 const node=new T.Group(),assembly=new Assembly()
 tyre(assembly,r,width,side,detail,style)
 assembly.mount(node,detail)
 node.position.set(...centre);node.name='wheel_'+name
 body.add(node)
}

const plates:Record<Original,string>={
 sundown:'KL 05 SR 0170',lagoon:'KL 04 LG 1208',kaveri:'KL 09 KV 0780',monsoon:'KL 06 MN 4145',
 scarlet:'KL 07 SC 2860',pepper:'KL 38 PW 0110',coconut:'KL 16 CC 0650',backwater:'KL 03 BR 0840',
 neelam:'KL 01 NE 0990',firefly:'KL 14 FF 1200',
 thumba:'KL 22 TL 0240',ponmudi:'KL 21 PE 0465',periyar:'KL 37 PR 0580',anila:'KL 08 AP 0875',
 kadal:'KL 11 KS 1150',nilgiri:'KL 10 NA 1640'
}

function exteriorLabels(model:T.Group,asset:NonNullable<ReturnType<typeof selectedCar>>,s:Shape,b:Body){
 const {style,width}=s
 const seed=vehicleSeed(asset.id)
 const registration='base' in asset?'KL '+String(1+seed%14).padStart(2,'0')+' KD '+(1000+seed%9000):plates[asset.id]
 const plate=vehicleLabel(registration,'#fff5e0','#202637',.302,.074)
 plate.position.set(...numberPlatePosition(s,b,1))
 const front=vehicleLabel(registration,'#fff5e0','#202637',.269,.071)
 front.position.set(...numberPlatePosition(s,b,-1));front.rotation.y=Math.PI
 model.add(plate,front)
 if(style==='rally'){
  const y=vehicleFace(s,b,1).lampY+.023
  const name=vehicleLabel('S U N D O W N','#991c30','#f9d89a',.511,.071)
  name.position.set(0,y,b.face(1,0,y)+.022);model.add(name)
  for(const side of [-1,1]){
   const badge=vehicleLabel('17','#fbebd1','#a1252f',.239,.142)
   badge.rotation.y=side*Math.PI*.5;badge.position.set(...b.sidePoint(.201,.518,side,width*.007))
   model.add(badge)
  }
 }
}

function cargo(a:Assembly,s:Shape,b:Body,far:boolean){
 const {style,width,length,height,belt,color,accent,cabin}=s,W=width/2,L=length/2
 if(covers(style)){
  const start=cabin[3]*L+.037,z=(L+start)*.5
  const bedHeight=style==='cargo'?height-1.08:.278
  const bedWidth=style==='expedition'?width*.798:width*.95
  a.box('rubber',dark,[0,belt+.021,z],[bedWidth,.065,L-start])
  for(const side of [-1,1]){
   if(style==='expedition'){
    a.loft('paint',color,[start,start+.23,z,L-.26,L-.055].map((station,i)=>{
     const [x,y]=b.deck(station,side)
     return [[x,y,station],[x-side*.018,y+bedHeight*(i===4?.79:1),station],
      [x-side*.101,y+bedHeight*(i===4?.77:.97),station],[x-side*.119,y+.017,station]]
    }),[side,0,0])
   }else a.box('paint',style==='cargo'?accent:color,[side*(W-.06),belt+bedHeight*.5,z],[.093,bedHeight,L-start],.025)
   if(!far)for(let j=1;j<5;j++){
    a.box('trim',metal,[side*(style==='expedition'?bedWidth*.48:W-.006),belt+.048,z+(L-start)*(j/5-.5)],[.018,.108,.036],.006)
   }
  }
  a.box('paint',color,[0,belt+.142,L-.06],[style==='expedition'?bedWidth+.13:width-.11,.267,.103],.021)
  if(style==='cargo'){
   a.box('textile',0x566c48,[0,belt+bedHeight-.16,z],[width*.93,bedHeight*.69,(L-start)*.97],.10)
   if(!far)for(let i=0;i<3;i++)a.box('trim',0xaaa076,[0,belt+bedHeight+.03,z+(.28-i*.28)*(L-start)],[width*.953,.023,.044])
  }
 }
 if(style==='trail'){
  const r=s.wheel*.88,z=L+.114,y=belt+.08
  a.rod('rubber',rubber,[0,y,z-.115],[0,y,z+.095],r,far?12:20)
  a.rod('trim',metal,[0,y,z+.095],[0,y,z+.107],r*.58,12)
  a.rod('rubber',dark,[W*.96,belt,-L*.48],[W*.98,height-.08,-L*.32],.048,8)
  a.box('rubber',dark,[W*.98,height-.08,-L*.386],[.113,.081,.172],.024)
 }
 if(style==='camper'){
  for(const side of [-1,1])a.rod('trim',metal,[side*W*.67,height+.055,-L*.51],[side*W*.67,height+.055,L*.72],.026,6)
  for(const frac of [-.4,.05,.49,.69])a.rod('trim',chrome,[-W*.69,height+.057,L*frac],[W*.69,height+.057,L*frac],.022,6)
  a.box('textile',0x9b6940,[W*.23,height+.129,L*.33],[width*.36,.134,.57],.053)
 }
 if(style==='taxi')a.box('paint',0xf3b42a,[0,height+.043,0],[.41,.108,.17],.032)
}

function decor(a:Assembly,s:Shape,b:Body){
 const {style,length,color,accent,cabin}=s
 const L=length*.5
 if(style==='rally'||style==='tourer'){
  for(const side of [-1,1]){
   const x=side*(style==='rally'?.157:.329)
   const line=(start:number,end:number)=>{
    a.loft('paint',accent,Array.from({length:12},(_,i)=>{
     const z=T.MathUtils.lerp(start,end,i/11)
     return [x-.052,x+.052].map(t=>{
      const [u,y,v]=b.deck(z,t)
      return b.wrap([u,y+.005,v])
     })
    }),[0,1,0])
   }
   line(-L*.964,L*cabin[0]-.077)
   if(style==='rally')line(L*cabin[3]+.02,L*.986)
   if(style==='tourer')for(let i=0;i<4;i++){
    const z=-L*(.52+i*.041),[x,y]=b.deck(z,side*.55)
    a.box('trim',dark,[x,y+.003,z],[.141,.013,.021],.004)
   }
  }
 }
 if(style==='street')for(const k of [-1,1]){
  for(let i=0;i<3;i++){
   const z=.24+i*.226
   a.panel('paint',i===1?color:accent,[b.sidePoint(z-.30,.485,k,.009),b.sidePoint(z-.13,.746,k,.009),
    b.sidePoint(z+.032,.746,k,.009),b.sidePoint(z-.145,.485,k,.009)],[k,0,0])
  }
 }
 if(style==='wedge')for(const k of [-1,1]){
  a.loft('rubber',dark,[.22,.44,.72,.88].map((z,i)=>[
   b.sidePoint(z,.34+i*.08,k,.009),b.sidePoint(z,.54+i*.075,k,.012)
  ]),[k,0,0])
 }
}

function doorSeams(a:Assembly,s:Shape,b:Body,axles:readonly number[]){
 const {style,cabin,length}=s,L=length*.5
 const [f,p,q,r]=cabin.map(z=>z*L)
 const low=style==='trail'?.20:.14
 const start=Math.max(f+.047,axles[0]+b.arch+.026),end=Math.min(axles[1]-b.arch-.023,r-.07)
 if(end-start<.29)return
 for(const k of [-1,1]){
  const doorLengths=isSport(style)||style==='pickup'?[end]:[(p+q)*.5,end]
  let back=start
  for(const next of doorLengths){
   if(next-back<.24)continue
   const strips=[
    [[back,.973],[back+.054,.54],[back+.099,low]],
    [[back+.099,low],[(next+back)*.5,low],[next-.103,low]],
    [[next-.103,low],[next-.031,.51],[next,.971]]
   ]
   for(const line of strips){
    const samples=Array.from({length:11},(_,i)=>{
     const n=i<5?0:1,t=i/5-n
     const z=line[n][0]*(1-t)+line[n+1][0]*t,f=line[n][1]*(1-t)+line[n+1][1]*t
     return [b.sidePoint(z-.005,f-.009,k,.009),b.sidePoint(z+.005,f+.009,k,.009)]
    })
    a.loft('rubber',0x333039,samples,[k,0,0])
   }
   // A recessed finger cup and a bowed pull on each actual door.
   const centre=next-Math.min(.173,(next-back)*.42)
   const zs=[-.094,-.061,0,.061,.094].map(offset=>centre+offset)
   a.loft('rubber',black,zs.map((z,i)=>{
    const inset=i===0||i===4?.019:.053
    return [b.sidePoint(z,.624-inset,k,.012),b.sidePoint(z,.624+inset,k,.012)]
   }),[k,0,0])
   a.loft('trim',style==='classic'?chrome:metal,zs.map((z,i)=>{
    const bow=i===0||i===4?.012:.039
    return [b.sidePoint(z,.617,k,bow),b.sidePoint(z,.65,k,bow),b.sidePoint(z,.665,k,.009)]
   }),[k,0,0])
   back=next+.021
  }
 }
}

function interior(a:Assembly,body:T.Group,s:Shape,variant:number,player:boolean){
 const {style,width,height,belt,length,cabin,accent}=s
 const [f,p,q,r]=cabin.map(z=>z*length/2)
 const tall=vanlike(style)||highClearance(style)||style==='bubble'
 const cabOver=style==='pickup'||style==='cargo'
 const x=width*(style==='prototype'?.182:.239),y=belt-(tall?.24:.44),z=p+(q-p)*(openCabin(style)?.63:.40)
 const seatZ=z+(player&&cabOver?.127:player&&tall?.045:.026)
 const palette=cabinTrim(s)
 const upholstery=player?palette.seats:openCabin(style)?cream:0x383d50
 const dress=player?palette.trim:upholstery
 const dashLift=style==='camper'?.118:highClearance(style)||style==='van'||style==='bubble'?.143:cabOver?.148:0
 const dashZ=f+Math.max(cabOver?.133:.185,(p-f)*.47)
 const dashY=belt+.012+(player?dashLift:0)
 const floor=player?Math.max(.124,Math.min(y-.13,belt-.545)):Math.max(s.wheel*.85,belt-.475)
 const eyeY=Math.min(height-(player?.184:.125),y+.765),eyeZ=z+(cabOver?.245:tall?.131:.094)
 a.box('textile',black,[0,floor,(f+r)*.5],[width*.918,.141,r-f],.034)
 let gauge:Vec=[x,dashY+.115,dashZ+.139]
 if(player){
  gauge=premiumDashboard(a,body,s,[x,eyeY,eyeZ],dashY,dashZ,f,p,floor)
  const centerZ=Math.min(z-.14,dashZ+.43)
  const shiftZ=Math.max(dashZ+.417,Math.min(centerZ+.048,eyeZ-.55))
  const lift=dashLift*(cabOver?.95:.76)
  const rails=[shiftZ-.133,shiftZ-.036,Math.max(shiftZ+.11,centerZ+.11),Math.max(shiftZ+.232,centerZ+.232)]
  const tunnel=rails.map((zz,i)=>{
   const top=belt-.217+lift*(1-i*.17)+(3-i)*.022,w=.098+i*.012
   return [[-w,top-.038,zz],[-w*.816,top-.009,zz],[0,top+.011,zz],[w*.816,top-.009,zz],[w,top-.038,zz]] as Vec[]
  })
  a.loft('textile',palette.skin,tunnel,[0,1,0])
  for(const side of [-1,1])a.loft('rubber',palette.dash,tunnel.map(row=>{
   const edge=row[side<0?0:4]
   return [edge,[edge[0],floor,edge[2]]]
  }),[side,0,0])
  const back=tunnel[3]
  a.panel('rubber',palette.dash,[...back,[back[4][0],floor,rails[3]],[back[0][0],floor,rails[3]]],[0,0,1])
  cockpitShifter(body,[0,belt-.176+lift,shiftZ],s)
 }else{
  a.box('rubber',0x292938,[0,dashY,dashZ],[width*.888,.145,.331],.056)
  a.box('textile',dress,[0,dashY-(dashY-floor)*.55,dashZ+.041],[width*.892,dashY-floor,.15],.041)
  a.box('trim',accent,[0,dashY-.048,dashZ+.166],[width*.835,.024,.024],.007)
 }
 for(const side of [-1,1]){
  a.box('textile',upholstery,[side*x,y,seatZ-.127],[width*.29,.135,.38],.06)
  a.box('textile',upholstery,[side*x,y+.243,seatZ+.077],[width*.29,.48,.16],.063,.11)
  a.box('textile',dark,[side*x,y+.546,seatZ+(cabOver?.164:.126)],[width*.124,.171,.132],.045,.11)
  // The outer skin is single-sided, so the full door card closes the cabin from this side.
  const dx=side*width*(style==='prototype'?.342:.391),dz=(f+r)*.5
  a.box('textile',dress,[dx,(belt+floor)*.5,dz],[.080,belt-floor,r-f-.053],.041)
  a.box('rubber',dark,[dx,belt-.029,dz],[.093,.066,r-f-.053],.026)
  a.box('textile',upholstery,[dx-side*.045,belt-.154,z-.069],[.062,.163,Math.min(r-f-.05,.624)],.032)
  a.box('trim',metal,[dx-side*.08,belt-.056,z-.113],[.029,.028,.196],.009)
  if(player){
   const frontDoor=Math.min(r-.065,dashZ+.121),backDoor=Math.max(frontDoor+.12,Math.min(r-.06,z+.39))
   a.loft('textile',palette.skin,[frontDoor,frontDoor+(backDoor-frontDoor)*.28,frontDoor+(backDoor-frontDoor)*.76,backDoor].map((zz,i)=>{
    const x=dx-side*(.054+.042*Math.sin(i*Math.PI/3)),y=belt-.092-i*.024
    return [[x,y+.024,zz],[x-side*.029,y-.015,zz],[x-side*.029,y-.079,zz],[x,y-.125,zz]]
   }),[-side,.03,0])
   const railZ=Math.max(f+.076,dashZ+.189)
   a.rod('trim',palette.stitch,[dx-side*.073,belt-.072,railZ],[dx-side*.084,belt-.117,backDoor],.006,6)
   a.rod('trim',metal,[dx-side*.062,belt-.126,z-.044],[dx-side*.117,belt-.146,z+.094],.013,7)
   a.box('rubber',dark,[dx-side*.101,belt-.155,z-.121],[.036,.024,.091],.008,-.13)
   for(const zz of [z-.14,z-.113,z-.087])a.box('trim',0x858f9f,[dx-side*.102,belt-.142,zz],[.026,.008,.013],.004)
   a.rod('rubber',0x3a4150,[dx-side*.066,floor+.152,dashZ+.204],[dx-side*.076,floor+.152,dashZ+.204],.079,18)
   a.rod('trim',0x57677d,[dx-side*.075,floor+.152,dashZ+.204],[dx-side*.080,floor+.152,dashZ+.204],.065,18)
   a.rod('rubber',dark,[dx-side*.080,floor+.152,dashZ+.204],[dx-side*.082,floor+.152,dashZ+.204],.059,18)
   for(const end of [-1,1]){
    const seatX=side*x+end*width*.112
    a.box('textile',palette.skin,[seatX,y+.034,seatZ-.151],[.067,.102,.341],.027)
    a.box('textile',palette.skin,[seatX,y+.245,seatZ+.041],[.073,.392,.106],.033,.15)
   }
  }
 }
 if((!covers(style)||style==='expedition')&&!openCabin(style)&&style!=='wedge'&&style!=='prototype'){
  a.box('textile',upholstery,[0,y,q-.01],[width*.727,.128,.383],.048)
  a.box('textile',upholstery,[0,y+.192,q+.119],[width*.727,.306,.153],.049,.18)
 }
 if(!openCabin(style)){
  const roofWidth=width*(tall?.83:style==='prototype'?.56:.69),roofY=height-.088,capBack=Math.max(q,p+.25)
  const liner=player?0x535768:0x4b4a52
  if(!player)a.box('textile',liner,[0,roofY-.012,(p+capBack)*.5],[roofWidth,.029,capBack-p+.043],.018)
  if(player){
   a.box('rubber',dark,[0,roofY+.012,p+.155],[.135,.034,.119],.022)
   a.box('trim',0xa09990,[0,roofY-.008,p+.154],[.067,.008,.040],.007)
   for(const side of [-1,1]){
    a.box('textile',liner,[side*roofWidth*.296,roofY+.017,p+.119],[roofWidth*.267,.021,.131],.012,.05)
    for(const end of [-1,1]){
     const x=side*roofWidth*.296+end*roofWidth*.105
     a.rod('rubber',dark,[x,roofY+.017,p+.097],[x,roofY+.052,p+.104],.009,7)
    }
   }
  }
 }
 const steeringZ=Math.min(eyeZ-.32,Math.max(dashZ+.313,eyeZ-(cabOver?.58:tall?.73:.69)))
 const steeringY=player?eyeY-(eyeZ-steeringZ)*.60:belt-.059
 // Outside the cockpit the driver is one cached mesh. Fit its hands to
 // the rim at nine and three, in the seated model's own coordinates.
 const driverY=Math.max(.018,eyeY-1.01),driverZ=eyeZ+.035,scaleY=Math.min(1,(eyeY-.018)/.988)
 const grip:Vec|undefined=player?[wheelRadius(s),(steeringY-driverY)/scaleY,steeringZ-driverZ]:undefined
 const driver=person(true,variant%12,false,!player,false,grip)
 driver.position.set(x,driverY,driverZ)
 driver.scale.y=scaleY
 if(player){
  a.rod('rubber',dark,[x,steeringY-.028,dashZ+.124],[x,steeringY,steeringZ+.002],.059,12,.046)
  for(const side of [-1,1]){
   a.rod('rubber',0x434755,[x+side*.031,steeringY-.015,steeringZ-.135],
    [x+side*.159,steeringY+.036,steeringZ-.105],.011,8)
  }
 }
 return {driver,eye:[x,eyeY,eyeZ] as Vec,steering:[x,steeringY,steeringZ] as Vec,
  floor:floor+.071,dashZ,gauge,bonnet:[0,belt+.19,f-.36] as Vec}
}

function steering(where:T.Group,p:Vec){
 const a=new Assembly(),wheel=new T.Group()
 a.add('rubber',0x252532,new T.TorusGeometry(.144,.021,7,22).rotateX(Math.PI/2))
 for(const t of [Math.PI*.12,Math.PI*.88,Math.PI*1.5]){
  a.rod('trim',metal,[0,0,0],[.131*Math.cos(t),0,.131*Math.sin(t)],.012,6)
 }
 a.rod('rubber',dark,[0,-.016,0],[0,.026,0],.047,12)
 a.mount(wheel,false)
 wheel.rotation.x=1.13;wheel.position.set(...p);wheel.name='steering_wheel'
 where.add(wheel)
}

function passengerCar(s:Shape,variant:number,far:boolean,player=false,id?:PlayerCarId){
 const root=new T.Group(),body=new T.Group(),a=new Assembly()
 const {style,width,length,belt,wheel}=s,W=width/2,L=length/2
 const frontAxle=style==='expedition'?-.58:style==='bubble'?-.682:vanlike(style)?-.73:isSport(style)?-.638:-.621
 const axles=[L*frontAxle,L*(isSport(style)?.646:.617)]
 const spec=player&&id?selectedCar(id):undefined
 if(spec&&'base' in spec){
  axles[0]=-spec.base*.49;axles[1]=spec.base*.51
 }
 const sculpt=coachwork(s,axles)
 paintBody(a,s,sculpt,axles,far)
 glasshouse(a,s,sculpt,far,body,player)
 vehicleFascias(a,s,sculpt,far,player)
 cargo(a,s,sculpt,far)
 specialCoachwork(a,s,sculpt,far)
 if(!far)doorSeams(a,s,sculpt,axles)
 if(player)decor(a,s,sculpt)
 const cabinRig=far?undefined:interior(a,body,s,variant,player)
 a.mount(body,!far)
 const wheels=[['fl',-1,axles[0]],['fr',1,axles[0]],['rl',-1,axles[1]],['rr',1,axles[1]]] as const
 const wheelY=wheel+.003,track=W-(highClearance(style)?.089:isSport(style)?.081:.116)
 const wheelWidth=highClearance(style)?.251:isSport(style)?width*.135:width*.108
 for(const [name,side,z] of wheels){
  if(player||!far){
   rollingTyre(body,name,[side*track,wheelY,z],wheel,wheelWidth,side,style,player&&!far)
  }else{
   tyre(a,wheel,wheelWidth,side,false,style,[side*track,wheelY,z])
  }
 }
 if(!player)a.mount(body,!far)
 root.add(body)
 const head=vanlike(style)?.75:.70
 root.userData={
  nose:L,length,width,height:s.height,
  headlights:[W*head,vehicleFace(s,sculpt,-1).lampY,-L-.046],
  wheelbase:axles[1]-axles[0],frontAxle:-axles[0],tyreRadius:wheel,track,style,variant
 }
 if(cabinRig){
  root.add(cabinRig.driver)
  root.userData.eye=cabinRig.eye;root.userData.bonnet=cabinRig.bonnet
  root.userData.gauge=cabinRig.gauge
  if(player){
   cockpitWheel(body,cabinRig.steering,s)
   if(id)cockpitHands(root,cabinRig.steering,cabinRig.eye,s,variant,cabinRig.floor,cabinRig.dashZ)
  }
 }
 if(!far)root.add(contactShade(width*1.40,length*1.29))
 if(id&&!far)exteriorLabels(root,selectedCar(id)!,s,sculpt)
 return root
}

// Fixed seed keeps roofline, accents and tyres identical on all clients
// and across LOD switches. Axles are fixed to the catalogued wheelbase.
export function regionalBody(car:Regional):CarKey{
 const {body,width,length,height,base}=car,seed=vehicleSeed(car.id)
 const cab=body==='taxi',long=body==='estate',tall=body==='trail'
 const wheel=Math.min((length-base)*.31,tall?.369:height*.193)
 const belt=height*(tall?.602:.592)
 const rake=(seed%7)*.006
 const rear=cab?.41:long?.71:tall?.75:.56+rake
 return [body,width,length,height,belt,wheel,
  [tall?-.54:-.59,tall?-.4:-.29+rake,rear,cab?.67:long?.91:rear+.21],
  [0xf6d497,0xe4ecf5,0x364855,0x222d41][(seed>>>6)%4]]
}
export function createPlayerVehicle(id:string,far=false){
 const car=selectedCar(id)
 if(!car)return
 const s=shape('base' in car?regionalBody(car):playerShapes[car.id],car.color)
 const model=passengerCar(s,vehicleSeed(car.id)%12,far,true,car.id)
 model.userData.model=car.id;model.userData.topSpeed=car.topSpeed
 return scaleVehicle(model)
}

function autoRickshaw(variant:number,far:boolean){
 const root=new T.Group(),a=new Assembly()
 const modern=variant>=2,w=modern?1.45:1.36,W=w/2,L=modern?1.37:1.32
 const yellow=variant%2?0xffbd21:0xf4a320
 const canopy=modern?0x344451:0x242733
 a.box('rubber',black,[0,.39,.13],[w,.226,2.13],.044)
 const span=[-1,-.84,-.56,0,.56,.84,1],roofZ=[-1.09,-.921,-.58,0,.59,.99,1.168]
 a.loft('paint',yellow,[
  [.4,.61,-1.112],[.79,.63,-.998],[.94,.76,-1.056],[1,.965,-1.12],[.96,1.092,-.99]
 ].map(([t,y,z])=>span.map(x=>[W*t*x,y-.052*x*x,z+.16*Math.abs(x)**2.48])),[0,0,-1])
 a.loft('paint',black,[
  [.954,.381,1.106],[.969,.484,1.21],[.998,.744,1.268],[.984,.966,1.207],[.963,1.104,1.185]
 ].map(([t,y,z])=>span.map(x=>[W*t*x,y+.022*(1-x*x),z-.136*Math.abs(x)**2.5])),[0,0,1])
 a.loft('textile',canopy,roofZ.map(z=>span.map(x=>[
  W*(.92-.047*Math.abs(z))*x,1.821-.095*x*x-.039*Math.abs(z)**2,z
 ])),[0,1,0])
 a.loft('textile',canopy,roofZ.map(z=>span.map(x=>[
  W*(.91-.048*Math.abs(z))*x,1.755-.068*x*x-.039*Math.abs(z)**2,z
 ])),[0,-1,0])
 a.loft('paint',yellow,[-1.107,-1.013,-.936].map((z,i)=>span.map(x=>[
  W*.84*x,1.772+.024*i-.074*x*x,z+.07*x*x
 ])),[0,1,0])
 a.loft('textile',canopy,[1.058,1.117,1.172].map((z,i)=>span.map(x=>[
  W*(.955-.022*i)*x,1.046+i*.333-.039*x*x,z-.1*x*x
 ])),[0,0,1])
 a.loft(far?'farGlass':'glass',far?rearGlass:openGlass,[1.306,1.564].map((y,i)=>span.map(x=>[
  W*.73*x,y,1.156+i*.022-.060*x*x
 ])),[0,0,1])
 a.box('paint',yellow,[0,.525,-1.112],[.346,.288,.466],.117)
 a.box('textile',0x594052,[0,.665,.727],[w*.84,.16,.46],.03)
 a.box('textile',0x735978,[0,.887,.924],[w*.84,.359,.135],.041)
 a.loft(far?'farGlass':'glass',far?rearGlass:openGlass,[1.078,1.41,1.707].map((y,i)=>span.map(x=>[
  W*(.899-.046*i)*x,y-.037*x*x,-1.066+i*.024+.090*x*x
 ])),[0,0,-1])
 for(const side of [-1,1]){
  a.loft('textile',canopy,roofZ.map(z=>[
   [side*W*(.92-.047*Math.abs(z)),1.726-.039*Math.abs(z)**2,z],
   [side*W*(.95-.047*Math.abs(z)),1.698-.038*Math.abs(z)**2,z],
   [side*W*(.923-.047*Math.abs(z)),1.665-.039*Math.abs(z)**2,z]
  ]),[side,0,0])
  for(const z of [-.921,.15,1.086])a.rod('paint',canopy,[side*(W-.037),.598,z],[side*(W-.112),1.774,z-.027],.029,8)
  a.loft('paint',yellow,[-.505,-.32,.09,.438,.646].map(z=>[[side*(W-.009),.55,z],[side*(W-.027),.643,z],
   [side*(W-.059),.752+z*.035,z]]),[side,0,0])
  a.box('trim',metal,[side*(W-.023),.402,.122],[.041,.052,2.11],.020)
  lamp(a,true,side*.38,.842,-.998,modern?.229:.173,.109,!modern)
  lamp(a,false,side*.49,.754,1.217,.113,.129,false)
 }
 for(const [x,z] of [[0,-1.053],[-W+.092,.88],[W-.092,.88]]){
  if(far)tyre(a,.268,.173,x<0?-1:1,false,'pickup',[x,.27,z])
  else rollingTyre(root,x===0?'fl':x<0?'rl':'rr',[x,.27,z],.268,.173,x<0?-1:1,'pickup')
 }
 a.mount(root,!far)
 root.userData={nose:L,width:w,length:L*2,height:1.91,style:modern?'electric auto':'auto',variant,
  wheelbase:1.933,frontAxle:1.053,tyreRadius:.268,track:W-.092}
 if(!far){
  const driver=person(true,variant+2)
  driver.position.set(0,.354,-.19)
  root.add(driver,contactShade(w*1.4,L*2.65))
 }
 return root
}

function bus(publicBus:boolean,variant:number,far:boolean){
 const root=new T.Group(),a=new Assembly()
 const local=variant>=2,W=publicBus?1.24:1.22,L=publicBus?5.91:5.25
 const roof=publicBus?3.22:3.14
 const color=publicBus?0xb73225:local?0x6b4ab6:0x147781
 const stripe=publicBus?0xffdc8d:local?0xffc441:0xd4ebef
 const base=1.23,windows=2.67
 const front=-L,rear=L
 const axles=[front+2.03,rear-2.27]
 const stations=[front,front+.11,front+.35,rear-.35,rear-.11,rear,
  ...axles.flatMap(z=>Array.from({length:15},(_,i)=>z+.586*Math.cos(i*Math.PI/14))),...axles.flatMap(z=>[z-.587,z+.587])].sort((a,b)=>a-b)
 const edge=(z:number)=>W-.102*Math.max(0,(Math.abs(z)-L+.55)/.55)**2
 const overhang=(end:number,x:number,y:number)=>end*(L-.224*(Math.abs(x)/W)**3-.144*Math.max(0,(y-1.37)/2)**1.24)
 const curve=(z:number,x:number,y:number)=>{
  const t=Math.max(0,(Math.abs(z)-L+.49)/.49)**2
  return z+(overhang(Math.sign(z),x,y)-Math.sign(z)*L)*t
 }
 const glass=far?'farGlass':'glass',glaze=far?rearGlass:openGlass
 const widthAt=(z:number,y:number)=>edge(z)*(1-.088*Math.max(0,(y-1.17)/(roof-1.17)))
 const widthStays=Array.from({length:16},(_,i)=>-L+2*L*i/15)
 a.loft('paint',color,widthStays.map(z=>[[-.998,2.733],[-.959,roof-.088],[-.797,roof+.008],[-.433,roof+.053],
  [0,roof+.066],[.433,roof+.053],[.797,roof+.008],[.959,roof-.088],[.998,2.733]].map(([t,y])=>[
   t*widthAt(z,y),y,curve(z,t*widthAt(z,y),y)
  ] as Vec)),[0,1,0])
 for(const k of [-1,1]){
  a.loft('paint',color,stations.map(z=>{
   const y=Math.max(.32,...axles.map(axle=>Math.abs(z-axle)<.586?.505+Math.sqrt(.586**2-(z-axle)**2):.32))
   const point=(x:number,y:number):Vec=>[k*x,y,curve(z,k*x,y)]
   return [point(edge(z)*.951,y),point(edge(z),Math.max(y+.018,.565)),
    point(edge(z)*1.004,.949),point(widthAt(z,1.183),1.183)]
  }),[k,0,0])
  a.loft('paint',stripe,widthStays.map(z=>[[k*widthAt(z,1.05),1.09,curve(z,k*widthAt(z,1.05),1.09)],
   [k*(widthAt(z,1.287)+.013),1.287,curve(z,k*widthAt(z,1.287),1.287)]]),[k,0,0])
  a.loft('paint',color,widthStays.map(z=>[[k*(widthAt(z,2.613)+.007),2.613,curve(z,k*widthAt(z,2.613),2.613)],
   [k*(widthAt(z,2.822)+.009),2.822,curve(z,k*widthAt(z,2.822),2.822)]]),[k,0,0])
 }
 a.box('rubber',black,[0,.385,0],[W*1.76,.179,L*1.82],.021)
 for(const pos of [front,rear]){
  const side=Math.sign(pos)
  const beams=[-1,-.90,-.64,-.32,0,.32,.64,.90,1]
  const face=(y:number,t:number,offset=0):Vec=>{
   const x=t*widthAt(pos,y)
   return [x,y,overhang(side,x,y)+side*offset]
  }
  a.loft('paint',color,[.34,.44,.817,1.22,1.36].map(y=>beams.map(t=>face(y,t))),[0,0,side])
  a.loft('paint',color,[2.625,2.742,roof-.126,roof-.003].map(y=>beams.map(t=>face(y,t))),[0,0,side])
  a.loft(glass,glaze,[1.329,1.61,2.31,windows].map(y=>beams.map(t=>face(y,t))),[0,0,side])
  a.loft('rubber',black,[.418,.485,.561].map(y=>beams.map(t=>face(y,t*.993,.019))),[0,0,side])
  a.loft('rubber',dark,[.707,.787,.902].map(y=>beams.map(t=>face(y,t*.555,.012))),[0,0,side])
  for(const x of [-1,1]){
   const sz=x*W*.715,z=overhang(side,sz,.847)
   lamp(a,side<0,sz,.84,z,.324,.139,publicBus&&local)
   a.rod('paint',color,face(1.322,x*.98,.008),face(windows,x*.98,.008),.049,7)
   if(!far)a.box('paint',0xff9d29,[sz,.619,z+side*.017],[.164,.045,.078],.013)
  }
 }
 const n=publicBus?8:7,dz=L*2/n
 for(const side of [-1,1]){
  const x=side*W
  for(let i=0;i<n;i++){
   const z=front+i*dz,start=z+.038,end=z+dz-.057
   const point=(z:number,y:number):Vec=>[side*widthAt(z,y),y,curve(z,side*widthAt(z,y),y)]
   a.loft(glass,glaze,[start,(start+end)*.5,end].map(z=>[point(z,base+.031),point(z,1.86),point(z,windows)]),[side,0,0])
   const entry=point(z+.013,base+.012),header=point(z+.013,windows+.04)
   a.rod('paint',stripe,entry,header,.024,6)
   if(!far){
    a.rod('trim',metal,point(start,2.359),point(end,2.359),.014,6)
    const door=side===-1&&(i===0||i===n-2)
    if(door)for(const k of [-1,1])a.box('rubber',black,[x,1.38,z+dz*.5+k*.191],[.044,2.037,.039])
    if(i!==0&&!door){
     a.box('textile',publicBus?0x5e5248:0x3d486f,[side*.83,1.505,z+dz*.52],[.61,.56,.153],.047)
     a.box('textile',publicBus?0x7c6d52:0x594f79,[side*.83,1.263,z+dz*.37],[.61,.131,.44],.042)
    }
   }
  }
  if(publicBus)for(const [f,r] of [[front+.27,axles[0]-.64],[axles[0]+.64,axles[1]-.64],[axles[1]+.64,rear-.27]]){
   a.box('paint',stripe,[x,.552,(f+r)*.5],[.02,.057,r-f],.005)
  }
  if(!publicBus){
   a.loft('paint',stripe,[-L*.69,-L*.31,L*.16,L*.62,L*.82].map((z,i)=>[
    [side*(edge(z)+.012),.813-i*.061,z],[side*(edge(z)+.015),.865+i*.024,z]
   ]),[side,0,0])
  }
  if(!far){
   const stem:Vec=[side*(widthAt(front+.411,2.079)-.028),2.079,front+.411]
   a.rod('trim',metal,stem,[x+side*.288,2.158,front+.123],.029,8)
   a.box('rubber',black,[x+side*.298,2.147,front+.099],[.134,.279,.141],.031)
   a.box('trim',0x94a0b0,[x+side*.304,2.151,front+.168],[.106,.233,.019],.015)
   a.rod('paint',stripe,[side*widthAt(front+.07,2.539),2.539,front+.147],
    [side*widthAt(rear-.075,2.539),2.539,rear-.162],.013,6)
   for(const z of [front+.95,rear-.83]){
    a.box('paint',0xef9324,[side*(edge(z)+.007),.531,z],[.023,.068,.137],.011)
   }
  }
  for(const z of axles){
   if(far)tyre(a,.51,.316,side,false,'cargo',[side*(W-.13),.512,z])
   else rollingTyre(root,(z<0?'f':'r')+(side<0?'l':'r'),[side*(W-.13),.512,z],.51,.316,side,'cargo')
   if(!far){
    const arch=Array.from({length:15},(_,i)=>z+.585*Math.cos(i*Math.PI/14)).reverse()
    a.loft('rubber',black,arch.map(k=>{
     const y=.505+Math.sqrt(.586**2-(z-k)**2)
     return [[x,y-.014,k],[x+side*.018,y+.011,k],[x,y+.031,k]]
    }),[side,0,0])
   }
  }
 }
 if(!far){
  a.box('textile',0x4f4951,[0,1.025,0],[W*1.89,.126,2*L-.29],.035)
  a.box('textile',dark,[.68,1.225,front+.657],[.69,.155,.61],.044)
  a.box('textile',0x2e3441,[.68,1.478,front+.90],[.66,.44,.127],.038)
  a.box('rubber',black,[0,1.44,front+.275],[W*1.89,.25,.455],.039)
  a.box('textile',0x494153,[0,1.25,front+.325],[W*1.89,.39,.341],.026)
  a.box('trim',stripe,[0,1.43,front+.507],[W*1.76,.027,.022],.008)
  a.box('rubber',dark,[.69,1.566,front+.321],[.373,.233,.261],.036)
  a.rod('trim',metal,[.69,1.381,front+.37],[.69,1.624,front+.564],.056,9)
  a.box('trim',0x687689,[0,2.679,front+.201],[.437,.107,.051],.017,-.11)
  for(const side of [-1,1]){
   a.box('textile',dark,[side*(W-.08),1.289,0],[.103,.411,2*L-.33],.027)
   a.rod('trim',stripe,[side*(W-.055),2.504,front+.841],[side*(W-.055),2.504,rear-.3],.031,7)
   a.rod('rubber',dark,[side*.21,1.392,front-.019],[side*.889,1.535,front-.022],.012,6)
  }
 }
 a.mount(root,!far)
 root.userData={
  nose:L,width:W*2,length:L*2,height:roof,style:publicBus?'ksrtc':'private bus',variant,
  wheelbase:axles[1]-axles[0],frontAxle:-axles[0],tyreRadius:.51,track:W-.13,
  eye:[.69,2.04,front+.91],bonnet:[0,1.87,front-.16],headlights:[W*.76,.84,front-.032],
  gauge:[.69,1.719,front+.462],topSpeed:110
 }
 if(!far){
  const driver=person(true,publicBus?2:variant+4)
  driver.position.set(.69,1.02,front+.69)
  root.add(driver,contactShade(W*2.85,L*2.65))
  steering(root,[.69,1.56,front+.62])
 }
 return root
}

export function isTrafficKind(value:string):value is TrafficKind{
 return value==='auto'||value==='bus'||Object.hasOwn(roadShapes,value)
}
export function createTrafficVehicle(id:TrafficKind,variant:number,far:boolean,publicBus=false){
 if(id==='bus')return scaleVehicle(bus(publicBus,variant,far))
 if(id==='auto')return scaleVehicle(autoRickshaw(variant,far))
 const [entry,paint0,paint1]=roadShapes[id][variant>=2?1:0]
 return scaleVehicle(passengerCar(shape(entry,variant%2===0?paint0:paint1),variant+(id.length%4)*3,far))
}

export function createPoliceVehicle(far:boolean,variant:number){
 const shapeData=shape(['trail',1.84,4.24,1.9,1.05,.366,[-.57,-.36,.73,.92],0x17336d],0xe9ecf3)
 const model=passengerCar(shapeData,4+variant,far,true),a=new Assembly()
 const L=shapeData.length*.5,W=shapeData.width*.5,H=shapeData.height
 a.box('rubber',dark,[0,H+.028,-.24],[.896,.058,.217],.025)
 a.box('sirenRed',0xffffff,[-.239,H+.081,-.24],[.392,.082,.173],.025)
 a.box('sirenBlue',0xffffff,[.239,H+.081,-.24],[.392,.082,.173],.025)
 a.box('paint',0xe8ebef,[0,H+.081,-.24],[.092,.077,.171],.016)
 a.box('paint',0x123268,[0,.867,L+.099],[1.498,.142,.073],.015)
 for(const side of [-1,1]){
  a.box('paint',0xbd2941,[side*(W+.002),.781,.071],[.032,.043,2.49],.008)
  a.box('paint',0x17376e,[side*(W+.004),.727,.071],[.033,.051,2.49],.008)
  a.box(side===-1?'sirenRed':'sirenBlue',0xffffff,[side*.213,.769,-L-.076],[.083,.052,.028],.015)
  if(!far){
   const decal=vehicleLabel('പോലീസ് • POLICE','#e9ecf3','#203e72',.647,.133)
   decal.position.set(side*(W+.024),.889,.168);decal.rotation.y=side*Math.PI/2;model.add(decal)
  }
 }
 if(!far){
  const rear=vehicleLabel('KERALA POLICE','#17376e','#f2f1dd',.704,.113)
  rear.position.set(0,.864,L+.14);model.add(rear)
  const plate=vehicleLabel('KL 01 PS 1204','#f3e8d4','#243047',.37,.088)
  plate.position.set(0,.712,L+.08);model.add(plate)
 }
 a.mount(model,!far)
 model.userData.height=H+.127
 return scaleVehicle(model)
}

export function livery(vehicle:T.Group,publicBus:boolean,destination:string,variant:number){
 const L=vehicle.userData.nose/vehicleScale,W=vehicle.userData.width/(2*vehicleScale)
 destination=vehicle.userData.destination=Array.from(destination).slice(0,30).join('')
 const name=publicBus?'KSRTC • FAST PASSENGER':variant>=2?'BLUE HILL • LTD STOP':'MALABAR LINE • PRIVATE'
 const board=vehicleLabel(destination||name,'#1c2330','#ffdf9e',2.19,.215,true)
 board.rotation.y=Math.PI;board.position.set(0,2.791,-L-.075)
 const plate=vehicleLabel(publicBus?'KSRTC':'LIMITED STOP','#ffda82','#3e2923',.88,.136)
 plate.rotation.y=Math.PI;plate.position.set(0,.76,-L-.111)
 vehicle.add(board,plate)
 for(const side of [-1,1]){
  const bg=publicBus?'#ad2925':variant>=2?'#603d9d':'#186770'
  const sign=vehicleLabel(name,bg,'#fff2d2',3.57,.221)
  sign.rotation.y=side*Math.PI/2;sign.position.set(side*(W+.015),.907,.41)
  vehicle.add(sign)
 }
 const occupants=new Map<T.BufferGeometry,T.InstancedMesh>()
 const rows=publicBus?8:7,spacing=2*L/rows
 for(let i=0;i<8;i++){
  const seed=variant+i*11+destination.length
  if(seed%6===0)continue
  const rider=person(true,seed%3,true)
  let batch=occupants.get(rider.geometry)
  if(!batch){
   batch=new T.InstancedMesh(rider.geometry,rider.material,8)
   batch.count=0;batch.name='passengers';batch.receiveShadow=true
   occupants.set(rider.geometry,batch);vehicle.add(batch)
  }
  const side=i%2===0?-1:1
  const row=[1,2,4,6][Math.floor(i/2)]
  if(side===-1&&row===rows-2)continue
  rider.position.set(side*.83,.991,-L+spacing*(row+.41))
  rider.rotation.y=.32*Math.sin(seed)
  rider.updateMatrix()
  batch.setMatrixAt(batch.count++,rider.matrix)
 }
}
