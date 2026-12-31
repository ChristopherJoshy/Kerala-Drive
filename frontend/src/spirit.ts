import * as T from 'three/webgpu'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {finishes} from './materials.ts'

type Spirit={group:T.Group,animate:(seconds:number,attack:number,hurt:number)=>void}
const v=(x:number,y:number,z:number)=>new T.Vector3(x,y,z)

function material(color:number,kind:'paint'|'rubber'|'fabric'|'metal'|'clay',metalness=0){
 const f=finishes[kind]
 return new T.MeshStandardMaterial({color,roughness:kind==='metal'?.38:.78,metalness,
  roughnessMap:f.roughnessMap,normalMap:f.normalMap,normalScale:new T.Vector2(kind==='metal'?.13:.08,kind==='metal'?.13:.08)})
}
const obsidian=material(0x171318,'rubber',.22)
const charcoal=material(0x30242a,'paint',.12)
const red=material(0x9b2017,'clay')
const gold=material(0xc58a37,'metal',.76)
const bone=material(0x8c7562,'clay')
const ember=new T.MeshStandardMaterial({color:0xff6a20,emissive:0xff2800,emissiveIntensity:4,roughness:.28,...finishes.paint})

function ellipsoid(pos:T.Vector3,scale:T.Vector3,geo=new T.SphereGeometry(1,12,9)){
 geo.scale(scale.x,scale.y,scale.z);geo.translate(pos.x,pos.y,pos.z);return geo
}
function between(a:T.Vector3,b:T.Vector3,r1:number,r2=r1,segments=8){
 const d=b.clone().sub(a),g=new T.CylinderGeometry(r2,r1,d.length(),segments,1)
 g.applyQuaternion(new T.Quaternion().setFromUnitVectors(v(0,1,0),d.clone().normalize()));g.translate((a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2);return g
}
function tube(points:T.Vector3[],radius:number){
 return new T.TubeGeometry(new T.CatmullRomCurve3(points),20,radius,7,false)
}
function merged(parent:T.Object3D,geos:T.BufferGeometry[],mat:T.Material){
 if(!geos.length)return
 const g=mergeGeometries(geos,false)!
 g.computeVertexNormals()
 const m=new T.Mesh(g,mat);m.castShadow=true;m.receiveShadow=true;parent.add(m)
}

export function makeSpirit():Spirit{
 const group=new T.Group();group.name='Kerala spirit';
 // Heavy, tapering feet and a narrow waist make the upper silhouette read clearly.
 const body=new T.Group();group.add(body)
 merged(body,[
  ellipsoid(v(0,.18,0),v(.27,.18,.34)),
  between(v(0,.28,0),v(0,1.13,0),.25,.43,10),
  ellipsoid(v(0,1.02,0),v(.47,.49,.29)),
  ellipsoid(v(0,1.73,0),v(.58,.63,.35)),
  ellipsoid(v(0,2.34,0),v(.36,.38,.29)),
  ellipsoid(v(-.22,.17,-.02),v(.2,.18,.34)),ellipsoid(v(.22,.17,-.02),v(.2,.18,.34)),
  between(v(-.27,.2,0),v(-.27,.72,.04),.15,.12),between(v(.27,.2,0),v(.27,.72,.04),.15,.12),
  // overlapping obsidian plates along the ribs
  ellipsoid(v(-.37,1.7,-.01),v(.19,.3,.34)),ellipsoid(v(.37,1.7,-.01),v(.19,.3,.34)),
 ],obsidian)
 merged(body,[between(v(0,1.28,-.32),v(0,1.98,-.25),.055,.04,7),
  ...[-1,1].flatMap(s=>[ellipsoid(v(s*.22,1.75,-.315),v(.045,.16,.025)),ellipsoid(v(s*.24,1.48,-.31),v(.04,.11,.024))])],gold)

 // Shoulders and long arms are separate articulated groups for attack recoil.
 const arms:T.Group[]=[]
 for(const s of [-1,1]){
  const arm=new T.Group();arm.position.set(s*.49,2.03,0);group.add(arm);arms.push(arm)
  const sg=s
  merged(arm,[ellipsoid(v(sg*.13,-.13,0),v(.26,.3,.3)),
   between(v(sg*.13,-.25,0),v(sg*.24,-.82,-.03),.21,.145),
   ellipsoid(v(sg*.24,-.82,-.03),v(.18,.2,.2)),
   between(v(sg*.24,-.88,-.03),v(sg*.28,-1.38,-.11),.145,.095),
   ellipsoid(v(sg*.28,-1.4,-.12),v(.15,.12,.17))],obsidian)
  merged(arm,[ellipsoid(v(sg*.15,-.15,-.25),v(.16,.21,.055)),
   between(v(sg*.24,-.97,-.2),v(sg*.28,-1.3,-.19),.035,.02,6)],red)
  // Four hooked fingers, with a longer central talon.
  const claws:T.BufferGeometry[]=[]
  for(let i=0;i<4;i++){
   const dx=(i-1.5)*.075
   claws.push(between(v(sg*.28+dx,-1.43,-.12),v(sg*.29+dx,-1.63,-.19),.037,.022,6))
   claws.push(tube([v(sg*.29+dx,-1.62,-.19),v(sg*.29+dx,-1.72,-.23),v(sg*.29+dx-sg*.035,-1.74,-.31)],.022))
  }
  merged(arm,claws,bone)
  merged(arm,[between(v(sg*.11,-.29,-.2),v(sg*.18,-.44,-.2),.045,.03,6),
    between(v(sg*.2,-.62,-.16),v(sg*.23,-.74,-.17),.035,.025,6)],gold)
 }

 // Mask, carved cheek guards, crown and sweeping horn arcs.
 const head=new T.Group();head.position.set(0,2.48,0);group.add(head)
 merged(head,[ellipsoid(v(0,.15,0),v(.36,.45,.3)),ellipsoid(v(0,.03,-.235),v(.31,.32,.14))],red)
 merged(head,[ellipsoid(v(-.26,.04,-.28),v(.14,.22,.09)),ellipsoid(v(.26,.04,-.28),v(.14,.22,.09)),
  ellipsoid(v(0,.25,-.3),v(.23,.11,.075)),between(v(0,-.02,-.37),v(0,-.19,-.31),.05,.025,7),
  tube([v(-.29,.31,-.13),v(-.19,.48,-.1),v(0,.53,-.11),v(.19,.48,-.1),v(.29,.31,-.13)],.035)],gold)
 merged(head,[ellipsoid(v(-.13,.15,-.365),v(.07,.045,.03)),ellipsoid(v(.13,.15,-.365),v(.07,.045,.03)),
  between(v(0,.36,-.3),v(0,.23,-.39),.025,.04,6)],charcoal)
 for(const s of [-1,1]){
  const eye=new T.Mesh(new T.SphereGeometry(1,10,7),ember);eye.position.set(s*.13,.16,-.386);eye.scale.set(.052,.026,.026);head.add(eye)
  const horn=tube([v(s*.2,.42,.01),v(s*.35,.63,.03),v(s*.45,.82,.08),v(s*.39,1.02,.13),v(s*.26,1.12,.14)],.095)
  const hm=new T.Mesh(horn,obsidian);hm.castShadow=true;head.add(hm)
  const hornRing=new T.Mesh(new T.TorusGeometry(.092,.018,5,10),gold);hornRing.position.set(s*.35,.63,.03);hornRing.rotation.x=Math.PI/2;head.add(hornRing)
 }
 merged(head,[between(v(0,.37,-.2),v(0,.55,-.1),.1,.04,8),
  ellipsoid(v(-.34,.04,-.15),v(.08,.12,.14)),ellipsoid(v(.34,.04,-.15),v(.08,.12,.14))],gold)

 // Asymmetric shoulder mantle and dangling ritual strips add a readable outline.
 merged(body,[tube([v(-.44,2.16,.02),v(-.68,2.03,.04),v(-.74,1.76,.06)],.085),
  tube([v(.44,2.16,.02),v(.68,2.03,.04),v(.76,1.82,.06)],.075)],red)

 const baseY=group.position.y
 const animate=(seconds:number,attack:number,hurt:number)=>{
  const a=T.MathUtils.clamp(attack,0,1),h=T.MathUtils.clamp(hurt,0,1)
  group.position.y=baseY+.035*Math.sin(seconds*2.1)+.04*a
  body.rotation.z=.025*Math.sin(seconds*1.4)+h*.13
  body.rotation.x=.018*Math.sin(seconds*1.1)-a*.045
  head.rotation.y=.055*Math.sin(seconds*.8)-h*.08
  head.rotation.x=.025*Math.sin(seconds*1.7)+a*.08
  arms[0].rotation.x=-.12+.12*Math.sin(seconds*1.6)+a*.85-h*.2
  arms[1].rotation.x=.12+.14*Math.sin(seconds*1.4+1)+a*.62-h*.2
  arms[0].rotation.z=-.12-a*.2+h*.18
  arms[1].rotation.z=.12+a*.2-h*.18
 }
 animate(0,0,0)
 return {group,animate}
}
