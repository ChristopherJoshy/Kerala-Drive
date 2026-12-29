import * as T from 'three/webgpu'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {finishes} from './materials'
import {type Atlas,project,type Segment} from './map'
import {type Scenery} from './scenery'
import {attribute,cos,positionLocal,sin,uniform,vec3} from 'three/tsl'
import {worldClock} from './clock'

const fabric=new T.MeshStandardMaterial({vertexColors:true,roughness:.9,...finishes.fabric,normalScale:new T.Vector2(.18,.18)})
const bodies=new Map<string,T.BufferGeometry>()
const axis=new T.Vector3(0,1,0)
export function person(seated:boolean,variant=0,passenger=false):T.Mesh{
 const key=String(seated)+variant+passenger
 let geometry=bodies.get(key)
 if(!geometry){
  const parts:T.BufferGeometry[]=[]
  type P=[number,number,number]
  const shirt=[0x296570,0xa84829,0xe1decb,0x304565][variant%4]
  const skin=[0x995c38,0x7b432b,0xb87e57,0x885036][variant%4]
  const hair=0x191517,pants=0x2c3442
  let limbId=0
  function shape(position:P,size:P,color:number,rotation?:T.Quaternion){
   const g=passenger?new T.SphereGeometry(1,7,5):new T.SphereGeometry(1,12,9)
   g.scale(...size)
   if(rotation)g.applyQuaternion(rotation)
   g.translate(...position)
   const col=new T.Color(color),colors=[]
   for(let k=0;k<g.attributes.position.count;k++)colors.push(col.r,col.g,col.b)
   g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
   if(!seated)g.setAttribute('limb',new T.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(limbId),1))
   parts.push(g)
  }
  function limb(a:P,b:P,r:number,color:number){
   const start=new T.Vector3(...a),dir=new T.Vector3(...b).sub(start)
   const mid=start.addScaledVector(dir,.5)
   shape([mid.x,mid.y,mid.z],[r,dir.length()/2+r*.67,r],color,new T.Quaternion().setFromUnitVectors(axis,dir.normalize()))
  }
  const hip=seated?.34:.91
  shape([0,hip+.24,0],[.217,.345,.14],shirt)
  shape([0,hip+.412,0],[.255,.115,.137],shirt)
  limb([0,hip+.44,0],[0,hip+.58,-.01],.079,skin)
  shape([0,hip+.655,-.021],[.107,.145,.123],skin)
  shape([0,hip+.731,-.005],[.116,.094,.132],hair)
  shape([0,hip+.66,.059],[.107,.11,.067],hair)
  shape([0,hip+.637,-.144],[.018,.031,.019],skin)
  shape([0,hip+.588,-.119],[.042,.007,.01],0x593027)
  for(const side of [-1,1]){
   limbId=0
   shape([side*.106,hip+.65,-.015],[.019,.033,.022],skin)
   shape([side*.044,hip+.67,-.136],[.021,.008,.008],hair)
   const hand:P=passenger?[.124*side,hip+.095,-.31]:seated?[.159*side,hip+.44,-.47]:[.275*side,hip-.14,-.035]
   const elbow:P=seated?[.272*side,hip+.226,-.206]:[.27*side,hip+.113,.032]
   limbId=side
   limb([.20*side,hip+.42,0],elbow,.076,shirt)
   limb(elbow,hand,.048,skin)
   shape(hand,[.044,.066,.05],skin)
   if(passenger)continue
   const knee:P=seated?[.124*side,hip+.012,-.405]:[.115*side,.49,-.02]
   const ankle:P=[.114*side,.115,seated?-.62:0]
   limbId=side*2
   limb([side*.107,hip,0],knee,.101,pants)
   limbId=side*3
   limb(knee,ankle,.081,pants)
   shape([ankle[0],.072,ankle[2]-.033],[.084,.065,.143],hair)
  }
  geometry=mergeGeometries(parts)!
  bodies.set(key,geometry)
  for(const part of parts)part.dispose()
 }
 const mesh=new T.Mesh(geometry,fabric)
 mesh.name='occupant';mesh.castShadow=true;mesh.receiveShadow=true
 return mesh
}

// Arc the arms and thighs in opposition. The shins flex about the moving
// knee on the return stroke. The same geometry is shared across walkers.
export function walkingPerson(variant:number){
 const body=person(false,variant),phase=uniform(0),pace=uniform(0)
 const mat=new T.MeshStandardNodeMaterial({vertexColors:true,roughness:.92,...finishes.fabric,normalScale:new T.Vector2(.18,.18)})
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
function pathPoint(s:Segment,t:number,side:number){
 const offset=side*(s.road[1]*.5+1.45)
 return {x:s.x+t*s.dx-offset*s.dz,z:s.z+t*s.dz+offset*s.dx}
}
function safe(map:Atlas,x:number,z:number){
 const {edge}=map.road(x,z)
 return edge>.85&&!map.blocked(x,z)&&!map.water(x,z)
}
export class Pedestrians{
 private crowd=Array.from({length:14},(_,i)=>({
  ...(i===1||i===10?streetDog(i===10):walkingPerson(i%4)),s:undefined as Segment|undefined,
  side:1,seed:0,from:0,to:0,speed:1.05+(i%5)*.11
 }))
 private next=0
 constructor(private scene:T.Scene,private land:Scenery){
  for(const [i,p] of this.crowd.entries()){
   p.body.scale.setScalar(.92+(i%6)*.028)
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
  for(const p of this.crowd){p.s=undefined;p.body.visible=false}
 }
 nearestPerson(x:number,y:number,z:number){
  let best=24*24,seed
  for(const p of this.crowd){
   if(!p.s||p.body.name==='street dog')continue
   const q=p.body.position
   const distance=(q.x+this.land.origin.x-x)**2+(q.y-y)**2+(q.z+this.land.origin.z-z)**2
   if(distance<best){best=distance;seed=p.seed}
  }
  if(seed!==undefined)return {distance:Math.sqrt(best),seed}
 }
 update(x:number,z:number,dt:number){
  const map=this.land.atlas
  const seconds=worldClock.now()/1000
  this.next-=dt
  if(this.next<=0){
   this.next=.8
   const available=new Set<Segment>()
   for(let i=-96;i<=96;i+=32)for(let j=-96;j<=96;j+=32){
    for(const s of map.at(x+i,z+j).roads){
     if(s.length<15||s.road[2]&44||s.road[1]<4||project(s,x,z).d>95)continue
     available.add(s)
    }
   }
   const used=new Set<number>()
   for(const s of [...available].sort((a,b)=>project(a,x,z).d-project(b,x,z).d||a.road[4]-b.road[4]||a.index-b.index)){
    // The same segment always chooses the same walker, route and stride.
    const seed=(Math.imul(s.road[4],73856093)^Math.imul(Math.round(s.x*10),19349663)^Math.imul(Math.round(s.z*10),83492791))>>>0
    const index=seed%this.crowd.length,slot=this.crowd[index]
    if(used.has(index))continue
    if(slot.s===s){used.add(index);continue}
    const t=s.length*.51,side=s.road[4]%2?1:-1
    const pos=pathPoint(s,t,side)
    if(Math.hypot(pos.x-x,pos.z-z)>100||!safe(map,pos.x,pos.z))continue
    const urban=map.landuse(pos.x,pos.z)==='u'
    if(!urban&&slot.body.name!=='street dog'&&s.road[4]%5!==0&&!map.at(pos.x,pos.z).stops.length)continue
    const end=(sign:number)=>{
     let at=t
     for(let i=0;i<14;i++){
      const next=at+sign,pt=pathPoint(s,next,side)
      if(next<1||next>s.length-1||!safe(map,pt.x,pt.z)||this.land.blocked(pt.x,pt.z,.26))break
      at=next
     }
     return at
    }
    const from=end(-1),to=end(1)
    if(to-from<3)continue
    Object.assign(slot,{s,side,seed,from,to})
    used.add(index)
   }
   this.crowd.forEach((p,i)=>{if(!used.has(i)){p.s=undefined;p.body.visible=false}})
  }
  for(const p of this.crowd){
   if(!p.s)continue
   const s=p.s,span=p.to-p.from,leg=span/p.speed+.85,clock=(seconds+p.seed%997)%(2*leg)
   const sign=clock<leg?1:-1,offset=Math.min(span,clock%leg*p.speed)
   const pt=pathPoint(s,sign>0?p.from+offset:p.to-offset,p.side)
   p.phase.value=offset*4.85;p.pace.value=offset===span?0:1
   p.body.position.set(pt.x-this.land.origin.x,map.surface(pt.x,pt.z,-Infinity)-.14,pt.z-this.land.origin.z)
   const turn=Math.max(0,(clock%leg-span/p.speed)/.85)
   p.body.rotation.y=Math.atan2(-s.dx*sign,-s.dz*sign)+Math.PI*turn*turn*(3-2*turn)
   p.body.visible=true
  }
 }
}
export function seat(group:T.Group,id:string){
 const driver=person(true,id==='bus'?2:0)
 if(id==='gt')driver.position.set(-.346,.005,.139)
 else if(id==='time')driver.position.set(-.34,-.014,.18)
 else if(id==='coast')driver.position.set(-.55,.57,-.37)
 else if(id==='bus')driver.position.set(.7,1.05,-5.12)
 else return
 group.add(driver)
}
