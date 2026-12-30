import test from 'node:test'
import assert from 'node:assert/strict'
import {daylight,daySeconds,shaftStrength} from '../src/daylight.ts'
import {lightingBudget,savedQuality} from '../src/lighting.ts'

test('sunset shadows follow the last degrees above the horizon, then switch to the moon',()=>{
 for(const t of [.01,.67]){
  const sky=daylight(t*daySeconds)
  assert.ok(sky.sun.y>0&&sky.sun.y<.06)
  assert.equal(sky.source,sky.sun)
 }
 const night=daylight(14.84*daySeconds)
 assert.ok(night.moon.y>.9)
 assert.equal(night.source,night.moon)
})

test('light shafts fade at dusk and in dense rain, and brighten in mountain mist',()=>{
 assert.equal(shaftStrength(-.2,0,0),0)
 assert.equal(shaftStrength(0,0,.9),0)
 assert.equal(shaftStrength(.2,1,1),0)
 const low=shaftStrength(.15,0,0)
 assert.ok(low>shaftStrength(.91,0,0))
 assert.ok(low>shaftStrength(.15,.55,0))
 assert.ok(low<shaftStrength(.15,0,.5))
})

test('all presets retain live shadows and planar reflections at an appropriate resolution',()=>{
 const modes=['Auto','Fast','Native','FSR 1']
 for(const mode of modes){
  assert.equal(savedQuality(mode),mode)
  const q=lightingBudget(mode,false)
  assert.ok(q.mirrorScale>=.25&&q.shadowSize>=1024)
  assert.equal(q.samples,mode==='Fast'?0:4)
  assert.equal(q.shaftScale>0,mode!=='Fast')
 }
 assert.deepEqual(lightingBudget('Auto',true),lightingBudget('Fast',false))
 for(const key of ['shadowSize','shaftScale','mirrorScale']){
  const sizes=['Fast','Auto','Native'].map(mode=>lightingBudget(mode,false)[key])
  assert.ok(sizes[0]<sizes[1]&&sizes[1]<sizes[2])
 }
 for(const old of ['120 Hz','unknown',null])assert.equal(savedQuality(old),'Auto')
 assert.equal(savedQuality('Temporal'),'FSR 1')
 assert.equal(savedQuality('Eco'),'Fast')
})
