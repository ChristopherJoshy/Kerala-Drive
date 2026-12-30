import test from 'node:test'
import assert from 'node:assert/strict'
import {actions,menuActions,preparation} from '../src/counterRecipe.ts'

test('each cooking stage offers a correct ingredient and the hot tip expires without blocking service',()=>{
 for(const [recipe,steps] of Object.entries({
  milk:['leaves','milk','pull'], black:['leaves','sugar','strain'], ginger:['crush','leaves','milk','pull'],
  dosa:['batter','spread','ghee','fold'],masala:['batter','spread','masala','fold'],porotta:['stretch','coil','flip','fluff']
 })){
  const order={recipe,customer:'Anjali',steps,readyAt:5000,tipUntil:7500,tip:25}
  for(const [step,key] of steps.entries()){
   order.step=step
   const options=menuActions(order)
   assert.equal(new Set(options).size,3)
   assert.ok(options.includes(key)&&options.every(k=>actions[k]))
   assert.equal(preparation(order,4999).ready,false)
   assert.equal(preparation(order,5000).label,actions[key])
  }
  order.step=steps.length
  assert.deepEqual(menuActions(order),[])
  assert.match(preparation(order,5500).label,/25/)
  assert.equal(preparation(order,8000).label,'Ready to serve')
 }
})
