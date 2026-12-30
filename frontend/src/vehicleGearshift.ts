import * as T from 'three/webgpu'
import {electricBody,type Shape} from './vehicleCoachwork.ts'
import {Assembly,vehicleLabel,type Vec} from './vehicleSurfaces.ts'

const knobHeight=.112,selectorHeight=.052
const fascia=0x596170,dark=0x272936,metal=0xaeb7c0
const reach=.17,engage=.35,release=.43,finish=.66
const ease=(t:number)=>{
 const u=T.MathUtils.clamp(t,0,1)
 return u*u*(3-2*u)
}

export function cockpitShifter(body:T.Group,pivot:Vec,s:Shape){
 const mount=new T.Group(),manual=new T.Group(),electric=new T.Group()
 mount.position.set(...pivot)
 mount.name='cockpit_shifter'
 mount.userData.electric=electricBody(s.style)
 manual.name='manual_shifter';electric.name='electric_shifter'
 for(const unit of [manual,electric]){
  const a=new Assembly(),lever=new T.Group(),hardware=new Assembly()
  const isElectric=unit===electric
  lever.name=isElectric?'drive_selector':'gear_lever'
  a.box('rubber',dark,[0,-.017,0],isElectric?[.145,.046,.114]:[.124,.046,.119],.025)
  a.box('trim',fascia,[0,.006,0],isElectric?[.113,.013,.085]:[.085,.013,.094],.016)
  if(isElectric){
   a.box('rubber',0x181d2a,[0,.014,0],[.027,.010,.063],.010)
   hardware.rod('trim',metal,[0,.006,0],[0,selectorHeight,0],.019,12,.023)
   hardware.box('rubber',0x374455,[0,selectorHeight,0],[.063,.028,.042],.015,-.13)
   hardware.box('trim',0x77a7ba,[0,selectorHeight+.012,-.005],[.038,.006,.010],.003)
   const label=vehicleLabel('R   D','#293041','#d9edf0',.084,.027,true)
   label.position.set(0,.018,-.047);label.rotation.x=-Math.PI/2
   unit.add(label)
  }else{
   a.box('rubber',0x1b1e29,[0,.015,0],[.062,.025,.066],.019)
   const boot=Array.from({length:5},(_,i)=>new T.Vector2(.036-i*.005,.008+i*.008))
   hardware.add('rubber',dark,new T.LatheGeometry(boot,16))
   hardware.rod('trim',metal,[0,.032,0],[0,knobHeight-.012,0],.010,11,.008)
   hardware.add('rubber',0x2c3443,new T.SphereGeometry(1,14,9).scale(.029,.023,.027).translate(0,knobHeight,0))
   hardware.rod('trim',metal,[0,knobHeight+.017,0],[0,knobHeight+.023,0],.017,10)
   hardware.box('paint',s.accent,[0,knobHeight+.024,0],[.025,.004,.008],.003)
  }
  a.mount(unit,false);hardware.mount(lever,false)
  unit.add(lever);mount.add(unit)
 }
 manual.visible=!mount.userData.electric;electric.visible=mount.userData.electric
 body.add(mount)
}

type State={
 mount:T.Object3D,manual:T.Object3D,electric:T.Object3D,lever:T.Object3D,selector:T.Object3D,
 single:boolean,gear:number,direction:number,age:number,blend:number,fromBlend:number,fromX:number,fromZ:number,
 toX:number,toZ:number
}
const shifters=new WeakMap<T.Group,State|null>()
const hover=new T.Vector3()
const gate=(gear:number,single:boolean)=>{
 if(single)return [gear<0?.27:-.25,0]
 if(gear<0)return [.32,-.43]
 return [gear%2===1?-.36:.36,(2-Math.ceil(gear/2))*.37]
}
function locate(car:T.Group,single:boolean|undefined){
 let state=shifters.get(car)
 if(state!==undefined)return state
 const mount=car.getObjectByName('cockpit_shifter')
 if(!mount){shifters.set(car,null);return}
 const [manual,electric]=mount.children
 const lever=manual.getObjectByName('gear_lever')!,selector=electric.getObjectByName('drive_selector')!
 state={mount,manual,electric,lever,selector,single:single??mount.userData.electric,gear:NaN,direction:1,age:finish,
  blend:0,fromBlend:0,fromX:0,fromZ:0,toX:0,toZ:0}
 shifters.set(car,state)
 return state
}

export type ShiftGrip={point:T.Vector3,blend:number,electric:boolean}
const grip:ShiftGrip={point:hover,blend:0,electric:false}

export function animateShifter(car:T.Group,gear:number,dt:number,speedMps:number,electric?:boolean):ShiftGrip|undefined{
 if(!Number.isInteger(gear)||!Number.isFinite(dt))return
 const state=locate(car,electric)
 if(!state)return
 const single=electric??!!state.mount.userData.electric
 const modeChanged=state.single!==single
 state.single=single
 state.electric.visible=single;state.manual.visible=!single
 const node=single?state.selector:state.lever
 if(speedMps<-.35)state.direction=-1
 else if(speedMps>.35)state.direction=1
 const selected=state.direction<0?-1:single?1:T.MathUtils.clamp(gear,1,6)
 const changed=state.gear!==selected
 if(changed||modeChanged){
  const first=!Number.isFinite(state.gear)
  state.gear=selected
  const [x,z]=gate(selected,single)
  state.fromX=node.rotation.x;state.fromZ=node.rotation.z
  state.toX=x;state.toZ=z
  state.fromBlend=state.blend
  state.age=first||modeChanged||dt<=0?finish:0
 }
 // Pausing, recovering or selecting a car starts in the current gate.
 state.age=dt<=0?finish:Math.min(finish,state.age+Math.min(dt,.25))
 if(state.age<reach)state.blend=T.MathUtils.lerp(state.fromBlend,1,ease(state.age/reach))
 else state.blend=1-ease((state.age-release)/(finish-release))
 const travel=T.MathUtils.clamp((state.age-reach)/(engage-reach),0,1)
 const horizontal=ease((travel-.26)/.47)
 const mid=state.fromZ===state.toZ||single
 const x=mid?T.MathUtils.lerp(state.fromX,state.toX,ease(travel)):travel<.5
  ?T.MathUtils.lerp(state.fromX,0,ease(travel*2)):T.MathUtils.lerp(0,state.toX,ease(travel*2-1))
 node.rotation.set(x,0,T.MathUtils.lerp(state.fromZ,state.toZ,horizontal))
 node.userData.gear=selected
 if(state.blend<=0)return
 hover.set(.005,single?selectorHeight+.011:knobHeight+.014,.016).applyQuaternion(node.quaternion)
 hover.add(state.mount.position)
 grip.blend=state.blend;grip.electric=single
 return grip
}
