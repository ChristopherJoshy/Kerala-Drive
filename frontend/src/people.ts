import * as T from 'three/webgpu'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {finishes} from './materials.ts'
import {project,type Segment,type Site} from './map.ts'
import type {Scenery} from './scenery.ts'
import {attribute,cos,positionLocal,sin,uniform,vec3} from 'three/tsl'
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
export function person(seated:boolean,variant=0,passenger=false,compact=passenger):T.Mesh{
 variant=((variant%designs.length)+designs.length)%designs.length
 const key=`${seated}:${variant}:${passenger}:${compact}`
 let geometry=bodies.get(key)
 if(!geometry){
  const parts:T.BufferGeometry[]=[]
  const [outfit,cut,skin,hair,shirt,pants,accent,expression]=designs[variant]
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
  const hip=seated?.333:.91,h=hip+.650
  oval([0,hip+.202,0],[open?.175:.208,.273,.116],shirt,0,12)
  oval([0,hip+.398,0],[open?.196:.231,.1,.116],shirt,0)
  oval([0,hip+.058,.006],[open?.149:.176,.111,.116],shade,0)
  limb([0,hip+.429,-.008],[0,hip+.574,-.015],.049,.047,skin,1)
  if(!compact){
   const face=new T.SphereGeometry(1,16,11),positions=face.getAttribute('position')
   for(let i=0;i<positions.count;i++){
    const y=positions.getY(i)
    positions.setX(i,positions.getX(i)*(y<0?1+y*.26:1))
   }
   face.computeVertexNormals()
   part(face.scale(.116,.144,.119).translate(0,h,-.015),skin,1)
  }else oval([0,h,-.015],[.116,.144,.119],skin,1)
  oval([0,h+.067,.014],[.119,.097,.123],hair,2,13)
  oval([0,h+.007,.071],[.111,.126,.074],hair,2)
  oval([0,h-.006,-.137],[.017,.029,.021],skin,1)
  oval([0,h-.057,-.122],[expression===2?.034:.026,.006,.008],lips,1,8,expression===1?.094:0)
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
  if(cut==='side'||cut==='bob'||cut==='bun'){
   oval([-.064,h+.069,-.077],[.061,.025,.044],hair,2,9,.48)
   oval([.056,h+.079,-.086],[.068,.026,.037],hair,2,9,-.35)
   if(!compact)oval([.061,h+.104,-.071],[.058,.014,.017],hairLight,2,8,-.31)
  }
  if(cut==='bob')for(const side of [-1,1])oval([side*.106,h-.026,.006],[.035,.129,.076],hair,2,10,side*.11)
  if(outfit==='sari'||outfit==='salwar'){
   // The pleated scarf and sari have a separate edge trim on the front drape.
   oval([-.105,hip+.353,-.094],[.083,.174,.039],pants,0,10,-.58)
   oval([-.057,hip+.278,-.123],[.135,.035,.016],accent,0,10,.55)
   oval([.137,hip+.357,.083],[.056,.206,.039],pants,0,9,-.16)
  }else{
   oval([-.054,hip+.428,-.075],[.052,.034,.043],accent,0,8,.27)
   oval([.054,hip+.428,-.075],[.052,.034,.043],accent,0,8,-.27)
   if(!compact){
    limb([0,hip+.394,-.12],[0,hip+.111,-.124],.008,.008,shade,0)
    for(let i=0;i<3;i++)oval([0,hip+.333-i*.061,-.134],[.012,.01,.005],accent,3)
   }
  }
  if(skirt||mundu){
   let hem=skirt?.139:.48
   limb([0,hip-.043,0],[0,hem,0],.176,skirt?.172:.163,skirt?pants:accent,0)
   oval([0,hem+.021,-.003],[.173,.026,.161],skirt?accent:pants,0,10)
   if(!compact)for(const s of [-1,0,1]){
    limb([s*.041,hip-.041,-.155],[s*.062,hem+.025,-.161],.007,.009,skirt?shade:pants,0)
   }
  }
  for(const side of [-1,1]){
   limbId=0
   oval([side*.111,h-.012,-.01],[.021,.034,.021],skin,1)
   if(open)oval([side*.121,h-.041,-.014],[.009,.019,.009],accent,3)
   const eye=side*.053,y=h+.014
   oval([eye,y+.028,-.120],[.038,.008,.008],hair,2,9,side*(expression===2?-.24:.10))
   if(!compact){
    const size=expression===2?.010:.018
    oval([eye,y,-.123],[.039,size+.003,.012],hair,2,11,side*.092)
    oval([eye,y-.002,-.129],[.034,size,.009],0xffe9da,3,11,side*.092)
    oval([eye-.004,y-.001,-.138],[.015,size*.9,.006],variant%3===0?0x664756:0x614434,3,9)
    oval([eye-.004,y-.002,-.143],[.008,size*.65,.003],0x1e1c2a,3)
    oval([eye-.008,y+.004,-.147],[.004,.004,.002],0xfff6e8,3)
   }else oval([eye,y,-.131],[.034,.013,.006],hair,2)
   const hand:P=passenger?[.124*side,hip+.055,-.30]:seated?[.142*side,hip+.33,-.41]:[.237*side,hip-.132,-.045]
   const elbow:P=seated?[.231*side,hip+.181,-.19]:[.235*side,hip+.101,.018]
   const sleeve:P=[side*.216,hip+(outfit==='kurta'||outfit==='work'?.132:.26),seated?-.092:0]
   limbId=side
   limb([.171*side,hip+.397,0],sleeve,.068,.053,shirt,0)
   limb(sleeve,elbow,.043,.041,skin,1)
   limb(elbow,hand,.041,.027,skin,1)
   oval(hand,[.032,.047,.031],skin,1)
   if(outfit==='work'||open){
    const wrist:P=[hand[0]*.998,(hand[1]*3+elbow[1])*.25,(hand[2]*3+elbow[2])*.25]
    oval(wrist,[.035,.013,.032],accent,3)
   }
   if(passenger)continue
   const knee:P=seated?[.124*side,hip+.012,-.405]:[.115*side,.49,-.02]
   const ankle:P=[.114*side,.115,seated?-.62:0]
   limbId=side*2
   if(!skirt&&!mundu)limb([side*.094,hip,0],knee,.098,.071,pants,0)
   limbId=side*3
   if(!skirt){
    limb(knee,ankle,.070,.043,mundu?skin:pants,mundu?1:0)
   }
   oval([ankle[0],.063,ankle[2]-.029],[.064,.052,.104],mundu?skin:hair,mundu?1:3)
   oval([ankle[0],.034,ankle[2]-.029],[.069,.025,.115],hair,3)
   if(mundu||open)oval([ankle[0],.087,ankle[2]-.058],[.064,.017,.046],accent,0)
  }
  geometry=mergeGeometries(parts)!
  bodies.set(key,geometry)
  for(const part of parts)part.dispose()
 }
 const mesh=new T.Mesh(geometry,fabric)
 mesh.name='occupant';mesh.castShadow=true;mesh.receiveShadow=true
 if(!seated)mesh.scale.setScalar(walkerScale)
 return mesh
}

// Arc the arms and thighs in opposition. The shins flex about the moving
// knee on the return stroke. The same geometry is shared across walkers.
export function walkingPerson(variant:number){
 const body=person(false,variant),phase=uniform(0),pace=uniform(0)
 const mat=new T.MeshStandardNodeMaterial(peopleFinish)
 const part=attribute('limb','float'),side=part.sign()
 const arm=part.abs().equal(1),shin=part.abs().equal(3)
 const swing=sin(phase).mul(side).mul(pace)
 const turn=swing.mul(arm.select(.35,-.41))
 const knee=shin.select(cos(phase).mul(side).max(0).mul(-.65).mul(pace),0)
 const pivot=arm.select(1.33,.91)
 const y=positionLocal.y.sub(.49),z=positionLocal.z
 const lower=cos(knee).mul(y).sub(sin(knee).mul(z)).add(.49).sub(pivot)
 const depth=sin(knee).mul(y).add(cos(knee).mul(z))
 mat.positionNode=vec3(positionLocal.x,
  cos(turn).mul(lower).sub(sin(turn).mul(depth)).add(pivot).add(cos(phase.mul(2)).mul(.021).mul(pace)),
  sin(turn).mul(lower).add(cos(turn).mul(depth)))
 body.material=mat
 return {body,phase,pace,material:mat}
}

// Opposite diagonal leg pairs move together. A single mesh per animal
// shares the same roadside placement and obstruction checks as walkers.
function streetDog(dark:boolean){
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
type Fall={x:number,z:number,y:number,angle:number,age:number,slideX:number,slideZ:number,side:number}

export class Pedestrians{
 private crowd=Array.from({length:14},(_,i)=>({
  ...(i===1||i===10?streetDog(i===10):walkingPerson(i)),
  seed:0,speed:1.05+(i%5)*.11,variant:i,compact:false,fall:undefined as Fall|undefined,
  route:undefined as WalkRoute|undefined,lastSite:undefined as Site|undefined,point:0,along:0,travel:0,pause:0,trip:0,
  world:{x:0,y:0,z:0}
 }))
 private next=0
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
  for(const p of this.crowd){p.route=undefined;p.lastSite=undefined;p.fall=undefined;p.body.visible=false}
 }
 nearestPerson(x:number,y:number,z:number){
  let best=24*24,seed
  for(const p of this.crowd){
   if(!p.route||p.fall||p.body.name==='street dog')continue
   const q=p.world
   const distance=(q.x-x)**2+(q.y-y)**2+(q.z-z)**2
   if(distance<best){best=distance;seed=p.seed}
  }
  if(seed!==undefined)return {distance:Math.sqrt(best),seed}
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
   p.fall={x,z,y,angle:p.body.rotation.y,age:0,side:hit.side,slideX:canSlide?hit.x:0,slideZ:canSlide?hit.z:0}
   strongest=Math.max(strongest,hit.speed)
  }
  return strongest
 }
 update(x:number,z:number,dt:number){
  const map=this.land.atlas
  this.next-=dt
  if(this.next<=0){
   this.next=1.15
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
    if(slot.route||slot.fall)continue
    const t=T.MathUtils.clamp(project(s,x,z).t+((seed%33)-16),.5,s.length-.5),side=s.road[4]%2?1:-1
    const pos=sidewalk(s,t,side)
    const spawnDistance=Math.hypot(pos.x-x,pos.z-z)
    if(spawnDistance>107||dt>0&&spawnDistance<13)continue
    const urban=map.landuse(pos.x,pos.z)==='u'
    if(!urban&&slot.body.name!=='street dog'&&!(s.road[2]&8)&&s.road[4]%3!==0&&!map.at(pos.x,pos.z).stops.length)continue
    const route=walkRoute(this.land,{s,at:t,side},seed)??walkRoute(this.land,{s,at:t,side:-side},seed+1)
    if(!route)continue
    Object.assign(slot,{route,seed,lastSite:undefined,point:0,along:0,travel:0,pause:0,trip:0})
    added++
   }
  }
  for(const p of this.crowd){
   if(!p.route)continue
   let route=p.route
   if(p.point>=route.points.length-1&&!p.fall){
    p.pause-=dt
    if(p.pause<=0){
     p.lastSite=route.site??p.lastSite
     const next=walkRoute(this.land,route.end,p.seed+ ++p.trip*91,p.lastSite)
     if(next){route=p.route=next;p.point=0;p.along=0}
     else p.pause=4+p.seed%4
    }
   }
   let a=route.points[p.point],b=route.points[p.point+1]??a
   let span=Math.hypot(b.x-a.x,b.z-a.z)
   const moving=!p.fall&&span>.01
   if(moving){
    const step=p.speed*dt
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
   p.phase.value=p.travel*4.85;p.pace.value=moving?1:0
   const angle=span>.01?Math.atan2(a.x-b.x,a.z-b.z):p.body.rotation.y
   let y=map.surface(pt.x,pt.z,-Infinity)-.035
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
