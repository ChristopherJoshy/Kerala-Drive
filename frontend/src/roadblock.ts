import * as T from 'three/webgpu'
import {Barriers,breakKmh,impactSpeed,type MovingCar} from './contact.ts'
import {project,roadWidth,type Atlas,type Point} from './map.ts'
import {Assembly,vehicleLabel} from './vehicleSurfaces.ts'

function barricade(){
 const group=new T.Group(),body=new Assembly()
 const yellow=0xffb821,navy=0x152440
 for(const side of [-1,1]){
  const x=side*1.07
  body.box('paint',navy,[x,.08,0],[.19,.14,.79],.025)
  body.rod('paint',yellow,[x,.12,0],[x,1.27,0],.051)
  body.box('red',0xff3e27,[x,1.31,0],[.14,.1,.14],.02)
  const label=vehicleLabel('KERALA POLICE', '#172c54','#fffce6',1.85,.32,true)
  label.position.set(0,.94,side*.063);label.rotation.y=side===1?0:Math.PI
  group.add(label)
 }
 body.box('paint',yellow,[0,.94,0],[2.4,.47,.12],.03)
 body.box('paint',navy,[0,.44,0],[2.35,.24,.10])
 for(let i=-4;i<=4;i++)body.add('paint',yellow,new T.BoxGeometry(.13,.245,.108).rotateZ(-.53).translate(i*.242,.44,0))
 body.mount(group)
 group.name='Portable police barricade'
 return group
}

// One portable barricade in the suspect's lane. The other lane stays
// passable, and no police equipment is placed on a bridge or an overpass.
export class Roadblock{
 private model?:T.Group
 private next=0
 private base?:{x:number,z:number,y:number,a:number}
 private segment?:ReturnType<Barriers['add']>
 private fallen?:{at:number,dir:number}
 private barrier=new Barriers()
 clear(){
  if(this.model)this.model.visible=false
  this.segment=this.base=this.fallen=undefined
  this.next=0
 }
 blocked(x:number,z:number,r:number,y?:number){
  return !!this.segment&&!this.fallen&&this.barrier.hits(x,z,r,y)
 }
 strike(car:MovingCar,now:number){
  const b=this.segment
  if(!b||this.fallen||Math.abs(car.y-b.y!)>2.5)return 0
  const speed=impactSpeed(car,b.x,b.z,b.radius,b.dx,b.dz)
  if(speed*3.6<breakKmh.barricade)return 0
  const relative=car.a-this.base!.a
  this.fallen={at:now,dir:car.speed*Math.cos(relative)-car.side*Math.sin(relative)>0?1:-1}
  car.speed*=.88;car.side*=.88
  this.next=now+16
  return speed
 }
 update(scene:T.Scene,origin:Point,atlas:Pick<Atlas,'road'|'surface'|'blocked'|'water'>,car:MovingCar,now:number,deploy:boolean){
  if(!deploy){if(this.base||this.next)this.clear();return}
  if(this.base&&Math.hypot(this.base.x-car.x,this.base.z-car.z)>230){
   const next=this.next
   this.clear()
   this.next=next
  }
  if(!this.base&&now>=this.next&&car.speed>8){
   this.next=now+1.5
   const sn=Math.sin(car.a),cs=Math.cos(car.a)
   for(const distance of [155,125,100]){
    const x=car.x+sn*distance,z=car.z-cs*distance
    const {s,edge}=atlas.road(x,z,car.y)
    if(!s||edge>5||s.road[2]&46||Math.abs(s.dx*sn-s.dz*cs)<.88)continue
    const p=project(s,x,z),width=roadWidth(s.road,s.index,p.t/s.length)
    if(width<8)continue
    const dir=s.dx*sn-s.dz*cs>0?1:-1
    const dx=-s.dz*dir,dz=s.dx*dir
    const X=p.x-dx*width*.25,Z=p.z-dz*width*.25
    const y=atlas.surface(X,Z,car.y)
    if([-1.35,0,1.35].some(offset=>{
     const u=X+dx*offset,v=Z+dz*offset
     return atlas.blocked(u,v)||atlas.water(u,v)||atlas.road(u,v,y).s!==s||Math.abs(atlas.surface(u,v,y)-y)>.15
    }))continue
    this.base={x:X,y,z:Z,a:Math.atan2(dz,dx)}
    this.barrier=new Barriers()
    this.segment=this.barrier.add(X-1.15*dx,Z-1.15*dz,X+1.15*dx,Z+1.15*dz,.22,y)
    if(!this.model){this.model=barricade();scene.add(this.model)}
    this.model.visible=true
    break
   }
  }
  if(!this.model||!this.base)return
  const {x,y,z,a}=this.base
  const t=this.fallen?Math.min(1,(now-this.fallen.at)/.67):0,dir=this.fallen?.dir??1
  const slide=dir*2.2*t*(2-t)
  this.model.position.set(x-origin.x+Math.sin(a)*slide,y+t*.09+.24*Math.sin(Math.PI*t),z-origin.z-Math.cos(a)*slide)
  this.model.rotation.set(-dir*1.56*t*(2-t),-a+t*.24,0,'YXZ')
 }
}
