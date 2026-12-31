import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Scene,Vector3} from 'three/webgpu'
import {Traffic,model} from '../src/vehicles.ts'
import {TrafficDriver} from '../src/trafficDriver.ts'

function aimAt(point){
 const origin=point.clone().add(new Vector3(0,.7,-9))
 return {origin,dir:point.clone().sub(origin).normalize()}
}

test('locally simulated seated traffic drivers can be shot through glass and slump at zero health',()=>{
 const scene=new Scene(),car=model('taxi',0),traffic=new Traffic(scene,{}, {})
 scene.add(car)
 const npc={vehicle:car,id:'taxi',label:'Town taxi',x:0,y:0,z:0,a:0,velocity:8}
 traffic.cars.push(npc)
 car.updateWorldMatrix(true,true)
 const seat=car.getObjectByName('occupant'),ray=aimAt(seat.getWorldPosition(new Vector3()))
 assert.equal(typeof traffic.sight(ray.origin,ray.dir,30),'number')
 assert.equal(traffic.tag(ray.origin,ray.dir,30).health,66)
 assert.equal(traffic.tag(ray.origin,ray.dir,30).health,32)
 const lethal=traffic.tag(ray.origin,ray.dir,30)
 assert.equal(lethal.health,0)
 assert.ok(lethal.distance>0)
 assert.equal(npc.driverDead,true)
 assert.ok(seat.rotation.x>1)
 assert.equal(traffic.sight(ray.origin,ray.dir,30),undefined)
})

test('on-foot local drivers slump and remote traffic stays untargetable',()=>{
 const scene=new Scene(),car=model('taxi',0),traffic=new Traffic(scene,{}, {})
 scene.add(car)
 const npc={vehicle:car,id:'taxi',label:'Town taxi',x:0,y:0,z:0,a:0,velocity:0}
 npc.driver=new TrafficDriver(scene,npc,[0,0,0,0,0,0])
 traffic.cars.push(npc)
 const ray=aimAt(new Vector3(0,.8,0))
 traffic.tag(ray.origin,ray.dir,30);traffic.tag(ray.origin,ray.dir,30)
 assert.equal(traffic.tag(ray.origin,ray.dir,30).health,0)
 assert.equal(npc.driver.dead,true)
 assert.equal(npc.driver.pose[5],0)
 const remote={...npc,remote:{}}
 traffic.cars.push(remote)
 assert.equal(traffic.sight(ray.origin,ray.dir,30),undefined)
})
