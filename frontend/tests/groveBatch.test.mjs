import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three/webgpu'
import { batchGroves } from '../src/grove.ts'

function source(group, geometry, material, x, tint=0xffffff) {
  const mesh = new T.InstancedMesh(geometry, material, 1)
  mesh.setMatrixAt(0, new T.Matrix4().makeTranslation(x, 0, 0))
  mesh.setColorAt(0, new T.Color(tint))
  mesh.instanceMatrix.needsUpdate = true
  mesh.instanceColor.needsUpdate = true
  mesh.instanceMatrix.addUpdateRange(0, 16)
  mesh.instanceColor.addUpdateRange(0, 3)
  mesh.userData.source = { matrices: [new T.Matrix4()], tints: [new T.Color(tint)], roots: [0], indices: new Uint32Array([0]) }
  group.add(mesh)
  return mesh
}

test('batches compacted compatible plants across tiles and rebases their transforms', () => {
  const geometry = new T.BoxGeometry(1, 1, 1)
  const material = new T.MeshStandardMaterial()
  const first = new T.Group(), second = new T.Group(), root = new T.Group()
  first.position.set(100, 0, 20); second.position.set(200, 0, 20)
  source(first, geometry, material, 2, 0x88aa44)
  source(second, geometry, material, 4, 0x668833)
  const batches = new Map()

  batchGroves([first, second], root, batches)

  assert.equal(root.children.length, 1)
  const batch = root.children[0]
  assert.equal(batch.count, 2)
  assert.deepEqual(Array.from(batch.instanceMatrix.array.slice(12, 15)), [102, 0, 20])
  assert.deepEqual(Array.from(batch.instanceMatrix.array.slice(28, 31)), [204, 0, 20])
  assert.equal(first.children[0].visible, false)
  assert.equal(first.children[0].instanceMatrix.updateRanges.length, 0)
  assert.equal(first.children[0].instanceColor.updateRanges.length, 0)
  const version = batch.instanceMatrix.version

  batchGroves([first, second], root, batches)
  assert.equal(batch.instanceMatrix.version, version)
})

test('only changed plant spans upload and pending edits survive a second sweep', () => {
  const geometry = new T.BoxGeometry(), material = new T.MeshStandardMaterial()
  const groups = [new T.Group(), new T.Group(), new T.Group()]
  const plants = groups.map((group, i) => source(group, geometry, material, i))
  const root = new T.Group(), batches = new Map()
  batchGroves(groups, root, batches)
  const {instanceMatrix, instanceColor} = root.children[0]
  instanceMatrix.clearUpdateRanges()
  instanceColor.clearUpdateRanges()

  plants[1].setMatrixAt(0, new T.Matrix4().makeTranslation(7, 8, 9))
  plants[1].setColorAt(0, new T.Color(0xff0000))
  plants[1].instanceMatrix.needsUpdate = true
  plants[1].instanceColor.needsUpdate = true
  batchGroves(groups, root, batches)
  assert.deepEqual(instanceMatrix.updateRanges, [{start:16, count:16}])
  assert.deepEqual(instanceColor.updateRanges, [{start:3, count:3}])
  assert.deepEqual(Array.from(instanceColor.array.slice(3, 6)), [1, 0, 0])
  groups[2].position.set(-60, 10, -20)
  batchGroves(groups, root, batches)
  assert.deepEqual(instanceMatrix.updateRanges, [{start:16, count:32}])
  assert.deepEqual(Array.from(instanceMatrix.array.slice(28, 31)), [7, 8, 9])
  assert.deepEqual(Array.from(instanceMatrix.array.slice(44, 47)), [-58, 10, -20])
  instanceMatrix.clearUpdateRanges()
  instanceColor.clearUpdateRanges()
  batchGroves(groups, root, batches)
  assert.deepEqual(instanceMatrix.updateRanges, [])
  assert.deepEqual(instanceColor.updateRanges, [])

  // When a whole tile disappears the following span moves down. Re-entry
  // must restore the original order even when no source version changed.
  groups[0].visible = false
  batchGroves(groups, root, batches)
  assert.equal(instanceMatrix.array[12], 7)
  groups[0].visible = true
  batchGroves(groups, root, batches)
  assert.equal(instanceMatrix.array[12], 0)
  assert.equal(instanceMatrix.array[28], 7)
})

test('does not batch shadow casters and clears batches with no surviving instances', () => {
  const geometry = new T.BoxGeometry(1, 1, 1), material = new T.MeshStandardMaterial()
  const group = new T.Group(), root = new T.Group(), batches = new Map()
  const mesh = source(group, geometry, material, 0)
  mesh.castShadow = true
  batchGroves([group], root, batches)
  assert.equal(root.children.length, 0)
  mesh.castShadow = false
  batchGroves([group], root, batches)
  assert.equal(root.children.length, 1)
  mesh.count = 0
  batchGroves([group], root, batches)
  assert.equal(root.children[0].count, 0)
  assert.equal(root.children[0].visible, false)
  mesh.count = 1
  batchGroves([group], root, batches)
  assert.equal(root.children[0].visible, true)
  assert.equal(root.children[0].count, 1)
})
