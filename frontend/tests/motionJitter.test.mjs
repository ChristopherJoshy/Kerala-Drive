import test from 'node:test'
import assert from 'node:assert/strict'
import { MotionTrack } from '../src/snapshot.ts'
import { WorldClock } from '../src/clock.ts'

test('a burst that resumes during prediction eases into the new samples', () => {
  const track = new MotionTrack(), out = {}
  const pose = (z) => ({ id: 'peer', model: 'bus', x: 0, z, y: 0, a: 0, speed: 10 })
  track.push(pose(0), 0)
  track.push(pose(-1), 100)
  track.sample(out, 130)
  const before = out.z

  // Two snapshots arrive together after the next render has already passed
  // their first timestamp. This is common when packets are queued briefly.
  track.push(pose(-3), 150)
  track.push(pose(-3.5), 200)
  track.sample(out, 160)
  assert.ok(Math.abs(out.z - before) < 1.2, `jumped ${Math.abs(out.z - before)} m`)
  track.sample(out, 176)
  assert.ok(out.z < before)
})

test('clock playout reacts quickly to a burst and holds its buffer through recovery', () => {
  const clock = new WorldClock()
  for (let i = 0; i < 8; i++) clock.observe(1000 + i * 50, 1000 + i * 50)
  const quiet = clock.jitter
  for (let i = 0; i < 4; i++) clock.observe(2000 + i * 50 + 150, 2000 + i * 50)
  const burst = clock.jitter
  for (let i = 0; i < 4; i++) clock.observe(3000 + i * 50, 3000 + i * 50)
  assert.ok(burst > quiet + 50)
  assert.ok(clock.jitter > burst * .7)
})
