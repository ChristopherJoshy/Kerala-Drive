import test from 'node:test'
import assert from 'node:assert/strict'
import {formatDistance} from '../src/leaderboard.ts'

test('distance ranks retain whole metres on both sides of the kilometre boundary',()=>{
 assert.equal(formatDistance(0),'0 m')
 assert.equal(formatDistance(999),'999 m')
 assert.equal(formatDistance(1000),'1.000 km')
 assert.equal(formatDistance(1001),'1.001 km')
 assert.equal(formatDistance(1234567),'1,234.567 km')
})
