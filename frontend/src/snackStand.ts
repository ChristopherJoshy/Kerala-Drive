import * as T from 'three/webgpu'
import {Assembly,vehicleLabel} from './vehicleSurfaces.ts'
import {localLife} from './districtLife.ts'

export type DistrictLife=NonNullable<ReturnType<typeof localLife>>

/** Compact roadside tea and snack counter, with a separately hideable packet display. */
export function snackStand(local:DistrictLife|ReturnType<typeof localLife>):{group:T.Group,goods:T.Group}{
 const group=new T.Group(),body=new Assembly()
 const goods=new T.Group();goods.name='chips packets (stealable)';group.add(goods)
 const accent=local?.accent??0xe45b35
 // Plinth, counter, timber uprights, and a broad striped awning.
 body.box('skin',0x9b6949,[0,.11,0],[2.28,.22,1.03],.055)
 body.box('paint',0x73503a,[0,.91,-.28],[2.15,.96,.13],.035)
 body.box('paint',0xe8c995,[0,.91,-.195],[2.02,.80,.045],.015)
 body.box('paint',0x60432f,[0,.47,.28],[2.22,.08,.54],.025)
 body.box('paint',0xdba96d,[0,.77,.28],[2.30,.52,.57],.035)
 body.box('paint',0x593c2c,[0,.54,.28],[2.25,.08,.60],.018)
 for(const x of [-1.02,1.02])body.box('paint',0x573925,[x,1.58,-.30],[.085,1.70,.09],.025)
 body.box('paint',0x6c472d,[0,2.37,-.28],[2.38,.12,1.14],.035)
 // Alternating cloth panels make the canopy readable from the road.
 for(let i=0;i<8;i++)body.box('textile',i%2?0xf3d8a4:accent,[-1.03+i*.294,2.295,.04],[.29,.075,.98],.012,-.025)
 body.box('textile',0xf2dbad,[0,2.23,.52],[2.38,.14,.075],.02)
 // Countertop and service details.
 body.box('paint',0x4a3429,[0,1.06,.29],[2.27,.08,.62],.025)
 body.box('skin',0xede0c1,[0,1.115,.29],[2.20,.025,.57],.012)
 // Biscuit jars: glass bodies and warm metal lids, grouped by material.
 for(const x of [-.72,-.34,.34,.72]){
  body.add('glass',0xffffff,new T.CylinderGeometry(.105,.105,.29,12,1,true).translate(x,1.31,.29))
  body.add('paint',x<0?0xd9ae62:0xb97840,new T.CylinderGeometry(.11,.11,.045,12).translate(x,1.48,.29))
  body.add('skin',0xc78b43,new T.CylinderGeometry(.087,.09,.17,10).translate(x,1.31,.29))
 }
 // A kettle and tea glasses behind the serving edge.
 body.add('trim',0x999a92,new T.SphereGeometry(.16,12,8).scale(1,.82,1).translate(-.15,1.31,.31))
 body.rod('trim',0x77766c,[-.27,1.34,.30],[-.43,1.44,.30],.025,8)
 for(const x of [.08,.23])body.add('glass',0xffffff,new T.CylinderGeometry(.055,.06,.14,10,1,true).translate(x,1.245,.34))
 // District-specific hand-painted sign, backed by textured timber.
 body.box('paint',0x412c24,[0,1.91,-.205],[1.67,.43,.09],.035)
 body.box('paint',accent,[0,1.91,-.151],[1.57,.34,.025],.02)
 body.mount(group)
 const sign=vehicleLabel('ചായക്കട','#f3d9a4','#35251d',1.38,.24)
 sign.position.set(0,1.91,-.128);group.add(sign)
 const sub=vehicleLabel(local?.snack??'Tea & snacks','#fff3d5','#542f22',1.52,.16)
 sub.position.set(0,1.64,-.128);group.add(sub)

 // Ten bright, slightly crimped packets share a single textured PBR mesh.
 const packets=new Assembly(),colors=[0xed5543,0xf2bd32,0x33a985,0x5279c6,0xd95e9f]
 for(let i=0;i<10;i++){
  const x=-.84+(i%5)*.42,y=1.37+Math.floor(i/5)*.20
  const packet=new T.BoxGeometry(.20,.25,.075)
  packets.add('paint',colors[i%colors.length],packet.translate(x,y,.00))
  // Tiny gold label strip across each front, kept in the same merged finish.
  packets.box('paint',0xffe4a2,[x,y,.041],[.13,.035,.008],.004)
 }
 packets.mount(goods)
 goods.position.set(0,0,.60)
 // A few loose bananas and red apples add color at the counter end.
 const fruit=new Assembly()
 for(let i=0;i<3;i++)fruit.add('skin',0xe7bb48,new T.SphereGeometry(.095,10,7).scale(1.35,.70,.72).rotateZ(-.42).translate(-.78+i*.13,1.18,.27))
 for(const [x,c] of [[.91,0xc83e32],[1.08,0xd34c32]] as const)fruit.add('skin',c,new T.SphereGeometry(.09,10,7).translate(x,1.20,.28))
 fruit.mount(group)
 group.name='Roadside chai kada'
 return {group,goods}
}
