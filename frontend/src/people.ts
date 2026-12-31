import * as T from 'three/webgpu'
import {sightDistance} from './shotEffects.ts'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {finishes} from './materials.ts'
import {contactShade} from './vehicleSurfaces.ts'
import {Encounters,oneShot,pose,type Gesture} from './gestures.ts'
import {localLife} from './districtLife.ts'
import {project,type Segment,type Site} from './map.ts'
import type {Scenery} from './scenery.ts'
import {attribute,cos,positionLocal,sin,uniform,vec3,time,smoothstep} from 'three/tsl'
import {peopleFinish,peopleUV,type PeopleFinish} from './peopleSurfaces.ts'
import {pedestrianContact} from './pedestrianContact.ts'
import {sidewalk,walkableRoad,walkRoute,type WalkRoute} from './pedestrianRoutes.ts'

export const walkerScale=1.18
const fabric=new T.MeshStandardMaterial(peopleFinish)
const bodies=new Map<string,T.BufferGeometry>()
const axis=new T.Vector3(0,1,0)
type P=[number,number,number]
type Hair='bob'|'curl'|'crop'|'bun'|'side'|'braid'
type Outfit='sari'|'kurta'|'mundu'|'shirt'|'salwar'|'work'
type Design=[Outfit,Hair,number,number,number,number,number,number]
const designs:Design[]=[
 ['shirt','side',0xa96847,0x262139,0x3c788a,0x2b3d61,0xe9bc5c,0],
 ['sari','bun',0x9e603e,0x292237,0xa44668,0x326783,0xf3c75f,1],
 ['mundu','crop',0xc7905f,0x2b2630,0x6a8460,0xf4e3bc,0xba7247,2],
 ['salwar','braid',0xb47654,0x312641,0x4c6a9d,0xe6c69b,0xc97552,0],
 ['work','curl',0x85503d,0x262338,0xa25d4a,0x4d6276,0xead497,1],
 ['kurta','bob',0xbe825e,0x332532,0x5c597b,0x755546,0xc999cf,1],
 ['sari','braid',0xc08e66,0x292432,0x406b56,0xa56b3e,0xf0ca6a,0],
 ['shirt','curl',0x915c49,0x3e2a38,0xb99b74,0x402d40,0x5c9e98,2],
 ['salwar','bob',0xa4674e,0x272138,0xb96665,0x798eab,0xf3ddad,1],
 ['mundu','side',0xb57a53,0x24212e,0x4e729b,0xede2c7,0x82664b,0],
 ['work','crop',0x97583e,0x35262e,0x85575f,0x384358,0xeab55e,2],
 ['kurta','bun',0xc48e68,0x3b2a42,0x608c8f,0x476071,0xe9b18e,0]
]
export function driverOutfit(variant:number){
 const [,,skin,,shirt,pants]=designs[variant%designs.length]
 return {skin,shirt,pants}
}
export function person(seated:boolean,variant=0,passenger=false,compact=passenger,uniformed=false,grip?:P):T.Mesh{
 variant=((variant%designs.length)+designs.length)%designs.length
 const key=`${seated}:${variant}:${passenger}:${compact}:${uniformed}:${grip??""}`
 let geometry=bodies.get(key)
 if(!geometry){
  const parts:T.BufferGeometry[]=[]
  const [outfit,cut,skin,hair,top,bottom,accent,expression]=designs[variant]
  const shirt=uniformed?0xbba078:top,pants=uniformed?0x827050:bottom
  const open=outfit==='sari'||outfit==='salwar'
  const skirt=!seated&&outfit==='sari'
  const mundu=!seated&&outfit==='mundu'
  const shade=new T.Color(shirt).multiplyScalar(.72)
  const hairLight=new T.Color(hair).lerp(new T.Color(0x78506f),.23)
  const lips=new T.Color(skin).lerp(new T.Color(0x763a54),.48)
  let limbId=0
  function part(g:T.BufferGeometry,color:T.ColorRepresentation,finish:PeopleFinish){
   const col=new T.Color(color),colors=new Float32Array(g.attributes.position.count*3)
   for(let k=0;k<g.attributes.position.count;k++)col.toArray(colors,k*3)
   g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
   if(!seated)g.setAttribute('limb',new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(limbId),1))
   peopleUV(g,finish)
   parts.push(g)
  }
  function oval(position:P,size:P,color:T.ColorRepresentation,finish:PeopleFinish,n=8,tilt=0){
   const g=new T.SphereGeometry(1,compact?7:n,compact?5:Math.max(5,Math.round(n*.63)))
   part(g.scale(...size).rotateZ(tilt).translate(...position),color,finish)
  }
  function limb(a:P,b:P,r:number,tip:number,color:T.ColorRepresentation,finish:PeopleFinish){
   const start=new T.Vector3(...a),dir=new T.Vector3(...b).sub(start)
   const mid=start.addScaledVector(dir,.5)
   const geometry=new T.CylinderGeometry(tip,r,dir.length()+.018,compact?5:8,1)
   part(geometry.applyQuaternion(new T.Quaternion().setFromUnitVectors(axis,dir.normalize())).translate(mid.x,mid.y,mid.z),color,finish)
  }
  // Horizontal garment sections follow the shoulder, waist and hip.
  // Duplicate cap vertices get the same radius as the adjacent side seam.
  function cloth(rings:P[],color:T.ColorRepresentation,folds=0){
   const g=new T.CylinderGeometry(1,1,1,compact?10:24,rings.length-1)
   const pos=g.attributes.position
   for(let i=0;i<pos.count;i++){
    const [y,w,d]=rings[Math.round((.5-pos.getY(i))*(rings.length-1))]
    const x=pos.getX(i),z=pos.getZ(i)
    const ripple=1+folds*Math.cos(Math.atan2(x,z)*8)
    pos.setXYZ(i,x*w*ripple,y,z*d*ripple)
   }
   g.computeVertexNormals()
   part(g,color,0)
  }
  const hip=seated?.333:.91,h=hip+.650
  const long=outfit==='salwar'||outfit==='kurta'
  cloth([[hip+.465,.072,.073],[hip+.429,open?.173:.198,.091],[hip+.372,open?.175:.2,.111],
   [hip+.283,open?.16:.188,.131],[hip+.154,open?.136:.163,.102],[hip+.036,.169,.12],
   [hip-(long&&!seated?.14:.026),long?.219:.194,.142]],shirt,.017)
  if(uniformed){
   cloth([[hip+.055,.182,.144],[hip+.005,.183,.144]],0x322922)
   for(const k of [-1,1]){
    oval([k*.133,hip+.433,0],[.075,.014,.055],0x4b402a,0)
    oval([k*.088,hip+.29,-.115],[.052,.049,.012],0x92754f,0)
   }
   oval([-.092,hip+.335,-.125],[.021,.026,.008],0xf9c45b,3)
  }
  if(!seated&&!skirt&&!mundu)cloth([[hip+.02,.152,.11],[hip-.023,.173,.116],[hip-.115,.158,.097]],pants)
  if(!compact&&long&&!seated)cloth([[hip-.105,.216,.14],[hip-.129,.222,.146]],accent)
  limb([0,hip+.429,-.008],[0,hip+.574,-.015],.049,.047,skin,1)
  limbId=5
  const jaw=.13+.065*(variant%4),eyeSpacing=.046+.003*(variant%4)
  if(!compact){
   const face=new T.SphereGeometry(1,16,11),positions=face.getAttribute('position')
   for(let i=0;i<positions.count;i++){
    const y=positions.getY(i)
    positions.setX(i,positions.getX(i)*(y<0?1+y*jaw:1))
   }
   face.computeVertexNormals()
   part(face.scale(.117+.003*(variant%3),.143+.002*(variant%4),.119).translate(0,h,-.015),skin,1)
  }else oval([0,h,-.015],[.116,.144,.119],skin,1)
  oval([0,h+.067,.014],[.128,.101,.135],hair,2,13)
  oval([0,h+.007,.071],[.111,.126,.074],hair,2)
  oval([0,h-.006,-.137],[.017,.029,.021],skin,1)
  if(compact)oval([0,h-.057,-.122],[.029,.006,.008],lips,1)
  else{
   const corner=expression===1?.009:expression===2?-.004:.003
   for(const side of [-1,1]){
    limb([0,h-.059,-.129],[.032*side,h-.059+corner,-.121],.005,.003,lips,1)
    if([2,7,9].includes(variant))oval([.018*side,h-.041,-.126],[.025,.009,.009],hair,2,8,-side*.18)
    if(variant===4||variant===8)oval([side*.057,h-.023,-.124],[.024,.007,.004],lips,1)
   }
   if(outfit==='sari')oval([0,h+.053,-.126],[.006,.008,.005],0x9d2540,0)
  }
  if(cut==='bun'){
   oval([.011,h+.103,.117],[.072,.066,.069],hair,2)
   oval([.016,h+.066,.117],[.066,.016,.063],accent,0)
  }
  if(cut==='braid')for(let i=0;i<(compact?3:6);i++){
   oval([.056+i*.006,h-.025-i*.062,.124+i*.012],[.044-i*.003,.057-i*.003,.041-i*.003],i%2?hairLight:hair,2)
  }
  if(cut==='curl')for(let i=0;i<6;i++){
   const t=i*Math.PI/3
   oval([.082*Math.cos(t),h+.133,.025+.072*Math.sin(t)],[.048,.046,.045],i%2?hairLight:hair,2)
  }
  if(cut==='side'||cut==='bob'||cut==='bun'||cut==='braid'){
   oval([-.064,h+.069,-.077],[.061,.025,.044],hair,2,9,.48)
   oval([.056,h+.079,-.086],[.068,.026,.037],hair,2,9,-.35)
   if(!compact)oval([.061,h+.104,-.071],[.058,.014,.017],hairLight,2,8,-.31)
  }
  if(!compact)for(let k=0;k<7;k++){
   const x=(k-3)*.032,parting=cut==='side'?-.042:.01
   const sweep=Math.sign(x-parting),side=Math.abs(x)*8
   const fringe=cut==='crop'?.066:cut==='bob'?.039:.056
   limb([x*.75,h+.117,-.084+side*.016],[x+sweep*.018,h+fringe-.019*side+.006*Math.sin(k*3),-.121+side*.054],
    .027,.004,k===2?hairLight:hair,2)
  }
  if(cut==='bob')for(const side of [-1,1])oval([side*.106,h-.026,.006],[.035,.129,.076],hair,2,10,side*.11)
  limbId=0
  if(outfit==='sari'||outfit==='salwar'){
   // The pleated scarf and sari have a separate edge trim on the front drape.
   for(let i=0;i<7;i++){
    const x=-.152+i*.019
    const colour=i===0||i===6?accent:i===1||i===5?shade:pants
    limb([x,hip+.439,-.076],[x+.141,hip+.26,-.142],.017,.017,colour,0)
    limb([x+.141,hip+.26,-.142],[.147,hip+.055+.013*i,-.078],.017,.014,colour,0)
   }
   oval([-.113,hip+.255,.083],[.056,.195,.039],pants,0,9,-.16)
  }else{
   oval([-.054,hip+.428,-.075],[.052,.034,.043],accent,0,8,.27)
   oval([.054,hip+.428,-.075],[.052,.034,.043],accent,0,8,-.27)
   if(!compact){
    limb([0,hip+.394,-.12],[0,hip+.111,-.124],.008,.008,shade,0)
    for(let i=0;i<3;i++)oval([0,hip+.333-i*.061,-.134],[.012,.01,.005],accent,3)
   }
  }
  if(skirt||mundu){
   limbId=6
   const hem=skirt?.139:.48
   cloth([[hip+.049,.168,.122],[hip-.067,.191,.13],[hip-.26,.167,.132],
    [hem+.03,skirt?.207:.185,.168],[hem,skirt?.207:.185,.168]],pants,.055)
   cloth([[hem+.056,skirt?.211:.189,.174],[hem+.018,skirt?.211:.189,.174]],accent,.055)
   if(!compact)for(const s of [-1,0,1]){
    limb([s*.028,hip-.041,-.132],[s*.052,hem+.025,-.163],.006,.008,s?shade:accent,0)
   }
  }
  for(const side of [-1,1]){
   limbId=5
   oval([side*.111,h-.012,-.01],[.021,.034,.021],skin,1)
   if(open)oval([side*.121,h-.041,-.014],[.009,.019,.009],accent,3)
   const eye=side*eyeSpacing,y=h+.014
   oval([eye,y+.028,-.120],[.038,.008,.008],hair,2,9,side*(expression===2?-.24:.10))
   limbId=8
   if(!compact){
    const size=expression===2?.011:.016
    oval([eye,y,-.123],[.032,size+.003,.012],hair,2,11,side*.092)
    oval([eye,y-.002,-.129],[.028,size,.009],0xffe9da,3,11,side*.092)
    oval([eye-.004,y-.001,-.138],[.015,size*.9,.006],[0x704c53,0x503633,0x895c34,0x644839][variant%4],3,9)
    oval([eye-.004,y-.002,-.143],[.008,size*.65,.003],0x1e1c2a,3)
    oval([eye-.008,y+.004,-.147],[.004,.004,.002],0xfff6e8,3)
   }else oval([eye,y,-.131],[.034,.013,.006],hair,2)
   const hand:P=grip?[grip[0]*side,grip[1],grip[2]]:
    passenger?[.124*side,hip+.055,-.30]:seated?[.142*side,hip+.33,-.41]:[.237*side,hip-.132,-.045]
   const elbow:P=seated?[.231*side,hip+.181,grip?grip[2]*.46:-.19]:[.235*side,hip+.101,.018]
   const sleeve:P=[side*.216,hip+(outfit==='kurta'||outfit==='work'?.132:.26),seated?-.092:0]
   limbId=side
   limb([.171*side,hip+.397,0],sleeve,.068,.053,shirt,0)
   limb(sleeve,elbow,.043,.041,skin,1)
   limbId=side*4
   limb(elbow,hand,.041,.027,skin,1)
   oval(hand,[.032,.047,.031],skin,1)
   if(!compact)oval([hand[0]-side*.02,hand[1]+.012,hand[2]-.023],[.017,.025,.016],skin,1)
   if(outfit==='work'||open){
    const wrist:P=[hand[0]*.998,(hand[1]*3+elbow[1])*.25,(hand[2]*3+elbow[2])*.25]
    oval(wrist,[.035,.013,.032],accent,3)
   }
   // Cabin floors are opaque. Seated legs would extend through low footwells.
   if(seated)continue
   const knee:P=[.092*side,.49,-.02]
   const ankle:P=[.094*side,.115,0]
   limbId=side*2
   if(!skirt&&!mundu)limb([side*.079,hip,0],knee,.091,.071,pants,0)
   limbId=side*3
   if(!skirt){
    limb(knee,ankle,.070,.043,mundu?skin:pants,mundu?1:0)
   }
   limbId=side*7
   oval([ankle[0],.063,ankle[2]-.029],[.064,.052,.104],mundu?skin:hair,mundu?1:3)
   oval([ankle[0],.034,ankle[2]-.029],[.069,.025,.115],hair,3)
   if(mundu||open)oval([ankle[0],.087,ankle[2]-.058],[.064,.017,.046],accent,0)
  }
  geometry=mergeGeometries(parts)!
  bodies.set(key,geometry)
  for(const part of parts)part.dispose()
 }
 const mesh=new T.Mesh(geometry,fabric)
 mesh.userData.variant=variant
 mesh.name='occupant';mesh.castShadow=true;mesh.receiveShadow=true
 if(!seated)mesh.scale.setScalar(walkerScale)
 return mesh
}

export function walkPace(speed:number){
 const s=Math.abs(speed)
 return Math.min(1,s*.75)+T.MathUtils.clamp((s-1.8)*.19,0,.9)
}

// Reuse the vehicle contact overlay. A tight patch for each sole keeps
// feet readable even under overcast skies or between shadow-map updates.
export function footContact(){
 const feet=new T.Group()
 for(const side of [-1,1]){
  const sole=contactShade(.29,.46)
  sole.position.set(.116*side,0,-.035)
  feet.add(sole)
 }
 const soft=contactShade(1.01,.73)
 soft.material=soft.material.clone()
 soft.material.opacity=.38
 soft.position.y=.002
 feet.add(soft)
 return feet
}
export function groundFeet(feet:T.Group,land:Scenery,x:number,y:number,z:number,a:number,phase:number,pace:number){
 const h=(u:number,v:number)=>land.atlas.surface(u,v,y)
 const slopeX=(h(x+.35,z)-h(x-.35,z))/.7,slopeZ=(h(x,z+.35)-h(x,z-.35))/.7
 feet.position.set(x-land.origin.x,y+.022,z-land.origin.z)
 feet.rotation.set(-Math.atan(slopeZ),-a,Math.atan(slopeX),'ZXY')
 const stride=Math.sin(phase)*.32*Math.min(1,pace)
 feet.children[0].position.z=stride-.035
 feet.children[1].position.z=-stride-.035
}

// Articulate the elbow and knee before turning the shoulder or hip.
// Counter-rotate shoes on the planted stroke. Gait and punch deformations
// stay in one textured draw for both the close and compact meshes.
export function walkingPerson(variant:number,uniformed=false){
 const body=person(false,variant,false,false,uniformed),phase=uniform(0),pace=uniform(0),attack=uniform(0)
 const mat=new T.MeshStandardNodeMaterial(peopleFinish)
 const swim=uniform(0),carry=uniform(0)
 const arms=uniform(new T.Vector4()),posture=uniform(new T.Vector4())
 const part=attribute('limb','float'),side=part.sign(),id=part.abs()
 const right=side.greaterThan(0)
 const arm=id.equal(1).or(id.equal(4)),foot=id.equal(7),shin=id.equal(3).or(foot)
 const head=id.equal(5).or(id.equal(8)),run=pace.sub(1).max(0),moving=pace.min(1)
 const swing=sin(phase).mul(side),lift=cos(phase).mul(side).max(0)
 const hip=swing.mul(.31).add(lift.mul(.19)).mul(pace).add(posture.z.mul(right.select(1,-.12)))
 const knee=lift.mul(lift).mul(pace).mul(-.67)
 const elbow=pace.mul(.24).add(run.mul(.64)).mul(posture.w.oneMinus()).add(attack.mul(right.select(.06,.98))).add(right.select(arms.z,arms.w)).add(carry.mul(.43))
 const shoulder=swing.mul(pace).mul(-.34).mul(posture.w.oneMinus()).add(attack.mul(right.select(1.43,.42))).add(right.select(arms.x,arms.y))
 const leg=id.equal(2).or(shin)
 const stroke=sin(phase).mul(side).mul(.72).add(1.77)
 const turn=arm.select(shoulder.mul(swim.oneMinus()).add(stroke.mul(swim)).add(carry.mul(1.2)),leg.select(hip,0))
 const bend=shin.select(knee,id.equal(4).select(elbow,0))
 const pivot=arm.select(1.307,.91),joint=arm.select(1.011,.49),jointZ=arm.select(.018,-.02)
 const ankle=foot.select(hip.add(knee).mul(lift.oneMinus()).negate(),0)
 const toe=positionLocal.y.sub(.115)
 const y=cos(ankle).mul(toe).sub(sin(ankle).mul(positionLocal.z)).add(.115).sub(joint)
 const z=sin(ankle).mul(toe).add(cos(ankle).mul(positionLocal.z)).sub(jointZ)
 const lower=cos(bend).mul(y).sub(sin(bend).mul(z)).add(joint).sub(pivot)
 const depth=sin(bend).mul(y).add(cos(bend).mul(z)).add(jointZ)
 const step=cos(phase),hipSway=step.mul(moving).mul(.026)
 const idle=time.mul(1.76).add(variant*2.39)
 const look=sin(idle.mul(.59)).mul(.13).mul(moving.oneMinus()).add(sin(phase).mul(.042).mul(moving))
 const blink=smoothstep(.994,1,cos(idle.mul(.87))).mul(id.equal(8).select(.91,0))
 const upper=smoothstep(.88,1.43,positionLocal.y)
 const bob=step.mul(step).mul(.036).sub(.035).mul(pace).add(sin(idle).mul(.006).mul(upper))
 const hem=id.equal(6).select(sin(phase).mul(positionLocal.x).mul(moving).mul(positionLocal.y.oneMinus()).mul(1.93),0)
 const wrists=arm.select(smoothstep(.76,1.30,positionLocal.y).oneMinus().mul(side).mul(posture.y),0)
 const across=positionLocal.x.add(wrists).add(hipSway.mul(smoothstep(.09,.85,positionLocal.y)))
 const vertical=cos(turn).mul(lower).sub(sin(turn).mul(depth)).add(pivot).add(bob)
 const front=sin(turn).mul(lower).add(cos(turn).mul(depth)).sub(hem).sub(upper.mul(run.mul(.124).add(attack.mul(.104)).add(posture.x)))
 const reach=swim.mul(side).mul(arm.select(cos(phase).mul(.18).add(.23),0))
 // Lean the trunk over the water, keeping the face above the surface.
 const lean=swim.mul(-1.04).mul(smoothstep(1.24,1.84,positionLocal.y).oneMinus())
 const h=vertical.sub(1.39)
 mat.positionNode=vec3(across.add(head.select(positionLocal.z.mul(look),0)).add(reach),
  cos(lean).mul(h).sub(sin(lean).mul(front)).add(1.39).sub(positionLocal.y.sub(1.574).mul(blink)).max(.003),
  sin(lean).mul(h).add(cos(lean).mul(front)).sub(head.select(positionLocal.x.mul(look),0)))
 body.material=mat
 return {body,phase,pace,attack,swim,carry,arms,posture,material:mat}
}

// Opposite diagonal leg pairs move together. A single mesh per animal
// shares the same roadside placement and obstruction checks as walkers.
export function streetDog(dark:boolean){
 const fur=dark?0x523a2a:0xb67a42,cream=0xffe2ad,black=0x1d1916
 const parts:T.BufferGeometry[]=[]
 function part(x:number,y:number,z:number,w:number,h:number,l:number,color:number,bone=0,angle=0){
  const g=new T.SphereGeometry(1,9,7).scale(w,h,l).rotateX(angle).translate(x,y,z)
  const n=g.attributes.position.count,c=new T.Color(color),a=new Float32Array(n*3)
  for(let i=0;i<n;i++)c.toArray(a,i*3)
  g.setAttribute('color',new T.BufferAttribute(a,3))
  g.setAttribute('limb',new T.BufferAttribute(new Float32Array(n).fill(bone),1))
  parts.push(g)
 }
 part(0,.45,0,.13,.16,.375,fur)
 part(0,.56,-.31,.107,.18,.112,fur,0,-.55)
 part(0,.68,-.41,.119,.12,.15,fur)
 part(0,.644,-.539,.076,.062,.114,cream)
 part(0,.668,-.632,.05,.036,.035,black)
 for(const side of [-1,1]){
  part(side*.081,.806,-.393,.044,.103,.05,fur,0,.26)
  part(side*.065,.71,-.527,.018,.019,.017,black)
  for(const end of [-1,1]){
   const z=end*.245,bone=side*end
   part(side*.083,.336,z,.055,.156,.071,fur,bone,end*.18)
   part(side*.083,.141,z,.032,.135,.034,cream,bone,-end*.21)
   part(side*.083,.038,z-.029,.047,.036,.065,cream,bone)
  }
 }
 part(0,.555,.394,.034,.188,.036,fur,2,.76)
 part(0,.714,.499,.03,.09,.033,cream,2,-.18)
 const geo=mergeGeometries(parts)!
 for(const g of parts)g.dispose()
 const mat=new T.MeshStandardNodeMaterial({vertexColors:true,roughness:.94,roughnessMap:finishes.fabric.roughnessMap})
 const phase=uniform(0),pace=uniform(1),bone=attribute('limb','float')
 const leg=sin(phase.mul(1.63)).mul(bone).mul(pace).mul(.53)
 const y=positionLocal.y.sub(.44)
 const motion=bone.abs().equal(1).select(vec3(0,y.mul(cos(leg).sub(1)),sin(leg).mul(y)),vec3(0))
 const tail=bone.equal(2).select(sin(phase.mul(2.3)).mul(.078),0)
 mat.positionNode=positionLocal.add(motion).add(vec3(tail,0,0))
 const body=new T.Mesh(geo,mat)
 body.name='street dog';body.castShadow=body.receiveShadow=true
 return {body,phase,pace}
}
type Fall={x:number,z:number,y:number,angle:number,age:number,slideX:number,slideZ:number,side:number,fatal?:boolean}

export class Pedestrians{
 private crowd=Array.from({length:14},(_,i)=>({
  ...(i===1||i===10?streetDog(i===10):walkingPerson(i)),
  seed:0,speed:1.05+(i%5)*.11,variant:i,compact:false,held:false,fall:undefined as Fall|undefined,
  route:undefined as (Omit<WalkRoute,'end'>&{end?:WalkRoute['end']})|undefined,lastSite:undefined as Site|undefined,point:0,along:0,travel:0,pause:0,trip:0,
  health:100,anger:0,punch:0,gesture:'wave' as Gesture,age:2,watch:0,known:false,local:undefined as ReturnType<typeof localLife>,world:{x:0,y:0,z:0}
 }))
 readonly memory=new Encounters()
 private next=0
 private reserved=new Set<number>()
 private deadUntil=new Map<number,number>()
 onHit?:()=>void
 onRoadKill?:(seed:number,x:number,y:number,z:number)=>void
 onBlood?:(point:{x:number,y:number,z:number})=>void
 private district?:ReturnType<typeof localLife>
 get local(){return this.district}
 vendor(seed:number,x:number,y:number,z:number){
  if((this.deadUntil.get(seed)??0)>Date.now())return
  const p=this.crowd[seed%14]
  if(this.reserved.has(seed)||p.held||p.anger>0)return
  if(p.seed===seed&&p.route){
   // Walk back to the counter after cooling down, without teleporting.
   if(!p.route.end&&p.route.points.length===1&&!p.fall&&!p.watch&&Math.hypot(x-p.world.x,z-p.world.z)>.2){
    p.route.points.push({x,z});p.point=p.along=0
   }
   return
  }
  p.known=false;p.age=2;p.watch=0;p.local=localLife(this.land.atlas.district?.(x,z))
  if('arms' in p){p.arms.value.setScalar(0);p.posture.value.setScalar(0)}
  Object.assign(p,{seed,health:100,route:{points:[{x,z}],length:0},point:0,along:0,pause:1,travel:0,trip:0,fall:undefined})
  Object.assign(p.world,{x,y,z})
 }
 sight(origin:T.Vector3,dir:T.Vector3,distance:number){
  let best=distance,hit
  if(dir.x**2+dir.z**2<.0001)return
  for(const p of this.crowd){
   if(!p.route||!p.body.visible||p.fall||p.body.name==='street dog')continue
   const {x,y,z}=p.world
   const len=sightDistance(origin,dir,x,y,z,p.body.scale.y*1.73,.48)
   if(len<best){best=len;hit=p}
  }
  if(hit)return {hit,distance:best}
 }
 tag(origin:T.Vector3,dir:T.Vector3,distance:number,damage=34){
  const target=this.sight(origin,dir,distance)
  if(!target)return
  const {hit,distance:best}=target
  const {x,y,z}=hit.world
  hit.health=Math.max(0,hit.health-damage)
  this.offend(x,z,2.4,y)
  if(!hit.health){
   hit.anger=hit.punch=hit.watch=0
   hit.fall={x,y,z,angle:hit.body.rotation.y,age:0,side:1,slideX:0,slideZ:0,fatal:true}
   this.deadUntil.set(hit.seed,Date.now()+30000)
  }
  return {distance:best,health:hit.health}
 }
 forgive(seed:number,x:number,z:number){
  const p=this.crowd.find(p=>p.route&&p.seed===seed)
  if(!p)return
  p.anger=p.punch=0;p.age=0;p.watch=1.35;p.gesture='wave'
  this.memory.remember(p.seed,x,z,1)
 }
 greet(x:number,y:number,z:number){
  const near=this.nearestPerson(x,y,z)
  if(!near||near.distance>6)return
  const p=this.crowd.find(p=>p.route&&p.seed===near.seed)!
  if(p.anger>0||this.land.blocked((x+p.world.x)/2,(z+p.world.z)/2,.15,y))return
  const m=this.memory.get(p.seed)
  p.gesture=m&&m.attitude<0?'point':p.local?.gesture??'wave'
  p.age=0;p.watch=1.35;p.known=true
  this.memory.remember(p.seed,x,z,Math.min(2,(m?.attitude??0)+1))
  return p.gesture
 }
 offend(x:number,z:number,radius:number,playerY?:number){
  let count=0
  for(const p of this.crowd){
   if(!p.route||p.fall||p.body.name==='street dog'||Math.hypot(p.world.x-x,p.world.z-z)>radius)continue
   const {x:X,z:Z}=p.world
   if(playerY!==undefined&&(Math.abs(p.world.y-playerY)>2||this.land.blocked((X+x)/2,(Z+z)/2,.18,playerY)))continue
   const repeat=(this.memory.get(p.seed)?.attitude??0)<0
   this.memory.remember(p.seed,x,z,-1)
   p.gesture=repeat?'point':'flinch';p.age=0;p.watch=repeat?.34:.65
   p.route.points.splice(0,p.point+1,{x:X,z:Z})
   p.along=p.point=0;p.anger=repeat?15:10;count++
  }
  return count
 }
 private land:Scenery
 constructor(scene:T.Scene,land:Scenery){
  this.land=land
  for(const [i,p] of this.crowd.entries()){
   p.body.scale.multiplyScalar(.92+(i%6)*.028)
   p.body.visible=false
   scene.add(p.body)
  }
 }
 get shaderSamples(){
  // The first two slots represent the two distinct animation shaders.
  return [this.crowd[0].body,this.crowd[1].body]
 }
 reset(){
  this.next=0
  this.reserved.clear()
  this.deadUntil.clear()
  for(const p of this.crowd){p.route=undefined;p.lastSite=undefined;p.fall=undefined;p.body.visible=p.held=false;p.anger=p.punch=0}
 }
 takeNearby(x:number,y:number,z:number){
  const nearest=this.nearestPerson(x,y,z,true)
  if(!nearest||nearest.distance>2.5)return
  return this.reserve(nearest.seed)
 }
 reserve(seed:number){
  this.reserved.add(seed)
  const p=this.crowd.find(p=>p.route&&p.seed===seed)??this.crowd[seed%this.crowd.length]
  const forget=()=>{this.reserved.delete(seed)}
  if(p.held)return {variant:seed%14,restore:forget,dismiss:forget}
  p.seed=seed
  p.held=true;p.body.visible=false;p.route=undefined;p.watch=0;p.age=2
  // The ritual replaces this actor. Do not spawn an angry duplicate
  // inside the parked vehicle while the audience is watching the scene.
  const dismiss=()=>{
   forget()
   if(p.seed!==seed||!p.held)return
   p.held=false;p.fall=undefined;p.anger=0
   this.deadUntil.set(seed,Date.now()+30000)
  }
  return {variant:p.variant,dismiss,restore:(x:number,y:number,z:number,angry=false,drop=0)=>{
   this.reserved.delete(seed)
   if(!p.held||p.seed!==seed)return
   p.held=false
   p.fall=undefined
   p.health=100
   if('arms' in p){p.arms.value.setScalar(0);p.posture.value.setScalar(0)}
   const s=this.land.atlas.road(x,z,y).s
   const wet=this.land.atlas.water(x,z)
   const fatal=!wet&&Number.isFinite(drop)&&drop>5
   const at=s?project(s,x,z).t:0
   const side=s&&(z-s.z)*s.dx-(x-s.x)*s.dz>0?1:-1
   const next=s&&!wet?walkRoute(this.land,{s,at,side},p.seed):undefined
   // Restore the actor regardless of whether a sidewalk route exists.
   // A remote shoulder or field can be far from the closest road.
   const route=next&&Math.hypot(next.points[0].x-x,next.points[0].z-z)<=14?next:{points:[] as {x:number,z:number}[],length:0}
   if(!route.points.length||Math.hypot(route.points[0].x-x,route.points[0].z-z)>.04)route.points.unshift({x,z})
   p.anger=angry&&!wet&&p.body.name!=='street dog'?11:0
   if(fatal&&p.body.name!=='street dog'){
    p.anger=0;p.health=0;p.fall={x,y,z,angle:p.body.rotation.y,age:0,side:1,slideX:0,slideZ:0,fatal:true}
    this.deadUntil.set(seed,Date.now()+30000);this.onBlood?.({x,y,z})
   }
   if(!fatal)p.health=100
   p.punch=0
   if('attack' in p&&p.attack)p.attack.value=0
   p.local=localLife(this.land.atlas.district?.(x,z))
   if(p.anger){this.memory.remember(seed,x,z,-1);p.gesture='flinch';p.age=0;p.watch=.52}
   Object.assign(p.world,{x,y,z})
   p.body.position.set(x-(this.land.origin?.x??0),y,z-(this.land.origin?.z??0))
   p.body.visible=true
   p.punch=0
   Object.assign(p,{route,point:0,along:0,travel:0,pause:0,trip:0})
  }}
 }
 nearestPerson(x:number,y:number,z:number,includeDogs=false){
  let best=24*24,seed:number|undefined
  for(const p of this.crowd){
   if(!p.route||p.fall||!includeDogs&&p.body.name==='street dog')continue
   const q=p.world
   const distance=(q.x-x)**2+(q.y-y)**2+(q.z-z)**2
   if(distance<best){best=distance;seed=p.seed}
  }
  if(seed!==undefined){
   const p=this.crowd.find(p=>p.route&&p.seed===seed)!
   return {distance:Math.sqrt(best),seed,dog:p.body.name==='street dog',local:p.local??this.district,...p.world}
  }
 }
 impact(car:Parameters<typeof pedestrianContact>[0],dt:number){
  if(Math.abs(car.speed)<.9)return 0
  let strongest=0
  for(const p of this.crowd){
   if(!p.route||p.fall||!p.body.visible||p.body.name==='street dog')continue
   const {x,y,z}=p.world
   const hit=pedestrianContact(car,p.world,dt)
   if(!hit)continue
   const canSlide=!(this.land.blocked(x+hit.x*.6,z+hit.z*.6,.22)||this.land.atlas.water(x+hit.x*.6,z+hit.z*.6))
   this.memory.remember(p.seed,car.x,car.z,-1)
   const fatal=hit.speed>=9
   p.gesture=fatal?'death':'fall';p.age=0;p.watch=0;p.punch=0
   p.fall={x,z,y,angle:p.body.rotation.y,age:0,side:hit.side,slideX:canSlide?hit.x:0,slideZ:canSlide?hit.z:0,fatal}
   this.onBlood?.({x,y,z})
   if(fatal){
    p.health=0
    this.deadUntil.set(p.seed,Date.now()+30000)
    this.onRoadKill?.(p.seed,x,y,z)
   }
   strongest=Math.max(strongest,hit.speed)
  }
  return strongest
 }
 update(x:number,z:number,dt:number,playerY?:number){
  const map=this.land.atlas
  this.next-=dt
  for(const [seed,until] of this.deadUntil)if(until<=Date.now())this.deadUntil.delete(seed)
  if(this.next<=0){
   this.next=1.15
   this.district=localLife(map.district?.(x,z))
   const available=new Set<Segment>()
   for(let i=-96;i<=96;i+=32)for(let j=-96;j<=96;j+=32){
    for(const s of map.at(x+i,z+j).roads){
     if(s.length<7||!walkableRoad(s)||project(s,x,z).d>104)continue
     available.add(s)
    }
   }
   let added=0
   for(const p of this.crowd)if(p.route&&!p.fall&&p.body.visible){
    const q=p.world
    if(Math.hypot(q.x-x,q.z-z)>126){
     p.route=undefined;p.body.visible=false
    }
   }
   for(const s of [...available].sort((a,b)=>project(a,x,z).d-project(b,x,z).d||a.road[4]-b.road[4]||a.index-b.index)){
    if(added>=4||this.crowd.every(actor=>actor.route))break
    const seed=(Math.imul(s.road[4],73856093)^Math.imul(Math.round(s.x*10),19349663)^Math.imul(Math.round(s.z*10),83492791))>>>0
    const slot=this.crowd[seed%this.crowd.length]
    if(slot.route||slot.fall||slot.held||this.reserved.has(seed)||(this.deadUntil.get(seed)??0)>Date.now())continue
    const t=T.MathUtils.clamp(project(s,x,z).t+((seed%33)-16),.5,s.length-.5),side=s.road[4]%2?1:-1
    const pos=sidewalk(s,t,side)
    const spawnDistance=Math.hypot(pos.x-x,pos.z-z)
    if(spawnDistance>107||dt>0&&spawnDistance<13)continue
    const urban=map.landuse(pos.x,pos.z)==='u'
    if(!urban&&slot.body.name!=='street dog'&&!(s.road[2]&8)&&s.road[4]%3!==0&&!map.at(pos.x,pos.z).stops.length)continue
    const route=walkRoute(this.land,{s,at:t,side},seed)??walkRoute(this.land,{s,at:t,side:-side},seed+1)
    if(!route)continue
    Object.assign(slot,{route,seed,health:100,anger:0,punch:0,age:2,known:false,watch:0,local:localLife(map.district?.(pos.x,pos.z))??this.district,lastSite:undefined,point:0,along:0,travel:0,pause:0,trip:0})
    if('arms' in slot){slot.arms.value.setScalar(0);slot.posture.value.setScalar(0)}
    added++
   }
  }
  for(const p of this.crowd){
   if(!p.route)continue
   if(p.fall?.fatal){
    const fall=p.fall
    fall.age+=dt
    p.pace.value=0
    if('arms' in p)pose(p,'death',fall.age,1)
    const settle=Math.min(1,fall.age/1.15),ease=settle*settle*(3-2*settle)
    const glide=1-Math.exp(-fall.age*4.8)
    const xx=fall.x+fall.slideX*glide,zz=fall.z+fall.slideZ*glide
    const ground=this.land.atlas.surface(xx,zz,fall.y)-.035
    p.body.position.set(xx-this.land.origin.x,ground+.19*ease,zz-this.land.origin.z)
    p.body.rotation.set(-Math.PI/2*ease,fall.angle,fall.side*.16*(1-ease),'YXZ')
    p.world.x=xx;p.world.y=ground;p.world.z=zz
    p.punch=0
    if('attack' in p&&p.attack)p.attack.value=0
    if(fall.age>=7){p.route=undefined;p.body.visible=false;p.fall=undefined}
    continue
   }
   let route=p.route
   if('attack' in p&&p.attack){
    p.attack.value=0
    const near=playerY!==undefined&&!p.fall&&p.body.visible&&Math.abs(playerY-p.world.y)<1.6&&Math.hypot(x-p.world.x,z-p.world.z)<5
    if(!near&&p.age>8)p.known=false
    if(!p.known&&near&&!p.anger&&p.age>=1.35){
     p.known=true
     const m=this.memory.get(p.seed)
     p.gesture=m&&m.attitude<0?'point':m?'wave':p.local?.gesture??'wave'
     p.age=0;p.watch=1.35
    }
    p.age+=dt
    oneShot(p,p.gesture,p.age)
    if(p.watch>0&&!p.fall&&playerY!==undefined){
     p.watch=Math.max(0,p.watch-dt)
     const q=p.body.rotation,angle=Math.atan2(p.world.x-x,p.world.z-z)
     q.y+=Math.atan2(Math.sin(angle-q.y),Math.cos(angle-q.y))*(1-Math.exp(-10*dt))
     p.pace.value*=Math.exp(-12*dt)
     p.body.position.set(p.world.x-this.land.origin.x,p.world.y,p.world.z-this.land.origin.z)
     continue
    }
    if(p.anger>0&&!p.fall){
     const bottom=route.points[0],dx=x-bottom.x,dz=z-bottom.z,r=Math.hypot(dx,dz)
     p.anger=Math.max(0,p.anger-dt)
     if(playerY===undefined||r>26){p.anger=0}
     else{
      const heading=Math.atan2(dx,-dz),y=map.surface(bottom.x,bottom.z,playerY)
      const reach=r<1.47&&Math.abs(y-playerY)<1.1&&!this.land.blocked(bottom.x+dx*.5,bottom.z+dz*.5,.21,y)
      const was=p.punch
      p.punch=Math.max(0,p.punch-dt)
      if(reach&&!p.punch)p.punch=1.34
      if(was>1.04&&p.punch<=1.04&&reach)this.onHit?.()
      p.attack.value=Math.sin(Math.max(0,(p.punch-.74)/.6)*Math.PI)**2
      p.pace.value=0
      if(!reach)for(const offset of [0,.7,-.7,1.35,-1.35]){
       const stride=dt*3.9*(p.local?.tempo??1)
       const X=bottom.x+Math.sin(heading+offset)*stride,Z=bottom.z-Math.cos(heading+offset)*stride
       if(this.land.blocked(X,Z,.28,y)||map.immersion(X,Z,y)!==undefined||Math.abs(map.surface(X,Z,y)-y)>.55)continue
       bottom.x=X;bottom.z=Z;p.pace.value=1.5;p.phase.value+=dt*12;break
      }
      p.body.position.set(bottom.x-this.land.origin.x,y,bottom.z-this.land.origin.z)
      p.body.rotation.set(0,-heading,0);p.body.visible=true
      Object.assign(p.world,bottom,{y})
      continue
     }
    }
   }
   if(p.point>=route.points.length-1&&!p.fall){
    p.pause-=dt
    if(p.pause<=0){
     p.lastSite=route.site??p.lastSite
     const next=route.end&&walkRoute(this.land,route.end,p.seed+ ++p.trip*91,p.lastSite)
     if(next){route=p.route=next;p.point=0;p.along=0}
     else p.pause=4+p.seed%4
    }
   }
   let a=route.points[p.point],b=route.points[p.point+1]??a
   let span=Math.hypot(b.x-a.x,b.z-a.z)
   const moving=!p.fall&&span>.01
   if(moving){
    const step=p.speed*dt*(p.local?.tempo??1)
    p.travel+=step;p.along+=step
    while(span>.01&&p.along>=span&&p.point<route.points.length-1){
     p.along-=span;p.point++
     a=route.points[p.point];b=route.points[p.point+1]??a
     span=Math.hypot(b.x-a.x,b.z-a.z)
    }
    if(span<=.01)p.pause=route.site?2+p.seed%5:.42
   }
   const f=span>.01?Math.min(1,p.along/span):0
   const pt={x:T.MathUtils.lerp(a.x,b.x,f),z:T.MathUtils.lerp(a.z,b.z,f)}
   p.phase.value=p.travel*4.35/p.body.scale.y
   p.pace.value+=((moving?walkPace(p.speed):0)-p.pace.value)*(1-Math.exp(-12*dt))
   const angle=span>.01?Math.atan2(a.x-b.x,a.z-b.z):p.body.rotation.y
   let y=map.surface(pt.x,pt.z,-Infinity)-.035
   if(!route.end){
    const water=map.immersion(pt.x,pt.z,y)
    if(water!==undefined)y=water-(p.body.name==='street dog'?.43:1.55)
    if('swim' in p&&p.swim)p.swim.value=water!==undefined?1:0
   }else if('swim' in p&&p.swim)p.swim.value=0
   let yaw=angle,bend=0,tilt=0
   if(p.fall){
    const fall=p.fall
    fall.age+=dt
    const release=Math.min(1,Math.max(0,(fall.age-1.2)/.76))
    const ease=release*release*(3-2*release)
    const glide=1-Math.exp(-fall.age*5.5)
    const tumble=Math.min(1,fall.age*3.4)*(1-ease)
    pt.x=T.MathUtils.lerp(fall.x+fall.slideX*glide,pt.x,ease)
    pt.z=T.MathUtils.lerp(fall.z+fall.slideZ*glide,pt.z,ease)
    y=T.MathUtils.lerp(fall.y+Math.sin(Math.min(1,fall.age*2.8)*Math.PI)*.11,y,ease)
    const delta=Math.atan2(Math.sin(angle-fall.angle),Math.cos(angle-fall.angle))
    yaw=fall.angle+delta*ease
    bend=-tumble*.43;tilt=tumble*fall.side*1.37
    p.pace.value*=ease
    if(release===1)p.fall=undefined
   }
   p.world.x=pt.x;p.world.y=y;p.world.z=pt.z
   p.body.position.set(pt.x-this.land.origin.x,y,pt.z-this.land.origin.z)
   const heading=p.body.visible&&!p.fall?p.body.rotation.y+Math.atan2(Math.sin(yaw-p.body.rotation.y),Math.cos(yaw-p.body.rotation.y))*(1-Math.exp(-9*dt)):yaw
   p.body.rotation.set(bend,heading,tilt,'YXZ')
   if(p.body.name!=='street dog'){
    const compact=(pt.x-x)**2+(pt.z-z)**2>(p.compact?18:23)**2
    if(p.compact!==compact){
     p.body.geometry=person(false,p.variant,false,compact).geometry
     p.compact=compact
    }
   }
   p.body.visible=true
  }
 }
}
