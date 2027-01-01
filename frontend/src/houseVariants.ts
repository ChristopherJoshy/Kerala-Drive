// Deterministic Kerala residential & streetfront architectural randomization.
// Every house is seeded strictly from its world-space footprint centroid and
// area (never from chunk-local offsets or vertex rotation order), so streaming
// and floating-origin shifts always produce identical geometry and palettes.

export type HouseArchetype =
  | 'mangalore_gable'
  | 'hipped_bungalow'
  | 'nalukettu_heritage'
  | 'tropical_modern'
  | 'family_duplex'
  | 'coastal_pastel'
  | 'hillside_gable'
  | 'shop_house'
  | 'courtyard_terrace'

export type RoofForm =
  | 'gabled'
  | 'hipped'
  | 'flat_parapet'
  | 'split_level'
  | 'skillion'
  | 'dual_tier'

export type RoofMaterial = 'clay_tile' | 'metal_sheet' | 'concrete'

export type WindowStyle =
  | 'shuttered_wood'
  | 'sliding_glass'
  | 'louvered'
  | 'arched'
  | 'ribbon_modern'

export type ChajjaStyle =
  | 'sloped_slab'
  | 'flat_modern'
  | 'bracketed_tile'
  | 'deep_box'
  | 'none'

export type ColumnStyle = 'round' | 'square' | 'tapered' | 'paired'

export type DoorStyle =
  | 'double_teak'
  | 'arched_panel'
  | 'modern_flush'
  | 'glass_entry'

export type BalconyStyle =
  | 'glass'
  | 'wrought_iron'
  | 'concrete_slotted'
  | 'wood_rail'
  | 'none'

export type PilasterStyle = 'pilaster' | 'quoins' | 'accent_band'

export type ShopAwningStyle =
  | 'striped'
  | 'solid_slope'
  | 'cantilever_flat'
  | 'tiled_hood'

export type CompoundWallStyle = 'laterite' | 'plaster_cap' | 'brick'

export interface KeralaPalette {
  id: string
  name: string
  wall: number
  accent: number
  trim: number
  plinth: number
  shutter: number
  railing: number
  roof: number
  canopy: number
  region: 'any' | 'coastal' | 'highland' | 'heritage' | 'modern'
}

export interface HouseContext {
  ring: number[]
  holes?: number[][]
  area: number
  floors: number
  height: number
  elevation: number
  urban: boolean
  coastal: boolean
  shop: boolean
  tower: boolean
  useTag?: string
  explicitRoofShape?: string
  explicitRoofMaterial?: string
  explicitWallMaterial?: string
  explicitWallColour?: boolean
  explicitRoofColour?: boolean
  observedRoofClass?: number // 0 none, 1 red/tile, 2 white, 3 grey, 4 blue/sheet
  district?: string
  avoidPaletteId?: string
  avoidArchetype?: HouseArchetype
}

export interface RoofSpec {
  form: RoofForm
  material: RoofMaterial
  pitchRatio: number
  overhang: number
  ridgeAcross: boolean
  hasBargeboard: boolean
  hasAtticVent: boolean
  parapetHeight: number
  hasParapetCoping: boolean
  hasPergola: boolean
  pergolaSlats: number
  hasWaterTank: boolean
  waterTankColor: number
  waterTankOffset: [number, number]
  hasSolarHeater: boolean
  hasStairTower: boolean
  hasDishAntenna: boolean
  hasChimneyOrVent: boolean
  hasDormer: boolean
}

export interface FacadeSpec {
  bayTargetWidth: number
  windowAspect: number
  windowStyle: WindowStyle
  sillRatio: number
  headRatio: number
  chajjaStyle: ChajjaStyle
  chajjaDepth: number
  hasCornerPilasters: boolean
  pilasterStyle: PilasterStyle
  hasStringcourse: boolean
  hasAccentPanel: boolean
  hasPorchSitout: boolean
  columnStyle: ColumnStyle
  porchDepth: number
  porchSteps: number
  doorStyle: DoorStyle
  balconyStyle: BalconyStyle
  balconyDepth: number
  hasSideWindows: boolean
  hasFlowerBox: boolean
  shopAwningStyle: ShopAwningStyle
  wallWeathering: number
  plinthWeathering: number
}

export interface SiteHint {
  compoundWallHint: boolean
  compoundWallHeight: number
  compoundWallStyle: CompoundWallStyle
  minSetbackM: number
  minNeighborGapM: number
}

export interface HouseVariant {
  seed: number
  archetype: HouseArchetype
  palette: KeralaPalette
  wallHex: number
  accentHex: number
  trimHex: number
  plinthHex: number
  shutterHex: number
  railingHex: number
  roofHex: number
  canopyHex: number
  plinthHeight: number
  roof: RoofSpec
  facade: FacadeSpec
  site: SiteHint
}

export const ALL_ARCHETYPES: readonly HouseArchetype[] = [
  'mangalore_gable',
  'hipped_bungalow',
  'nalukettu_heritage',
  'tropical_modern',
  'family_duplex',
  'coastal_pastel',
  'hillside_gable',
  'shop_house',
  'courtyard_terrace',
] as const

// 24 authentic, muted Kerala architectural palettes. No neon or garish primaries.
export const KERALA_PALETTES: readonly KeralaPalette[] = [
  { id: 'lime_teak', name: 'Warm Limewash & Teak', wall: 0xf4ecda, accent: 0xdfd0b4, trim: 0xfaf5ea, plinth: 0xb28068, shutter: 0x8a5b40, railing: 0x5c4b42, roof: 0xa6543d, canopy: 0x8e4c38, region: 'heritage' },
  { id: 'ochre_rosewood', name: 'Travancore Ochre & Rosewood', wall: 0xe6c78c, accent: 0xc99f5e, trim: 0xf7eedb, plinth: 0xa8765c, shutter: 0x7d5040, railing: 0x584640, roof: 0x994c38, canopy: 0x854434, region: 'heritage' },
  { id: 'sand_laterite', name: 'Sandstone Cream & Laterite', wall: 0xe9dfc9, accent: 0xcbb89d, trim: 0xf6f1e4, plinth: 0xba7c60, shutter: 0x8c5f44, railing: 0x615247, roof: 0xa4523a, canopy: 0x94503a, region: 'heritage' },
  { id: 'ivory_oxide', name: 'Ivory Plaster & Red Oxide', wall: 0xf2efe4, accent: 0xdfd8c7, trim: 0xfaf8f2, plinth: 0xa86452, shutter: 0x865746, railing: 0x55585c, roof: 0xaa5540, canopy: 0x904839, region: 'any' },
  { id: 'terracotta_cream', name: 'Muted Terracotta & Cream', wall: 0xd99e82, accent: 0xbc7c60, trim: 0xf5ecdc, plinth: 0xa47868, shutter: 0x7d5544, railing: 0x5c4e48, roof: 0x994f3b, canopy: 0x844736, region: 'coastal' },
  { id: 'coastal_mint', name: 'Alappuzha Mint & White', wall: 0xbdd6ca, accent: 0x93b6a6, trim: 0xf2f4ee, plinth: 0x918c82, shutter: 0x4b7d74, railing: 0x4f615e, roof: 0xa4543e, canopy: 0x427b70, region: 'coastal' },
  { id: 'fortkochi_sky', name: 'Fort Kochi Mist Blue', wall: 0xc4d4dc, accent: 0x95aebc, trim: 0xf4f3ed, plinth: 0x8f9498, shutter: 0x4a6f88, railing: 0x505c64, roof: 0x9e5440, canopy: 0x46708c, region: 'coastal' },
  { id: 'coastal_peach', name: 'Malabar Peach Stucco', wall: 0xe9c9b2, accent: 0xd2a488, trim: 0xf8f2e8, plinth: 0xad8472, shutter: 0x875f4c, railing: 0x5e504a, roof: 0xa85942, canopy: 0x915742, region: 'coastal' },
  { id: 'seafoam_slate', name: 'Varkala Seafoam & Slate', wall: 0xcad9d4, accent: 0x9bb5ae, trim: 0xf5f5ef, plinth: 0x8c9290, shutter: 0x507076, railing: 0x505c5e, roof: 0x6f8089, canopy: 0x527b80, region: 'coastal' },
  { id: 'pastel_butter', name: 'Warm Butter Yellow', wall: 0xebd9a6, accent: 0xd5bb7d, trim: 0xf8f4e8, plinth: 0x9e8872, shutter: 0x7a6048, railing: 0x595148, roof: 0xa2583f, canopy: 0x8f6040, region: 'coastal' },
  { id: 'dusty_rose', name: 'Dusty Rose Limewash', wall: 0xdfbec0, accent: 0xc4989c, trim: 0xf6f0ed, plinth: 0x9e7d7b, shutter: 0x7c5858, railing: 0x5d5052, roof: 0x9a5544, canopy: 0x865154, region: 'coastal' },
  { id: 'sage_granite', name: 'Monsoon Sage & Granite', wall: 0xc9d0be, accent: 0xa2ac93, trim: 0xf2f0e6, plinth: 0x909288, shutter: 0x61725a, railing: 0x52584e, roof: 0x8e5d48, canopy: 0x5e7556, region: 'any' },
  { id: 'modern_chalk', name: 'Tropical Chalk & Charcoal', wall: 0xebe8e1, accent: 0x747b80, trim: 0xf6f4ef, plinth: 0x858582, shutter: 0x555b60, railing: 0x52595e, roof: 0x94928d, canopy: 0x61676c, region: 'modern' },
  { id: 'modern_warmgrey', name: 'Warm Grey & Teak Louver', wall: 0xd2cec4, accent: 0x928b80, trim: 0xf2eee5, plinth: 0x858078, shutter: 0x8f6548, railing: 0x54585c, roof: 0x8d8c86, canopy: 0x845e43, region: 'modern' },
  { id: 'modern_coffee', name: 'Alabaster & Espresso', wall: 0xf0ebe2, accent: 0x856d5c, trim: 0xf8f5ef, plinth: 0x867469, shutter: 0x765a49, railing: 0x564e4a, roof: 0x908880, canopy: 0x765a49, region: 'modern' },
  { id: 'modern_taupe', name: 'Stone Taupe & Cedar', wall: 0xcfc4b6, accent: 0x9d8874, trim: 0xf5f0e7, plinth: 0x898077, shutter: 0x916748, railing: 0x58524d, roof: 0x928b84, canopy: 0x84644b, region: 'modern' },
  { id: 'modern_olive', name: 'Putty White & Olive Slate', wall: 0xe6e3d8, accent: 0x828b75, trim: 0xf6f4ee, plinth: 0x84897e, shutter: 0x5e6754, railing: 0x525750, roof: 0x909088, canopy: 0x6a7360, region: 'modern' },
  { id: 'modern_terracotta', name: 'Concrete White & Brick Accent', wall: 0xebe6dc, accent: 0xb06a50, trim: 0xf7f4ee, plinth: 0x8b8078, shutter: 0x785648, railing: 0x555759, roof: 0x97938c, canopy: 0x995a45, region: 'modern' },
  { id: 'munnar_mist', name: 'Munnar Mist & Slate Roof', wall: 0xe6e8e4, accent: 0xb7c2be, trim: 0xf5f6f2, plinth: 0x8d928c, shutter: 0x5a7073, railing: 0x525e60, roof: 0x697882, canopy: 0x556f72, region: 'highland' },
  { id: 'highland_pine', name: 'Wayanad Cream & Forest Tin', wall: 0xede7d5, accent: 0xb9ba9f, trim: 0xf7f4ea, plinth: 0x908b7e, shutter: 0x55755d, railing: 0x4f5e53, roof: 0x577e62, canopy: 0x4e7558, region: 'highland' },
  { id: 'idukki_oxide', name: 'Idukki Stone & Oxide Sheet', wall: 0xded9ce, accent: 0xb4a595, trim: 0xf3eee4, plinth: 0x8e847b, shutter: 0x82544a, railing: 0x5d534e, roof: 0x945245, canopy: 0x824a3e, region: 'highland' },
  { id: 'hill_cobalt', name: 'Estate White & Muted Blue Sheet', wall: 0xeaeae2, accent: 0xb8c4cc, trim: 0xf7f7f2, plinth: 0x8e9296, shutter: 0x547188, railing: 0x505e6a, roof: 0x63849b, canopy: 0x557489, region: 'highland' },
  { id: 'pepper_clay', name: 'Kottayam Clay & Ochre Trim', wall: 0xe3d6c1, accent: 0xb8966e, trim: 0xf4eee0, plinth: 0xa47c66, shutter: 0x805c44, railing: 0x5c5048, roof: 0xa4543c, canopy: 0x884c38, region: 'any' },
  { id: 'shop_slate_teal', name: 'Bazaar Cream & Deep Teal', wall: 0xede7d8, accent: 0x3b7b7a, trim: 0xf8f4ea, plinth: 0x8a857b, shutter: 0x3d7070, railing: 0x4e5c5c, roof: 0x948e84, canopy: 0x357472, region: 'any' },
] as const

const WATER_TANK_COLORS = [0x2a2d30, 0xd8dce0, 0x37668a] as const
const SHOP_CANOPY_COLORS = [0x215b60, 0x8e3d31, 0x2a4f6e, 0xa86f2d, 0x39624c, 0x71424c] as const

// Fast deterministic PRNG (Mulberry32) so results are identical across runtimes.
function makeRng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hashInt(h: number, v: number): number {
  let x = (h ^ (v | 0)) >>> 0
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d) >>> 0
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b) >>> 0
  return (x ^ (x >>> 16)) >>> 0
}

export interface FootprintStats {
  cx: number
  cz: number
  area: number
  perimeter: number
  width: number
  depth: number
}

export function computeFootprintStats(ring: number[], holes?: number[][]): FootprintStats {
  const n = Math.floor(ring.length / 2)
  if (n < 3) return { cx: ring[0] ?? 0, cz: ring[1] ?? 0, area: 0, perimeter: 0, width: 0, depth: 0 }
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  let signed = 0, cx = 0, cz = 0, perimeter = 0
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const ax = ring[i * 2], az = ring[i * 2 + 1]
    const bx = ring[j * 2], bz = ring[j * 2 + 1]
    if (ax < minX) minX = ax
    if (ax > maxX) maxX = ax
    if (az < minZ) minZ = az
    if (az > maxZ) maxZ = az
    const cross = ax * bz - bx * az
    signed += cross
    cx += (ax + bx) * cross
    cz += (az + bz) * cross
    perimeter += Math.hypot(bx - ax, bz - az)
  }
  const outerArea = Math.abs(signed) * 0.5
  let holeArea = 0
  if (holes) {
    for (const h of holes) {
      const m = Math.floor(h.length / 2)
      let hs = 0
      for (let i = 0; i < m; i++) {
        const j = (i + 1) % m
        hs += h[i * 2] * h[j * 2 + 1] - h[j * 2] * h[i * 2 + 1]
      }
      holeArea += Math.abs(hs) * 0.5
    }
  }
  if (Math.abs(signed) > 1e-4) {
    cx /= 3 * signed
    cz /= 3 * signed
  } else {
    cx = (minX + maxX) * 0.5
    cz = (minZ + maxZ) * 0.5
  }
  return {
    cx,
    cz,
    area: Math.max(0, outerArea - holeArea),
    perimeter,
    width: Math.max(0, maxX - minX),
    depth: Math.max(0, maxZ - minZ),
  }
}

// Canonical hash independent of ring start vertex and floating-origin shift.
export function canonicalHouseSeed(ring: number[], holes?: number[][]): number {
  const stats = computeFootprintStats(ring, holes)
  const qx = Math.round(stats.cx * 2)
  const qz = Math.round(stats.cz * 2)
  const qa = Math.round(stats.area)
  const qn = Math.floor(ring.length / 2)
  let h = 0x9e3779b9
  h = hashInt(h, qx)
  h = hashInt(h, qz)
  h = hashInt(h, qa)
  h = hashInt(h, qn)
  return h >>> 0
}

export function scaleHexLuminance(hex: number, factor: number): number {
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
  const r = clampByte(((hex >> 16) & 255) * factor)
  const g = clampByte(((hex >> 8) & 255) * factor)
  const b = clampByte((hex & 255) * factor)
  return (r << 16) | (g << 8) | b
}

export function rgbSaturation(hex: number): number {
  const r = ((hex >> 16) & 255) / 255
  const g = ((hex >> 8) & 255) / 255
  const b = (hex & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  return max <= 0.001 ? 0 : (max - min) / max
}

export function isColorMutedKerala(hex: number): boolean {
  return rgbSaturation(hex) <= 0.62
}

function weightedPick<T>(rng: () => number, items: [T, number][]): T {
  let total = 0
  for (const [, w] of items) total += Math.max(0, w)
  let target = rng() * (total || 1)
  for (const [value, w] of items) {
    if (w <= 0) continue
    target -= w
    if (target <= 0) return value
  }
  return items[items.length - 1][0]
}

function pickArchetype(rng: () => number, ctx: HouseContext): HouseArchetype {
  if (ctx.shop) return 'shop_house'
  const highland = ctx.elevation > 320 || /munnar|idukki|wayanad/i.test(ctx.district ?? '')
  const coastal = ctx.coastal || /alappuzha|kochi|ernakulam|kozhikode|kannur|kasaragod|kollam/i.test(ctx.district ?? '')
  const large = ctx.area >= 130
  const twoPlus = ctx.floors >= 2 || ctx.height >= 5.6
  const modernBias = ctx.urban ? 1.55 : 0.72
  const traditionalBias = ctx.urban ? 0.65 : 1.45

  // Keep explicit OSM roof shapes compatible with the chosen archetype.
  const flatForced = ctx.explicitRoofShape === 'flat'
  const pitchForced = ctx.explicitRoofShape === 'gabled' || ctx.explicitRoofShape === 'hipped' || ctx.explicitRoofShape === 'pyramidal'

  const weights: [HouseArchetype, number][] = [
    ['mangalore_gable', flatForced ? 0 : 2.3 * traditionalBias * (twoPlus ? 0.65 : 1.25)],
    ['hipped_bungalow', flatForced ? 0 : 1.8 * (large ? 1.35 : 0.85) * (ctx.urban ? 0.9 : 1.2)],
    ['nalukettu_heritage', flatForced ? 0 : (large ? 1.35 : 0.55) * traditionalBias * (twoPlus ? 0.7 : 1.3)],
    ['tropical_modern', pitchForced ? 0 : 1.9 * modernBias * (twoPlus ? 1.2 : 0.9)],
    ['family_duplex', pitchForced ? 0 : (twoPlus ? 2.5 : 0.65) * (ctx.urban ? 1.35 : 0.95)],
    ['coastal_pastel', flatForced ? 0 : (coastal ? 2.1 : 0.75) * (twoPlus ? 0.75 : 1.2)],
    ['hillside_gable', flatForced ? 0 : (highland ? 3.2 : 0.45) * (twoPlus ? 0.8 : 1.2)],
    ['courtyard_terrace', pitchForced ? 0 : (large || twoPlus ? 1.45 : 0.75) * modernBias],
  ]

  // Softly downweight immediate neighbor archetype to prevent identical runs.
  if (ctx.avoidArchetype) {
    for (const pair of weights) {
      if (pair[0] === ctx.avoidArchetype) pair[1] *= 0.25
    }
  }
  const positive = weights.filter(([, w]) => w > 0)
  return positive.length ? weightedPick(rng, positive) : (flatForced ? 'tropical_modern' : 'mangalore_gable')
}

function pickPalette(rng: () => number, archetype: HouseArchetype, ctx: HouseContext): KeralaPalette {
  const prefer: KeralaPalette['region'] =
    archetype === 'hillside_gable' ? 'highland'
      : archetype === 'coastal_pastel' ? 'coastal'
      : archetype === 'tropical_modern' || archetype === 'courtyard_terrace' ? 'modern'
      : archetype === 'nalukettu_heritage' || archetype === 'mangalore_gable' ? 'heritage'
      : 'any'

  const items: [KeralaPalette, number][] = KERALA_PALETTES.map(p => {
    let w = p.region === 'any' ? 1.0 : p.region === prefer ? 3.1 : 0.45
    if (archetype === 'shop_house' && p.id === 'shop_slate_teal') w = 3.5
    if (archetype === 'family_duplex' && (p.region === 'modern' || p.region === 'any')) w = 2.0
    if (ctx.coastal && p.region === 'coastal') w *= 1.45
    if (ctx.elevation > 320 && p.region === 'highland') w *= 1.8
    if (ctx.avoidPaletteId && p.id === ctx.avoidPaletteId) w *= 0.12
    return [p, w]
  })
  return weightedPick(rng, items)
}

function pickRoofForm(rng: () => number, archetype: HouseArchetype, ctx: HouseContext): RoofForm {
  const explicit = ctx.explicitRoofShape
  if (explicit === 'flat') return 'flat_parapet'
  if (explicit === 'gabled') return 'gabled'
  if (explicit === 'hipped' || explicit === 'pyramidal') return 'hipped'
  if (explicit === 'skillion') return 'skillion'
  if (ctx.tower) return 'flat_parapet'

  switch (archetype) {
    case 'mangalore_gable': return rng() < 0.78 ? 'gabled' : 'dual_tier'
    case 'hipped_bungalow': return rng() < 0.85 ? 'hipped' : 'dual_tier'
    case 'nalukettu_heritage': return ctx.area >= 95 && rng() < 0.62 ? 'dual_tier' : (rng() < 0.55 ? 'hipped' : 'gabled')
    case 'hillside_gable': return rng() < 0.82 ? 'gabled' : 'skillion'
    case 'coastal_pastel': return weightedPick(rng, [['hipped', 0.45], ['gabled', 0.42], ['flat_parapet', 0.13]])
    case 'tropical_modern': return weightedPick(rng, [['flat_parapet', 0.62], ['split_level', 0.24], ['skillion', 0.14]])
    case 'courtyard_terrace': return weightedPick(rng, [['split_level', 0.5], ['flat_parapet', 0.35], ['skillion', 0.15]])
    case 'family_duplex': return weightedPick(rng, [['flat_parapet', 0.58], ['split_level', 0.25], ['hipped', 0.17]])
    case 'shop_house': return weightedPick(rng, [['flat_parapet', 0.74], ['split_level', 0.18], ['gabled', 0.08]])
  }
}

function pickRoofMaterial(rng: () => number, form: RoofForm, archetype: HouseArchetype, ctx: HouseContext): RoofMaterial {
  const mat = ctx.explicitRoofMaterial ?? ''
  if (/metal|sheet|alumin|steel|iron/i.test(mat) || ctx.observedRoofClass === 4) return 'metal_sheet'
  if (/tile|ഓട്/i.test(mat) || ctx.observedRoofClass === 1) return 'clay_tile'
  if (/concrete|cement/i.test(mat) || ctx.observedRoofClass === 2 || ctx.observedRoofClass === 3) return 'concrete'

  if (form === 'flat_parapet' || form === 'split_level') return 'concrete'
  if (archetype === 'hillside_gable') return rng() < 0.8 ? 'metal_sheet' : 'clay_tile'
  if (archetype === 'nalukettu_heritage' || archetype === 'mangalore_gable') return 'clay_tile'
  if (archetype === 'tropical_modern' || archetype === 'courtyard_terrace') {
    return form === 'skillion' ? (rng() < 0.6 ? 'metal_sheet' : 'concrete') : 'concrete'
  }
  return rng() < (ctx.urban ? 0.28 : 0.14) ? 'metal_sheet' : 'clay_tile'
}

export function selectHouseVariant(ctx: HouseContext): HouseVariant {
  const seed = canonicalHouseSeed(ctx.ring, ctx.holes)
  const rng = makeRng(seed)

  const archetype = pickArchetype(rng, ctx)
  const palette = pickPalette(rng, archetype, ctx)
  const form = pickRoofForm(rng, archetype, ctx)
  const roofMat = pickRoofMaterial(rng, form, archetype, ctx)
  const pitched = form === 'gabled' || form === 'hipped' || form === 'dual_tier' || form === 'skillion'
  const flatLike = form === 'flat_parapet' || form === 'split_level'

  const wallWeathering = 0.96 + rng() * 0.09
  const plinthWeathering = 0.94 + rng() * 0.14
  const roofJitter = 0.94 + rng() * 0.14

  const wallHex = scaleHexLuminance(palette.wall, wallWeathering)
  const accentHex = scaleHexLuminance(palette.accent, 0.96 + rng() * 0.10)
  const trimHex = scaleHexLuminance(palette.trim, 0.97 + rng() * 0.05)
  const plinthHex = scaleHexLuminance(palette.plinth, plinthWeathering)
  const shutterHex = palette.shutter
  const railingHex = palette.railing

  let roofHex = scaleHexLuminance(palette.roof, roofJitter)
  if (roofMat === 'clay_tile' && palette.region === 'modern') {
    const clays = [0xa8553d, 0x9c4e38, 0xb05f44, 0x8d523d]
    roofHex = scaleHexLuminance(clays[Math.floor(rng() * clays.length)], roofJitter)
  } else if (roofMat === 'metal_sheet' && palette.region !== 'highland') {
    const sheets = [0x668499, 0x627a72, 0x995344, 0x7a858d, 0x597e62]
    roofHex = scaleHexLuminance(sheets[Math.floor(rng() * sheets.length)], 0.95 + rng() * 0.10)
  }

  const canopyHex = archetype === 'shop_house'
    ? SHOP_CANOPY_COLORS[Math.floor(rng() * SHOP_CANOPY_COLORS.length)]
    : palette.canopy

  const plinthHeight =
    archetype === 'hillside_gable' ? 0.62 + rng() * 0.32
      : archetype === 'nalukettu_heritage' || archetype === 'mangalore_gable' ? 0.45 + rng() * 0.35
      : archetype === 'hipped_bungalow' ? 0.38 + rng() * 0.28
      : archetype === 'shop_house' ? 0.20 + rng() * 0.16
      : 0.34 + rng() * 0.26

  const pitchRatio =
    form === 'skillion' ? 0.13 + rng() * 0.08
      : archetype === 'hillside_gable' ? 0.34 + rng() * 0.14
      : archetype === 'nalukettu_heritage' ? 0.30 + rng() * 0.10
      : archetype === 'mangalore_gable' ? 0.29 + rng() * 0.10
      : 0.22 + rng() * 0.10

  const overhang =
    !pitched ? 0.45 + rng() * 0.28
      : archetype === 'nalukettu_heritage' ? 0.90 + rng() * 0.35
      : archetype === 'mangalore_gable' || archetype === 'hipped_bungalow' ? 0.72 + rng() * 0.42
      : archetype === 'hillside_gable' ? 0.60 + rng() * 0.32
      : 0.50 + rng() * 0.30

  const waterTankProb = flatLike ? 0.72 : 0.18
  const solarProb = flatLike ? (ctx.urban ? 0.42 : 0.30) : 0.08
  const stairTowerProb = flatLike && ctx.floors >= 2 ? 0.68 : (flatLike && ctx.area >= 90 ? 0.32 : 0)
  const pergolaProb = (archetype === 'tropical_modern' || archetype === 'courtyard_terrace') ? 0.68 : (flatLike ? 0.28 : 0)
  const dormerProb = pitched && form !== 'skillion' && ctx.area >= 115 && (archetype === 'mangalore_gable' || archetype === 'hipped_bungalow' || archetype === 'hillside_gable') ? 0.34 : 0

  const roof: RoofSpec = {
    form,
    material: roofMat,
    pitchRatio,
    overhang,
    ridgeAcross: rng() < 0.22,
    hasBargeboard: pitched && form !== 'hipped' && rng() < 0.85,
    hasAtticVent: (form === 'gabled' || form === 'dual_tier') && rng() < 0.75,
    parapetHeight: flatLike ? (archetype === 'tropical_modern' || archetype === 'courtyard_terrace' ? 0.62 + rng() * 0.34 : 0.48 + rng() * 0.34) : 0,
    hasParapetCoping: flatLike && rng() < 0.88,
    hasPergola: rng() < pergolaProb,
    pergolaSlats: 4 + Math.floor(rng() * 5),
    hasWaterTank: !ctx.explicitRoofColour && rng() < waterTankProb,
    waterTankColor: WATER_TANK_COLORS[Math.floor(rng() * WATER_TANK_COLORS.length)],
    waterTankOffset: [0.22 + rng() * 0.56, 0.22 + rng() * 0.56],
    hasSolarHeater: !ctx.explicitRoofColour && rng() < solarProb,
    hasStairTower: !ctx.explicitRoofColour && rng() < stairTowerProb,
    hasDishAntenna: !ctx.explicitRoofColour && rng() < (flatLike ? 0.36 : 0.16),
    hasChimneyOrVent: pitched && roofMat === 'clay_tile' && rng() < 0.22,
    hasDormer: rng() < dormerProb,
  }

  const windowStyle: WindowStyle =
    archetype === 'tropical_modern' || archetype === 'courtyard_terrace'
      ? weightedPick(rng, [['ribbon_modern', 0.46], ['sliding_glass', 0.42], ['louvered', 0.12]])
      : archetype === 'mangalore_gable' || archetype === 'nalukettu_heritage'
      ? weightedPick(rng, [['shuttered_wood', 0.55], ['louvered', 0.32], ['arched', 0.13]])
      : archetype === 'coastal_pastel'
      ? weightedPick(rng, [['arched', 0.45], ['shuttered_wood', 0.35], ['louvered', 0.20]])
      : archetype === 'hillside_gable'
      ? weightedPick(rng, [['shuttered_wood', 0.58], ['sliding_glass', 0.28], ['louvered', 0.14]])
      : weightedPick(rng, [['sliding_glass', 0.45], ['shuttered_wood', 0.26], ['louvered', 0.16], ['arched', 0.13]])

  const chajjaStyle: ChajjaStyle =
    archetype === 'tropical_modern' || archetype === 'courtyard_terrace'
      ? weightedPick(rng, [['flat_modern', 0.45], ['deep_box', 0.40], ['none', 0.15]])
      : pitched && roofMat === 'clay_tile'
      ? weightedPick(rng, [['bracketed_tile', 0.45], ['sloped_slab', 0.35], ['none', 0.20]])
      : weightedPick(rng, [['sloped_slab', 0.42], ['flat_modern', 0.28], ['deep_box', 0.18], ['none', 0.12]])

  const columnStyle: ColumnStyle =
    archetype === 'nalukettu_heritage' || archetype === 'hipped_bungalow'
      ? weightedPick(rng, [['tapered', 0.40], ['round', 0.35], ['paired', 0.15], ['square', 0.10]])
      : archetype === 'tropical_modern' || archetype === 'courtyard_terrace'
      ? weightedPick(rng, [['square', 0.72], ['paired', 0.28]])
      : weightedPick(rng, [['round', 0.34], ['square', 0.34], ['tapered', 0.20], ['paired', 0.12]])

  const doorStyle: DoorStyle =
    archetype === 'tropical_modern' || archetype === 'courtyard_terrace'
      ? (rng() < 0.55 ? 'modern_flush' : 'glass_entry')
      : archetype === 'coastal_pastel' && rng() < 0.48 ? 'arched_panel'
      : archetype === 'family_duplex' && rng() < 0.35 ? 'glass_entry'
      : rng() < 0.8 ? 'double_teak' : 'modern_flush'

  const balconyStyle: BalconyStyle =
    ctx.floors < 2 ? 'none'
      : archetype === 'tropical_modern' || archetype === 'courtyard_terrace'
      ? weightedPick(rng, [['glass', 0.56], ['concrete_slotted', 0.24], ['wrought_iron', 0.20]])
      : archetype === 'family_duplex'
      ? weightedPick(rng, [['glass', 0.35], ['wrought_iron', 0.32], ['concrete_slotted', 0.21], ['wood_rail', 0.12]])
      : archetype === 'shop_house'
      ? weightedPick(rng, [['wrought_iron', 0.46], ['concrete_slotted', 0.36], ['glass', 0.18]])
      : weightedPick(rng, [['wood_rail', 0.38], ['wrought_iron', 0.36], ['concrete_slotted', 0.26]])

  const pilasterStyle: PilasterStyle =
    archetype === 'coastal_pastel' || archetype === 'hipped_bungalow'
      ? (rng() < 0.52 ? 'quoins' : 'pilaster')
      : archetype === 'tropical_modern' || archetype === 'courtyard_terrace'
      ? (rng() < 0.68 ? 'accent_band' : 'pilaster')
      : 'pilaster'

  const facade: FacadeSpec = {
    bayTargetWidth: 3.1 + rng() * 2.5,
    windowAspect: 0.72 + rng() * 0.68,
    windowStyle,
    sillRatio: 0.24 + rng() * 0.12,
    headRatio: 0.74 + rng() * 0.10,
    chajjaStyle,
    chajjaDepth: 0.34 + rng() * 0.44,
    hasCornerPilasters: rng() < (archetype === 'tropical_modern' ? 0.55 : 0.78),
    pilasterStyle,
    hasStringcourse: ctx.floors >= 2 ? rng() < 0.88 : rng() < 0.45,
    hasAccentPanel: (archetype === 'tropical_modern' || archetype === 'courtyard_terrace' || archetype === 'family_duplex') && rng() < 0.72,
    hasPorchSitout: !ctx.shop && !ctx.tower && rng() < (ctx.urban ? 0.64 : 0.88),
    columnStyle,
    porchDepth: 1.12 + rng() * 0.78,
    porchSteps: Math.max(1, Math.min(4, Math.round(plinthHeight / 0.17))),
    doorStyle,
    balconyStyle,
    balconyDepth: 0.58 + rng() * 0.44,
    hasSideWindows: rng() < 0.82,
    hasFlowerBox: rng() < (ctx.shop ? 0.18 : 0.34),
    shopAwningStyle: weightedPick(rng, [['striped', 0.35], ['solid_slope', 0.28], ['cantilever_flat', 0.24], ['tiled_hood', 0.13]]),
    wallWeathering,
    plinthWeathering,
  }

  const compoundWallHint =
    !ctx.shop && !ctx.tower && !ctx.holes?.length &&
    (archetype === 'nalukettu_heritage' || archetype === 'hipped_bungalow' ||
      archetype === 'mangalore_gable' || archetype === 'family_duplex' ||
      archetype === 'tropical_modern' || archetype === 'courtyard_terrace') &&
    rng() < (ctx.urban ? 0.55 : 0.68)

  const site: SiteHint = {
    compoundWallHint,
    compoundWallHeight: 1.0 + rng() * 0.45,
    compoundWallStyle:
      archetype === 'mangalore_gable' || archetype === 'nalukettu_heritage'
        ? (rng() < 0.62 ? 'laterite' : 'plaster_cap')
        : archetype === 'hillside_gable' ? 'laterite'
        : weightedPick(rng, [['plaster_cap', 0.55], ['brick', 0.25], ['laterite', 0.20]]),
    minSetbackM: ctx.shop ? 1.5 : ctx.tower ? 3.5 : ctx.urban ? 2.0 : 2.8,
    minNeighborGapM: ctx.shop ? 0.4 : ctx.tower ? 3.0 : 1.8,
  }

  return {
    seed,
    archetype,
    palette,
    wallHex,
    accentHex,
    trimHex,
    plinthHex,
    shutterHex,
    railingHex,
    roofHex,
    canopyHex,
    plinthHeight,
    roof,
    facade,
    site,
  }
}

export function describeVariantDiversity(variants: readonly HouseVariant[]) {
  const archetypes = new Set<string>()
  const palettes = new Set<string>()
  const roofForms = new Set<string>()
  const windowStyles = new Set<string>()
  const chajjaStyles = new Set<string>()
  const columnStyles = new Set<string>()
  const balconyStyles = new Set<string>()
  let waterTanks = 0
  let solarHeaters = 0
  let stairTowers = 0
  let pergolas = 0
  let dormers = 0
  let antennas = 0
  let compoundWalls = 0

  for (const v of variants) {
    archetypes.add(v.archetype)
    palettes.add(v.palette.id)
    roofForms.add(v.roof.form)
    windowStyles.add(v.facade.windowStyle)
    chajjaStyles.add(v.facade.chajjaStyle)
    columnStyles.add(v.facade.columnStyle)
    balconyStyles.add(v.facade.balconyStyle)
    if (v.roof.hasWaterTank) waterTanks++
    if (v.roof.hasSolarHeater) solarHeaters++
    if (v.roof.hasStairTower) stairTowers++
    if (v.roof.hasPergola) pergolas++
    if (v.roof.hasDormer) dormers++
    if (v.roof.hasDishAntenna) antennas++
    if (v.site.compoundWallHint) compoundWalls++
  }

  return {
    archetypes,
    palettes,
    roofForms,
    windowStyles,
    chajjaStyles,
    columnStyles,
    balconyStyles,
    rooftopFeatures: { waterTanks, solarHeaters, stairTowers, pergolas, dormers, antennas },
    compoundWalls,
  }
}
