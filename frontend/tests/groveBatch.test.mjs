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
