import * as T from 'three/webgpu'
import {Assembly,type Vec} from './vehicleSurfaces.ts'
import {driverOutfit} from './people.ts'
import {electricBody,highClearance,type Shape} from './vehicleCoachwork.ts'
import type {ShiftGrip} from './vehicleGearshift.ts'

const dark=0x212330,chrome=0x8d99ad
const tilt=1.095
const up=new T.Vector3(0,1,0)
const axle=new T.Vector3(0,0,1)
const xAxis=new T.Vector3(1,0,0)
const mark=new T.Vector3(),goal=new T.Vector3(),other=new T.Vector3()
const temp=new T.Vector3(),temp2=new T.Vector3(),quarter=new T.Quaternion()
const gearGrip=new T.Quaternion().setFromEuler(new T.Euler(-1.05,-.22,-.64,'YXZ'))
const driveGrip=new T.Quaternion().setFromEuler(new T.Euler(-.82,-.14,-.42,'YXZ'))

export function wheelRadius(s:Shape){
 return highClearance(s.style)||s.style==='camper'?.200:s.style==='bubble'?.166:s.style==='prototype'?.181:.188
}

function rimPoint(r:number,t:number):Vec{
 const x=Math.cos(t)*r,z=Math.sin(t)*r
 return [x,0,Math.min(r*.85,z*.984)]
}

export function cockpitWheel(where:T.Group,p:Vec,s:Shape){
 const a=new Assembly(),wheel=new T.Group(),radius=wheelRadius(s)
 const color=electricBody(s.style)?0x7897a6:s.style==='rally'?0xb7463f:s.style==='classic'?0xb68565:0x53647c
 const center=new T.CurvePath<T.Vector3>()
 const pts=Array.from({length:49},(_,i)=>new T.Vector3(...rimPoint(radius,i*Math.PI/24)))
 for(let i=1;i<pts.length;i++)center.add(new T.LineCurve3(pts[i-1],pts[i]))
 a.add('rubber',dark,new T.TubeGeometry(center,48,.020,9,true))
 for(const side of [-1,1]){
  const start=side===1?-.36:Math.PI-.36
  const pads=Array.from({length:11},(_,i)=>new T.Vector3(...rimPoint(radius,start+i*.069)))
  a.add('rubber',0x303340,new T.TubeGeometry(new T.CatmullRomCurve3(pads),10,.024,8))
  const spoke:Vec[]=[
   [side*.038,.018,.014],[side*.163,.008,.063],[side*.176,.001,.029],
   [side*.154,.016,.003],[side*.034,.025,-.032]
  ]
  a.panel('trim',chrome,spoke,[0,1,0])
  a.panel('rubber',0x343947,spoke.map(([x,y,z])=>[x,y-.010,z]),[0,-1,0])
  a.rod('trim',0x575f70,[side*.049,.018,.007],[side*(radius-.014),.008,.021],.023,7,.013)
  a.box('rubber',0x272a38,[side*.084,.029,.012],[.043,.029,.037],.012)
  for(const y of [-1,1])a.box('trim',0x6e798b,[side*.087,.046,.012+y*.010],[.023,.007,.008],.002)
 }
 a.panel('trim',0x717b87,[[-.035,.018,.022],[.035,.018,.022],[.024,.012,radius*.85-.012],
  [-.024,.012,radius*.85-.012]],[0,1,0])
 a.box('rubber',0x30323d,[0,.018,.008],[.133,.056,.108],.028)
 // A recessed horn pad, metal surround and inset mountain badge.
 a.box('rubber',0x20232b,[0,.044,.006],[.103,.017,.076],.008)
 a.rod('trim',chrome,[0,.052,.005],[0,.055,.005],.024,24)
 a.rod('rubber',color,[0,.055,.005],[0,.057,.005],.020,24)
 for(const side of [-1,1]){
  a.rod('trim',0xe4ebee,[side*.014,.058,.012],[0,.058,-.005],.0022,5)
  a.rod('trim',0x929ba4,[side*.038,.026,.044],[side*.014,.019,radius*.85-.018],.004,6)
 }
 for(let i=0;i<48;i++){
  const t=Math.PI*i/24,[x,,z]=rimPoint(radius-.011,t),[u,,v]=rimPoint(radius-.011,t+.064)
  a.rod('textile',color,[x,.017,z],[u,.017,v],.0012,4)
 }
 a.box('trim',0xc3b9a6,[0,.019,-radius+.002],[.015,.010,.018],.004)
 a.mount(wheel,false)
 wheel.rotation.x=tilt;wheel.position.set(...p);wheel.name='steering_wheel'
 where.add(wheel)
 return wheel
}

// Fit the lap and heel pivots to the actual footwell, including short
// cab-over cars. The driving camera is at the eye, so omit the head.
function seatedBody(group:T.Group,eye:Vec,pivot:Vec,floor:number,dashZ:number,shirt:number,pants:number){
 const [x,y,z]=eye
 const a=new Assembly(),hip=y-.615
 const seam=new T.Color(pants).lerp(new T.Color(0xa8bdd3),.24)
 const heelZ=Math.max(dashZ+.31,z-.76)
 const kneeZ=Math.max(heelZ+.055,z-.495)
 const kneeY=Math.min(pivot[1]-.134,Math.max(y-.558,floor+.255))
 const lap=new T.Group()
 lap.name='driver_lap'
 a.box('textile',shirt,[x,hip+.174,z+.025],[.366,.37,.213],.08,.09)
 a.box('textile',pants,[x,hip,z-.011],[.342,.151,.205],.064)
 a.box('textile',0x252b36,[x,hip+.06,z-.103],[.344,.047,.034],.013)
 a.panel('textile',0x232635,[[x+.185,y-.19,z-.066],[x+.146,y-.158,z-.066],[x-.151,hip+.082,z-.119],[x-.112,hip+.044,z-.119]],[0,0,-1])
 for(const side of [-1,1]){
  const kx=x+side*.128,fx=x+side*.095
  const elbow:Vec=[x+side*.203,y-.51,z-.108]
  a.rod('textile',shirt,[x+side*.153,hip+.306,z+.024],elbow,.067,10,.051)
  a.add('textile',shirt,new T.SphereGeometry(.053,10,7).translate(...elbow))
  const knee:Vec=[kx,kneeY,kneeZ]
  const heel=floor+.038
  a.rod('textile',pants,[x+side*.094,hip,z-.015],knee,.094,12,.076)
  a.add('textile',pants,new T.SphereGeometry(1,14,9).scale(.077,.079,.082).translate(...knee))
  a.rod('textile',pants,knee,[fx,heel+.056,heelZ-.017],.073,12,.05)
  a.rod('textile',seam,[x+side*.177,hip+.036,z-.048],[kx+side*.07,kneeY+.032,kneeZ],.003,5)
  a.rod('textile',pants,[fx,heel+.066,heelZ-.017],[fx,heel+.037,heelZ-.014],.055,10)
  // The shoe and rubber pad rotate together about the planted heel.
  const foot=new T.Group(),shoe=new Assembly()
  foot.name=side<0?'brake_foot':'gas_foot'
  foot.position.set(fx,heel,heelZ)
  shoe.box('rubber',0xb6bcc4,[0,-.018,-.082],[.103,.025,.225],.012)
  shoe.add('textile',0x283247,new T.SphereGeometry(1,12,8).scale(.052,.044,.124).translate(0,.016,-.079))
  shoe.box('textile',0x50607b,[0,.046,-.075],[.073,.045,.104],.018)
  for(let i=0;i<4;i++)shoe.rod('textile',0xf2e9d4,[-.034,.069,-.061-i*.014],[.034,.069,-.066-i*.014],.003,5)
  shoe.box('rubber',0x151b23,[0,-.044,-.167],[side<0?.14:.077,.028,.121],.011)
  shoe.mount(foot,false);lap.add(foot)
 }
 a.mount(lap,false)
 group.add(lap)
}

function appendHand(to:T.Group,side:number,skin:T.ColorRepresentation){
 const a=new Assembly(),hand=new T.Group()
 a.add('skin',skin,new T.SphereGeometry(1,12,8).scale(.034,.049,.026).rotateZ(side*.19))
 a.rod('skin',skin,[0,-.014,0],[-side*.016,-.036,.018],.029,10,.027)
 const knuckle=new T.Color(skin).lerp(new T.Color(0xe6a47b),.21)
 for(let i=0;i<4;i++){
  const y=.032-i*.020,z=-.010+i*.0016,x=side*(.018+i*.0015)
  const reach=side*(.015+Math.sin(i/3*Math.PI)*.009)
  a.rod('skin',knuckle,[x,y,z],[x+reach,y,z-.019],.010,7,.0085)
  a.rod('skin',skin,[x+reach,y,z-.018],[x+reach-side*.007,y-.004,z-.033],.0089,7,.007)
 }
 a.rod('skin',skin,[-side*.020,-.023,.008],[-side*.031,.001,.019],.0115,8,.009)
 a.rod('skin',knuckle,[-side*.031,.001,.019],[-side*.023,.018,.023],.009,8,.008)
 a.mount(hand,false);hand.name=side<0?'grip_left':'grip_right'
 to.add(hand)
 return hand
}

function sleeve(to:T.Group,side:number,skin:T.ColorRepresentation,color:T.ColorRepresentation){
 const a=new Assembly(),group=new T.Group()
 a.rod('skin',skin,[0,0,0],[0,.51,0],.047,12,.044)
 a.rod('skin',skin,[0,.51,0],[0,.89,0],.044,12,.029)
 a.rod('skin',skin,[0,.89,0],[0,1,0],.029,12,.031)
 a.rod('textile',color,[0,0,0],[0,.395,0],.055,11,.049)
 a.rod('textile',0x272936,[0,.369,0],[0,.413,0],.049,11)
 if(side<0){
  a.rod('rubber',0x283342,[0,.835,0],[0,.899,0],.030,11)
  a.box('trim',0x5d6e88,[.013,.863,.027],[.034,.071,.012],.006)
 }
 a.mount(group,false);group.name=side<0?'forearm_left':'forearm_right'
 to.add(group)
 return group
}

export function cockpitHands(where:T.Group,p:Vec,eye:Vec,s:Shape,variant:number,floor:number,dashZ:number){
 const group=new T.Group()
 group.name='cockpit_hands';group.visible=false
 group.userData={pivot:p,eye,radius:wheelRadius(s)}
 const {skin,shirt,pants}=driverOutfit(variant)
 for(const side of [-1,1]){appendHand(group,side,skin);sleeve(group,side,skin,shirt)}
 seatedBody(group,eye,p,floor,dashZ,shirt,pants)
 where.add(group)
 poseHands(group,0)
}

export function poseHands(group:T.Object3D,turn:number,shift?:ShiftGrip,gas=0,brake=0){
 const {pivot,eye,radius}=group.userData
 const [left,right]=group.children[4].children
 left.rotation.x=.83-.24*brake
 right.rotation.x=.82-.29*gas
 for(const side of [-1,1]){
  const hand=group.children[side<0?0:2],arm=group.children[side<0?1:3]
  const grip=side<0?Math.PI+.39:-.39
  // Ease into a sliding grip at the wrist limit. Never wrap the arm
  // angle when the wheel continues through another revolution.
  const limit=side===-Math.sign(turn)?.92:1.28
  const extra=Math.max(0,Math.abs(turn)-limit)
  const signed=Math.sign(turn)*(Math.min(Math.abs(turn),limit)+.15*Math.tanh(extra/.15))
  mark.set(...rimPoint(radius,grip-signed))
  goal.set(mark.x,.026,mark.z).applyAxisAngle(xAxis,tilt)
  goal.x+=pivot[0];goal.y+=pivot[1];goal.z+=pivot[2]
  hand.quaternion.setFromAxisAngle(axle,signed*.72)
  if(side<0&&shift){
   goal.lerp(shift.point,shift.blend)
   goal.y+=Math.sin(shift.blend*Math.PI)*.062
   hand.quaternion.slerp(shift.electric?driveGrip:gearGrip,shift.blend)
  }
  hand.position.copy(goal)
  other.set(eye[0]+side*.203,eye[1]-.51,eye[2]-.108)
  temp.set(side*-.016,-.036,.018).applyQuaternion(hand.quaternion).add(goal)
  temp2.copy(temp).sub(other)
  arm.position.copy(other)
  arm.scale.y=temp2.length()
  quarter.setFromUnitVectors(up,temp2.normalize())
  arm.quaternion.copy(quarter)
 }
}
