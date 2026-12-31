import test from 'node:test'
import assert from 'node:assert/strict'
import {walkingPerson} from '../src/people.ts'
import {pose} from '../src/gestures.ts'

test('melee punch and celebration poses both animate the existing walker rig',()=>{
 const actor=walkingPerson(3)
 pose(actor,'punch',.4)
 const punch=[...actor.arms.value.toArray(),...actor.posture.value.toArray()]
 assert.ok(punch.some(value=>Math.abs(value)>.1))
 pose(actor,'cheer',.4)
 const cheer=[...actor.arms.value.toArray(),...actor.posture.value.toArray()]
 assert.ok(cheer.some(value=>Math.abs(value)>.1))
 assert.notDeepEqual(punch,cheer)
 pose(actor,'death',2)
 assert.ok(actor.posture.value.x<0)
})
