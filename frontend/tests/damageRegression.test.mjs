import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,Float32BufferAttribute,Group,Mesh,MeshStandardMaterial} from 'three/webgpu'
import {BodyDamage,crush} from '../src/damage.ts'

test('low speed real impacts leave visible damage on nested car body meshes',()=>{
 const zones=crush([0,0,0,0],5.1,0,false,false)
 assert.ok(zones.some(value=>value>0),`expected a visible crush zone, got ${zones}`)

 const car=new Group()
 car.userData={length:4,width:2,modelScale:1}
 const root=new Group(),body=new Group()
 const geometry=new BufferGeometry()
 geometry.setAttribute('position',new Float32BufferAttribute([
  -.8,0,-1.95, .8,0,-1.95, -.8,0,1.95,
 ],3))
 geometry.setIndex([0,1,2])
 const paint=new Mesh(geometry,new MeshStandardMaterial())
 paint.name='paint'
 body.add(paint);root.add(body);car.add(root)

 const damage=new BodyDamage()
 damage.attach(car,false)
 damage.apply(zones)
 assert.notDeepEqual([...paint.geometry.attributes.position.array],[...geometry.attributes.position.array])
 assert.ok(paint.material instanceof MeshStandardMaterial)
})
