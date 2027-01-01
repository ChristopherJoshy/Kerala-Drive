import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ALL_ARCHETYPES,
  KERALA_PALETTES,
  canonicalHouseSeed,
  computeFootprintStats,
  describeVariantDiversity,
  isColorMutedKerala,
  selectHouseVariant,
} from '../src/houseVariants.ts'
import {Atlas} from '../src/map.ts'
import {buildTile} from '../src/worldGeometry.ts'
import {finish} from '../encode.mjs'

function rect(x, z, w, d) {
  return [x, z, x + w, z, x + w, z + d, x, z + d]
}

test('houseVariants covers 8+ archetypes and 18+ muted Kerala palettes with high diversity', () => {
  assert.ok(ALL_ARCHETYPES.length >= 8)
  assert.ok(KERALA_PALETTES.length >= 18)
  for (const p of KERALA_PALETTES) {
    assert.ok(isColorMutedKerala(p.wall), `wall too saturated: ${p.id}`)
    assert.ok(isColorMutedKerala(p.trim), `trim too saturated: ${p.id}`)
    assert.ok(p.roof >= 0 && p.roof <= 0xffffff)
    // Authentic Mangalore clay terracotta reaches ~0.68 saturation; forbid neon (>0.75).
    const r = ((p.roof >> 16) & 255) / 255, g = ((p.roof >> 8) & 255) / 255, b = (p.roof & 255) / 255
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b)
    const sat = mx > 0 ? (mx - mn) / mx : 0
    assert.ok(sat <= 0.72, `roof too saturated: ${p.id} (${sat.toFixed(2)})`)
  }

  const samples = []
  for (let i = 0; i < 160; i++) {
    const x = (i % 16) * 42 + 10
    const z = Math.floor(i / 16) * 38 + 10
    const shop = i % 11 === 0
    const urban = i % 3 === 0
    const coastal = i % 4 === 0
    const elevation = i % 5 === 0 ? 1100 : 18
    const floors = shop ? 2 : 1 + (i % 2)
    const w = 8 + (i % 7) * 2
    const d = 7 + (i % 5) * 1.8
    samples.push(selectHouseVariant({
      ring: rect(x, z, w, d),
      area: w * d,
      floors,
      height: floors * 3.35,
      elevation,
      urban,
      coastal,
      shop,
      tower: false,
    }))
  }

  const stats = describeVariantDiversity(samples)
  assert.ok(stats.archetypes.size >= 8, `expected >=8 archetypes, got ${stats.archetypes.size}`)
  assert.ok(stats.palettes.size >= 16, `expected >=16 palettes, got ${stats.palettes.size}`)
  assert.ok(stats.roofForms.size >= 5, `expected >=5 roof forms, got ${stats.roofForms.size}`)
  assert.ok(stats.windowStyles.size >= 4)
  assert.ok(stats.chajjaStyles.size >= 4)
  assert.ok(stats.columnStyles.size >= 4)
  assert.ok(stats.balconyStyles.size >= 4)
  assert.ok(stats.rooftopFeatures.waterTanks > 0)
  assert.ok(stats.rooftopFeatures.solarHeaters > 0)
  assert.ok(stats.rooftopFeatures.stairTowers > 0)
  assert.ok(stats.rooftopFeatures.pergolas > 0)
  assert.ok(stats.rooftopFeatures.antennas > 0)
  assert.ok(stats.compoundWalls > 0)
})

test('houseVariants is strictly deterministic and invariant to vertex rotation order', () => {
  const ring = rect(142.5, 88.25, 11.4, 9.2)
  const seedA = canonicalHouseSeed(ring)
  for (let k = 2; k < ring.length; k += 2) {
    const rotated = ring.slice(k).concat(ring.slice(0, k))
    assert.equal(canonicalHouseSeed(rotated), seedA)
    const a = selectHouseVariant({ ring, area: 105, floors: 2, height: 6.7, elevation: 12, urban: false, coastal: true, shop: false, tower: false })
    const b = selectHouseVariant({ ring: rotated, area: 105, floors: 2, height: 6.7, elevation: 12, urban: false, coastal: true, shop: false, tower: false })
    assert.equal(a.seed, b.seed)
    assert.equal(a.archetype, b.archetype)
    assert.equal(a.palette.id, b.palette.id)
    assert.equal(a.roof.form, b.roof.form)
    assert.equal(a.facade.windowStyle, b.facade.windowStyle)
    assert.equal(a.facade.columnStyle, b.facade.columnStyle)
  }
  const shifted = rect(142.5 + 1024, 88.25 - 1024, 11.4, 9.2)
  assert.notEqual(canonicalHouseSeed(shifted), seedA)
})

test('explicit OSM roof shape and material override randomized defaults', () => {
  const ring = rect(20, 30, 12, 10)
  const flat = selectHouseVariant({
    ring, area: 120, floors: 1, height: 3.6, elevation: 1100, urban: false, coastal: false, shop: false, tower: false,
    explicitRoofShape: 'flat', explicitRoofMaterial: 'concrete',
  })
  assert.equal(flat.roof.form, 'flat_parapet')
  assert.equal(flat.roof.material, 'concrete')

  const gable = selectHouseVariant({
    ring, area: 120, floors: 2, height: 6.7, elevation: 10, urban: true, coastal: false, shop: false, tower: false,
    explicitRoofShape: 'gabled', explicitRoofMaterial: 'metal',
  })
  assert.equal(gable.roof.form, 'gabled')
  assert.equal(gable.roof.material, 'metal_sheet')

  const skillion = selectHouseVariant({
    ring, area: 120, floors: 1, height: 4.0, elevation: 10, urban: false, coastal: true, shop: false, tower: false,
    explicitRoofShape: 'skillion', explicitRoofMaterial: 'tiles',
  })
  assert.equal(skillion.roof.form, 'skillion')
  assert.equal(skillion.roof.material, 'clay_tile')
})

test('regional weighting differentiates highland Munnar, coastal Alappuzha, and urban neighborhoods', () => {
  const run = opts => {
    const counts = {}
    for (let i = 0; i < 80; i++) {
      const v = selectHouseVariant({
        ring: rect(i * 31 + 5, i * 19 + 5, 10, 9),
        area: 90,
        floors: 1,
        height: 3.6,
        shop: false,
        tower: false,
        ...opts,
      })
      counts[v.archetype] = (counts[v.archetype] ?? 0) + 1
    }
    return counts
  }
  const hill = run({ elevation: 1550, urban: false, coastal: false })
  const coast = run({ elevation: 4, urban: false, coastal: true })
  const city = run({ elevation: 12, urban: true, coastal: false })
  assert.ok((hill.hillside_gable ?? 0) > (coast.hillside_gable ?? 0))
  assert.ok((coast.coastal_pastel ?? 0) > (hill.coastal_pastel ?? 0))
  assert.ok((city.tropical_modern ?? 0) + (city.courtyard_terrace ?? 0) > (hill.tropical_modern ?? 0) + (hill.courtyard_terrace ?? 0))
})

test('buildTile produces diverse valid PBR geometry across a Kerala street with finite normals and UVs', () => {
  const atlas = new Atlas()
  atlas.height = () => 6
  atlas.coastDistance = () => 3000
  const road = ['r', 7, 1, 'Village Road', 10, [0, 0, 260, 0]]
  const houses = []
  for (let i = 0; i < 12; i++) {
    const x = 14 + i * 20
    houses.push(['b', i % 3 === 0 ? 6.7 : 3.7, rect(x, 10 + (i % 2) * 2, 10 + (i % 3) * 1.5, 9), 'house'])
  }
  const features = [road, ...houses]
  for (const f of features) atlas.index(f)
  atlas.cells.set('0_0', features)

  const chunk = finish(buildTile(atlas, 0, 0, features))
  const validSurfaces = new Set(['cascade', 'rock', 'signs', 'steel', 'glazing', 'plaster', 'asphalt', 'gravel', 'marking', 'roof', 'detail', 'water', 'terrain', 'hillside'])
  for (const [kind, geo] of chunk.parts) {
    assert.ok(validSurfaces.has(kind), `unexpected surface: ${kind}`)
    const {position, normal, uv, color} = geo.attributes
    assert.ok(position && normal && uv && color, `missing PBR attributes on ${kind}`)
    assert.equal(normal.count, position.count)
    assert.equal(uv.count, position.count)
    assert.equal(color.count, position.count)
    for (let i = 0; i < position.count; i++) {
      assert.ok(Number.isFinite(position.getX(i)) && Number.isFinite(position.getY(i)) && Number.isFinite(position.getZ(i)))
      assert.ok(Number.isFinite(uv.getX(i)) && Number.isFinite(uv.getY(i)))
      const nLen = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i))
      assert.ok(Number.isFinite(nLen) && nLen <= 1.05)
    }
    // Check wall/roof/detail setback clearance against carriageway (road at z=0, half width 3.5; utility poles sit outside at z=4.7).
    if (kind === 'plaster' || kind === 'roof' || kind === 'detail') {
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i), z = position.getZ(i)
        if (x > 10 && x < 255 && z > -3.45 && z < 3.45) {
          assert.fail(`house geometry intruded onto road carriageway at (${x.toFixed(2)}, ${z.toFixed(2)}) in ${kind}`)
        }
      }
    }
  }
  const plasterColors = new Set()
  const pc = chunk.parts.get('plaster').attributes.color
  for (let i = 0; i < pc.count; i++) {
    plasterColors.add(`${Math.round(pc.getX(i) * 20)},${Math.round(pc.getY(i) * 20)},${Math.round(pc.getZ(i) * 20)}`)
  }
  assert.ok(plasterColors.size >= 10, `expected rich color variety across 12 houses, got ${plasterColors.size}`)
  const stats = computeFootprintStats(rect(10, 10, 12, 8))
  assert.equal(stats.area, 96)
  assert.equal(stats.cx, 16)
  assert.equal(stats.cz, 14)
})

test('buildTile enforces SpacingRegistry overlap rejection and keeps side-by-side houses intact', () => {
  const atlas = new Atlas()
  atlas.height = () => 5
  atlas.coastDistance = () => 5000
  const road = ['r', 12, 1, 'NH Road', 20, [0, 0, 120, 0]]
  // Two nearly identical overlapping anonymous houses plus one separate neighbor.
  const h1 = ['b', 3.7, rect(20, 14, 10, 9), 'house']
  const hDup = ['b', 3.7, rect(20.8, 14.4, 10, 9), 'house']
  const hNext = ['b', 3.7, rect(33, 14, 10, 9), 'house']
  const single = finish(buildTile(atlas, 0, 0, [road, h1, hNext]))
  const withDup = finish(buildTile(atlas, 0, 0, [road, h1, hDup, hNext]))
  assert.equal(
    withDup.parts.get('plaster').attributes.position.count,
    single.parts.get('plaster').attributes.position.count,
    'overlapping duplicate anonymous house must be rejected by SpacingRegistry',
  )
  assert.ok(single.parts.get('plaster').attributes.position.count > 0)
})

test('dual_tier and all house archetypes keep finite bounded Y heights at large world coordinates', () => {
  const atlas = new Atlas()
  atlas.height = () => 6
  atlas.coastDistance = () => 2000
  const ox = 63 * 1024, oz = 119 * 1024
  const houses = []
  for (let i = 0; i < 48; i++) {
    const x = ox + 40 + (i % 8) * 32
    const z = oz + 40 + Math.floor(i / 8) * 32
    const w = 11 + (i % 4) * 2
    const d = 9.5 + (i % 3) * 1.5
    houses.push(['b', i % 3 === 0 ? 6.6 : 4.1, rect(x, z, w, d), 'house'])
  }
  const chunk = finish(buildTile(atlas, 63, 119, houses))
  for (const [kind, geo] of chunk.parts) {
    const p = geo.attributes.position
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i)
      assert.ok(Number.isFinite(y) && y > -20 && y < 40, `sky-spike/bad Y=${y} in ${kind} vertex ${i}`)
    }
  }
})
