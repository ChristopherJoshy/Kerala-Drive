import * as T from 'three/webgpu'
import {Assembly,type Vec} from './vehicleSurfaces.ts'
import {electricBody,highClearance,isSport,type Shape} from './vehicleCoachwork.ts'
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
 a.box('trim',color,[0,.049,.009],[.043,.008,.028],.009)
 a.box('trim',0xc3b9a6,[0,.019,-radius+.002],[.015,.010,.018],.004)
 a.mount(wheel,false)
 wheel.rotation.x=tilt;wheel.position.set(...p);wheel.name='steering_wheel'
 where.add(wheel)
 return wheel
}

const skinTones=[0xa96847,0x9e603e,0xc7905f,0xb47654,0x85503d,0xbe825e,0xc08e66,0x915c49,0xa4674e,0xb57a53,0x97583e,0xc48e68]

function appendHand(to:T.Group,side:number,skin:T.ColorRepresentation){
 const a=new Assembly(),hand=new T.Group()
 a.add('skin',skin,new T.SphereGeometry(1,12,8).scale(.035,.048,.023).rotateZ(side*.23))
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
 a.rod('skin',skin,[0,0,0],[0,.82,0],.040,10,.028)
 a.rod('skin',skin,[0,.80,0],[0,1,0],.029,10,.029)
 a.rod('textile',color,[0,0,0],[0,.395,0],.049,11,.044)
 a.rod('textile',0x272936,[0,.369,0],[0,.413,0],.044,11)
 if(side<0){
  a.rod('rubber',0x283342,[0,.835,0],[0,.899,0],.030,11)
  a.box('trim',0x5d6e88,[.013,.863,.027],[.034,.071,.012],.006)
 }
 a.mount(group,false);group.name=side<0?'forearm_left':'forearm_right'
 to.add(group)
 return group
}

export function cockpitHands(where:T.Group,p:Vec,eye:Vec,s:Shape,variant:number,radio:T.Vector3){
 const group=new T.Group()
 group.name='cockpit_hands';group.visible=false
 group.userData={pivot:p,eye,radius:wheelRadius(s),radio:radio.toArray(),tuning:0}
 const skin=skinTones[variant%skinTones.length]
 const color=s.style==='rally'?0x653f47:s.style==='prototype'?0x474763:electricBody(s.style)?0x355e68:0x566680
 for(const side of [-1,1]){appendHand(group,side,skin);sleeve(group,side,skin,color)}
 where.add(group)
 poseHands(group,0)
}

export function poseHands(group:T.Object3D,steer:number,shift?:ShiftGrip){
 const {pivot,eye,radius}=group.userData
 const turn=steer*5.3
 for(const side of [-1,1]){
  const hand=group.children[side<0?0:2],arm=group.children[side<0?1:3]
  const grip=side<0?Math.PI+.39:-.39
  // Once the driver goes beyond a quarter turn, the leading hand releases
  // and regrips higher on the rim. Stagger the trailing hand's release.
  const first=side===-Math.sign(turn)
  const progress=Math.max(0,Math.abs(turn)-(first?1.61:2.40))
  const cycles=Math.floor(progress/1.56)
  const reset=T.MathUtils.clamp((progress-cycles*1.56)/.83,0,1)
   *(side===1&&shift?1-shift.blend:1)
  const signed=turn-Math.sign(turn)*(cycles+reset*reset*(3-2*reset))*1.56
  const clear=Math.sin(reset*Math.PI)*.048
  mark.set(...rimPoint(radius,grip-signed))
  goal.set(mark.x,.026+clear,mark.z).applyAxisAngle(xAxis,tilt)
  goal.x+=pivot[0];goal.y+=pivot[1];goal.z+=pivot[2]
  hand.quaternion.setFromAxisAngle(axle,signed)
  if(side<0&&group.userData.tuning>0&&!shift?.blend){
   const weight=group.userData.tuning
   other.fromArray(group.userData.radio);other.z+=.065
   goal.lerp(other,weight);goal.y+=Math.sin(weight*Math.PI)*.083
   hand.quaternion.slerp(driveGrip,weight)
  }else if(side<0&&shift){
   goal.lerp(shift.point,shift.blend)
   goal.y+=Math.sin(shift.blend*Math.PI)*.062
   hand.quaternion.slerp(shift.electric?driveGrip:gearGrip,shift.blend)
  }
  hand.position.copy(goal)
  other.set(eye[0]+side*.195,Math.min(eye[1]-.458,pivot[1]-.274)+Math.cos(grip-signed)*.019,eye[2]+.073)
  temp.set(side*-.025,-.04,.027).applyQuaternion(hand.quaternion).add(goal)
  temp2.copy(temp).sub(other)
  arm.position.copy(other)
  arm.scale.y=temp2.length()
  quarter.setFromUnitVectors(up,temp2.normalize())
  arm.quaternion.copy(quarter)
 }
}
