// Pure procedural road mathematics, spacing constraints, and world-gen
// validation rules for Kerala Drive. Zero Three.js or DOM dependencies so
// browser streaming, Web Workers, offline bakes, and Node tests share one
// source of truth while preserving 1:1 world scale and bridge clearances.

export type RoadClass =
 | 'trunk'
 | 'primary'
 | 'secondary'
 | 'tertiary'
 | 'unclassified'
 | 'residential'
 | 'service'
 | 'track'
 | 'path'

export interface RoadClassSpec {
 readonly id: RoadClass
 readonly priority: number
 readonly minWidth: number
 readonly defaultWidth: number
 readonly maxWidth: number
 readonly shoulderWidth: number
 readonly kerbHeight: number
 readonly drainWidth: number
 readonly frontSetback: number
 readonly sideSetback: number
 readonly propInterval: number
 readonly lampEvery: number
 readonly poleInterval: number
 readonly treeClearance: number
 readonly minCurveRadius: number
 readonly maxGrade: number
 readonly maxVerticalCurvature: number
 readonly minKCrest: number
 readonly minKSag: number
 readonly smoothingWindow: number
 readonly maxSuperelevation: number
 readonly normalCamber: number
 readonly designSpeedKmh: number
 readonly maxTaperRate: number
 readonly embankmentSlope: number
 readonly embankmentReach: number
 readonly cornerFilletRadius: number
}

// Values loosely grounded in IRC:73 / IRC:SP:84 Indian rural & urban road
// geometry adapted to Kerala's narrow towns, ghat hairpins, and monsoon runoff.
export const ROAD_CLASSES: Readonly<Record<RoadClass, RoadClassSpec>> = Object.freeze({
 trunk: {
  id: 'trunk',
  priority: 90,
  minWidth: 9.0,
  defaultWidth: 14.0,
  maxWidth: 28.0,
  shoulderWidth: 1.5,
  kerbHeight: 0.2,
  drainWidth: 1.05,
  frontSetback: 4.0,
  sideSetback: 2.0,
  propInterval: 13.0,
  lampEvery: 3,
  poleInterval: 32.0,
  treeClearance: 3.5,
  minCurveRadius: 230,
  maxGrade: 0.06,
  maxVerticalCurvature: 0.0025,
  minKCrest: 25,
  minKSag: 30,
  smoothingWindow: 24,
  maxSuperelevation: 0.07,
  normalCamber: 0.025,
  designSpeedKmh: 80,
  maxTaperRate: 0.1,
  embankmentSlope: 0.5,
  embankmentReach: 8.5,
  cornerFilletRadius: 10.5,
 },
 primary: {
  id: 'primary',
  priority: 80,
  minWidth: 7.5,
  defaultWidth: 12.0,
  maxWidth: 22.0,
  shoulderWidth: 1.25,
  kerbHeight: 0.18,
  drainWidth: 1.05,
  frontSetback: 3.5,
  sideSetback: 2.0,
  propInterval: 13.0,
  lampEvery: 3,
  poleInterval: 32.0,
  treeClearance: 3.5,
  minCurveRadius: 130,
  maxGrade: 0.065,
  maxVerticalCurvature: 0.0032,
  minKCrest: 11,
  minKSag: 14,
  smoothingWindow: 20,
  maxSuperelevation: 0.07,
  normalCamber: 0.025,
  designSpeedKmh: 65,
  maxTaperRate: 0.1,
  embankmentSlope: 0.5,
  embankmentReach: 8.0,
  cornerFilletRadius: 9.0,
 },
 secondary: {
  id: 'secondary',
  priority: 70,
  minWidth: 6.5,
  defaultWidth: 9.4,
  maxWidth: 16.0,
  shoulderWidth: 1.05,
  kerbHeight: 0.15,
  drainWidth: 1.0,
  frontSetback: 3.0,
  sideSetback: 1.8,
  propInterval: 15.0,
  lampEvery: 3,
  poleInterval: 30.0,
  treeClearance: 3.0,
  minCurveRadius: 85,
  maxGrade: 0.07,
  maxVerticalCurvature: 0.004,
  minKCrest: 6,
  minKSag: 9,
  smoothingWindow: 16,
  maxSuperelevation: 0.07,
  normalCamber: 0.025,
  designSpeedKmh: 50,
  maxTaperRate: 0.15,
  embankmentSlope: 0.55,
  embankmentReach: 7.5,
  cornerFilletRadius: 6.5,
 },
 tertiary: {
  id: 'tertiary',
  priority: 60,
  minWidth: 5.5,
  defaultWidth: 7.0,
  maxWidth: 12.0,
  shoulderWidth: 0.75,
  kerbHeight: 0.12,
  drainWidth: 0.65,
  frontSetback: 3.0,
  sideSetback: 1.5,
  propInterval: 18.0,
  lampEvery: 3,
  poleInterval: 28.0,
  treeClearance: 2.5,
  minCurveRadius: 55,
  maxGrade: 0.075,
  maxVerticalCurvature: 0.0055,
  minKCrest: 3,
  minKSag: 6,
  smoothingWindow: 12,
  maxSuperelevation: 0.05,
  normalCamber: 0.025,
  designSpeedKmh: 40,
  maxTaperRate: 0.2,
  embankmentSlope: 0.6,
  embankmentReach: 6.5,
  cornerFilletRadius: 5.5,
 },
 unclassified: {
  id: 'unclassified',
  priority: 50,
  minWidth: 4.2,
  defaultWidth: 6.4,
  maxWidth: 10.0,
  shoulderWidth: 0.52,
  kerbHeight: 0.08,
  drainWidth: 0.5,
  frontSetback: 2.0,
  sideSetback: 1.2,
  propInterval: 22.0,
  lampEvery: 3,
  poleInterval: 32.0,
  treeClearance: 2.2,
  minCurveRadius: 25,
  maxGrade: 0.095,
  maxVerticalCurvature: 0.007,
  minKCrest: 2,
  minKSag: 3,
  smoothingWindow: 10,
  maxSuperelevation: 0.04,
  normalCamber: 0.025,
  designSpeedKmh: 30,
  maxTaperRate: 0.22,
  embankmentSlope: 0.65,
  embankmentReach: 6.0,
  cornerFilletRadius: 3.5,
 },
 residential: {
  id: 'residential',
  priority: 40,
  minWidth: 3.8,
  defaultWidth: 5.2,
  maxWidth: 9.0,
  shoulderWidth: 0.52,
  kerbHeight: 0.1,
  drainWidth: 0.45,
  frontSetback: 2.0,
  sideSetback: 1.2,
  propInterval: 24.0,
  lampEvery: 3,
  poleInterval: 26.0,
  treeClearance: 2.2,
  minCurveRadius: 25,
  maxGrade: 0.09,
  maxVerticalCurvature: 0.008,
  minKCrest: 2,
  minKSag: 3,
  smoothingWindow: 10,
  maxSuperelevation: 0.025,
  normalCamber: 0.025,
  designSpeedKmh: 30,
  maxTaperRate: 0.25,
  embankmentSlope: 0.7,
  embankmentReach: 5.5,
  cornerFilletRadius: 3.5,
 },
 service: {
  id: 'service',
  priority: 30,
  minWidth: 3.2,
  defaultWidth: 4.0,
  maxWidth: 7.5,
  shoulderWidth: 0.44,
  kerbHeight: 0,
  drainWidth: 0,
  frontSetback: 1.5,
  sideSetback: 1.0,
  propInterval: 28.0,
  lampEvery: 4,
  poleInterval: 0,
  treeClearance: 2.0,
  minCurveRadius: 10,
  maxGrade: 0.1,
  maxVerticalCurvature: 0.01,
  minKCrest: 1,
  minKSag: 2,
  smoothingWindow: 8,
  maxSuperelevation: 0.02,
  normalCamber: 0.02,
  designSpeedKmh: 20,
  maxTaperRate: 0.28,
  embankmentSlope: 0.75,
  embankmentReach: 5.0,
  cornerFilletRadius: 2.5,
 },
 track: {
  id: 'track',
  priority: 20,
  minWidth: 2.5,
  defaultWidth: 3.6,
  maxWidth: 6.5,
  shoulderWidth: 0.44,
  kerbHeight: 0,
  drainWidth: 0,
  frontSetback: 1.0,
  sideSetback: 1.0,
  propInterval: 0,
  lampEvery: 0,
  poleInterval: 0,
  treeClearance: 1.7,
  minCurveRadius: 6,
  maxGrade: 0.16,
  maxVerticalCurvature: 0.012,
  minKCrest: 2,
  minKSag: 2,
  smoothingWindow: 8,
  maxSuperelevation: 0.02,
  normalCamber: 0.02,
  designSpeedKmh: 20,
  maxTaperRate: 0.3,
  embankmentSlope: 0.8,
  embankmentReach: 4.5,
  cornerFilletRadius: 2.0,
 },
 path: {
  id: 'path',
  priority: 10,
  minWidth: 1.0,
  defaultWidth: 1.8,
  maxWidth: 3.5,
  shoulderWidth: 0.25,
  kerbHeight: 0,
  drainWidth: 0,
  frontSetback: 0.55,
  sideSetback: 0.8,
  propInterval: 0,
  lampEvery: 0,
  poleInterval: 0,
  treeClearance: 1.0,
  minCurveRadius: 3,
  maxGrade: 0.22,
  maxVerticalCurvature: 0.02,
  minKCrest: 1.5,
  minKSag: 1.5,
  smoothingWindow: 6,
  maxSuperelevation: 0,
  normalCamber: 0.015,
  designSpeedKmh: 8,
  maxTaperRate: 0.35,
  embankmentSlope: 0.85,
  embankmentReach: 3.0,
  cornerFilletRadius: 1.0,
 },
})

export const ROAD_FLAGS = Object.freeze({
 main: 1,
 track: 2,
 bridge: 4,
 path: 8,
 oneWay: 16,
})

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

export function classifyRoad(width: number, flags: number, name = ''): RoadClass {
 if (flags & ROAD_FLAGS.path) return 'path'
 if (flags & ROAD_FLAGS.track) return 'track'
 const w = Number.isFinite(width) && width > 0 ? width : 0
 const label = name.toLowerCase()
 if (flags & ROAD_FLAGS.main) {
  if (w >= 13.5 || /\b(nh|national highway|bypass|expressway)\b/.test(label)) return 'trunk'
  if (w >= 10.5 || /\b(sh|state highway|mc road|highway|ring road)\b/.test(label)) return 'primary'
  return 'secondary'
 }
 if (w >= 8.0) return 'tertiary'
 if (w >= 6.0) return 'unclassified'
 if (w >= 4.2) return 'residential'
 return 'service'
}

export function getRoadSpec(widthOrClass: number | RoadClass, flags = 0, name = ''): RoadClassSpec {
 if (typeof widthOrClass === 'string') return ROAD_CLASSES[widthOrClass]
 return ROAD_CLASSES[classifyRoad(widthOrClass, flags, name)]
}

export function constrainRoadWidth(width: number, flags: number, roadClass?: RoadClass): number {
 const spec = getRoadSpec(roadClass ?? width, flags)
 if (!Number.isFinite(width) || width <= 0) return spec.defaultWidth
 return clamp(width, spec.minWidth, spec.maxWidth)
}

export function junctionPriority(width: number, flags: number, apron = false, name = ''): number {
 const spec = getRoadSpec(width, flags, name)
 return spec.priority * 10 + Math.min(99, Math.max(0, width)) - (apron ? 1000 : 0)
}

// Forward+backward slope limit so approach/bridge width transitions never
// exceed 1:5 lateral taper per side (total delta width <= 2 * maxRate * ds).
export function clampWidthTaper(
 widths: readonly number[],
 stations: readonly number[],
 maxRate = 0.2,
): number[] {
 const n = widths.length
 if (n <= 1) return widths.slice()
 const rate = Math.max(0.01, maxRate) * 2
 const out = widths.map(w => (Number.isFinite(w) && w > 0 ? w : 1))
 for (let i = 1; i < n; i++) {
  const ds = Math.abs(stations[i] - stations[i - 1])
  const limit = out[i - 1] + rate * ds
  if (out[i] > limit) out[i] = limit
 }
 for (let i = n - 2; i >= 0; i--) {
  const ds = Math.abs(stations[i + 1] - stations[i])
  const limit = out[i + 1] + rate * ds
  if (out[i] > limit) out[i] = limit
 }
 return out
}

export interface Point2D {
 x: number
 z: number
}

export interface SmoothOptions {
 pinnedIndices?: ReadonlySet<number>
 locked?: boolean
 maxRadius?: number
 minSegment?: number
 maxDeviation?: number
 sampleStep?: number
 filletFactor?: number
 alpha?: number
}

export function polylineStations(points: readonly number[]): number[] {
 const count = points.length >> 1
 const stations = new Array<number>(count)
 if (!count) return stations
 stations[0] = 0
 for (let i = 1; i < count; i++) {
  const dx = points[i * 2] - points[i * 2 - 2]
  const dz = points[i * 2 + 1] - points[i * 2 - 1]
  stations[i] = stations[i - 1] + Math.hypot(dx, dz)
 }
 return stations
}

export function polylineLength(points: readonly number[]): number {
 const s = polylineStations(points)
 return s.length ? s[s.length - 1] : 0
}

export function prunePolyline(points: readonly number[], epsilon = 0.05): number[] {
 const count = points.length >> 1
 if (count <= 2) return points.slice()
 const epsSq = epsilon * epsilon
 const dedup: number[] = [points[0], points[1]]
 for (let i = 1; i < count; i++) {
  const x = points[i * 2]
  const z = points[i * 2 + 1]
  if (!Number.isFinite(x) || !Number.isFinite(z)) continue
  const px = dedup[dedup.length - 2]
  const pz = dedup[dedup.length - 1]
  const last = i === count - 1
  if ((x - px) ** 2 + (z - pz) ** 2 > epsSq || last) {
   if (last && dedup.length >= 4 && (x - px) ** 2 + (z - pz) ** 2 <= epsSq) {
    dedup[dedup.length - 2] = x
    dedup[dedup.length - 1] = z
   } else {
    dedup.push(x, z)
   }
  }
 }
 const m = dedup.length >> 1
 if (m <= 2) return dedup
 const out: number[] = [dedup[0], dedup[1]]
 for (let i = 1; i < m - 1; i++) {
  const ax = out[out.length - 2]
  const az = out[out.length - 1]
  const bx = dedup[i * 2]
  const bz = dedup[i * 2 + 1]
  const cx = dedup[i * 2 + 2]
  const cz = dedup[i * 2 + 3]
  const abx = bx - ax
  const abz = bz - az
  const acx = cx - ax
  const acz = cz - az
  const lenAC = Math.hypot(acx, acz)
  if (lenAC < epsilon) continue
  const perp = Math.abs(abx * acz - abz * acx) / lenAC
  const dot = abx * acx + abz * acz
  // Keep vertex if it deviates from chord or reverses direction.
  if (perp > epsilon * 0.5 || dot < 0 || dot > lenAC * lenAC) out.push(bx, bz)
 }
 out.push(dedup[dedup.length - 2], dedup[dedup.length - 1])
 return out
}

export function samplePolyline(
 points: readonly number[],
 station: number,
 stations = polylineStations(points),
): { x: number; z: number; dx: number; dz: number; index: number; t: number } {
 const n = stations.length
 if (n === 0) return { x: 0, z: 0, dx: 1, dz: 0, index: 0, t: 0 }
 if (n === 1) return { x: points[0], z: points[1], dx: 1, dz: 0, index: 0, t: 0 }
 const s = clamp(station, 0, stations[n - 1])
 let lo = 0
 let hi = n - 2
 while (lo < hi) {
  const mid = (lo + hi + 1) >> 1
  if (stations[mid] <= s) lo = mid
  else hi = mid - 1
 }
 const segLen = stations[lo + 1] - stations[lo]
 const t = segLen > 1e-6 ? clamp((s - stations[lo]) / segLen, 0, 1) : 0
 const ax = points[lo * 2]
 const az = points[lo * 2 + 1]
 const bx = points[lo * 2 + 2]
 const bz = points[lo * 2 + 3]
 const len = Math.hypot(bx - ax, bz - az) || 1
 return {
  x: ax + (bx - ax) * t,
  z: az + (bz - az) * t,
  dx: (bx - ax) / len,
  dz: (bz - az) / len,
  index: lo * 2,
  t,
 }
}

// Maximum exterior turn angle (radians) at any interior vertex. Unlike Menger
// circumradius on long straight legs, turn angle immediately catches sharp kinks.
export function maxTurnAngle(points: readonly number[]): { angleRad: number; atIndex: number } {
 const n = points.length >> 1
 let best = 0
 let atIndex = -1
 for (let i = 1; i < n - 1; i++) {
  const ax = points[i * 2 - 2]
  const az = points[i * 2 - 1]
  const bx = points[i * 2]
  const bz = points[i * 2 + 1]
  const cx = points[i * 2 + 2]
  const cz = points[i * 2 + 3]
  const abx = bx - ax
  const abz = bz - az
  const bcx = cx - bx
  const bcz = cz - bz
  const l1 = Math.hypot(abx, abz)
  const l2 = Math.hypot(bcx, bcz)
  if (l1 < 1e-4 || l2 < 1e-4) continue
  const dot = clamp((abx * bcx + abz * bcz) / (l1 * l2), -1, 1)
  const turn = Math.acos(dot)
  if (turn > best) {
   best = turn
   atIndex = i
  }
 }
 return { angleRad: best, atIndex }
}

// Compute minimum horizontal curve radius across interior vertices using
// Menger curvature R = (a * b * c) / (4 * area).
export function minCornerRadius(
 points: readonly number[],
): { minRadius: number; atIndex: number; maxCurvature: number } {
 const n = points.length >> 1
 let minRadius = Infinity
 let maxCurvature = 0
 let atIndex = -1
 for (let i = 1; i < n - 1; i++) {
  const k = Math.abs(signedCurvatureAt(points, i))
  if (k > maxCurvature) {
   maxCurvature = k
   minRadius = k > 1e-9 ? 1 / k : Infinity
   atIndex = i
  }
 }
 return { minRadius, atIndex, maxCurvature }
}

export function signedCurvatureAt(points: readonly number[], index: number): number {
 const n = points.length >> 1
 if (index <= 0 || index >= n - 1) return 0
 const ax = points[index * 2 - 2]
 const az = points[index * 2 - 1]
 const bx = points[index * 2]
 const bz = points[index * 2 + 1]
 const cx = points[index * 2 + 2]
 const cz = points[index * 2 + 3]
 const abx = bx - ax
 const abz = bz - az
 const bcx = cx - bx
 const bcz = cz - bz
 const acx = cx - ax
 const acz = cz - az
 const a = Math.hypot(abx, abz)
 const b = Math.hypot(bcx, bcz)
 const c = Math.hypot(acx, acz)
 const denom = a * b * c
 if (denom < 1e-6) return 0
 // Signed twice-area of triangle (A, B, C) gives turn direction.
 const area2 = abx * acz - abz * acx
 return (2 * area2) / denom
}

// IRC:73 minimum horizontal curve radius: R_min = V^2 / (127 * (e_max + f)).
export function ircMinRadius(speedKmh: number, eMax = 0.07, f = 0.15): number {
 const v = Math.max(0, Number.isFinite(speedKmh) ? speedKmh : 0)
 return (v * v) / (127 * Math.max(0.05, eMax + f))
}

// Minimum clothoid (Euler spiral) transition length for comfort jerk C = 0.6 m/s^3.
export function clothoidTransitionLength(
 speedMs: number,
 radius: number,
 maxLength = Infinity,
): number {
 if (!Number.isFinite(radius) || radius <= 0 || !Number.isFinite(speedMs) || speedMs <= 0) return 0
 const jerkLen = (speedMs * speedMs * speedMs) / (0.6 * radius)
 const shiftLen = (2.7 * speedMs * speedMs) / radius
 return Math.min(maxLength, Math.max(jerkLen, shiftLen))
}

// Fast Fresnel polynomial point on an Euler spiral starting at origin tangent to +X.
export function clothoidPoint(
 s: number,
 radius: number,
 length: number,
): { x: number; z: number; theta: number; curvature: number } {
 if (radius <= 0 || length <= 0 || s <= 0) return { x: 0, z: 0, theta: 0, curvature: 0 }
 const arc = Math.min(s, length)
 const a2 = radius * length
 const a4 = a2 * a2
 const a6 = a4 * a2
 const arc2 = arc * arc
 const arc3 = arc2 * arc
 const arc5 = arc3 * arc2
 const arc7 = arc5 * arc2
 return {
  x: arc - arc5 / (40 * a4),
  z: arc3 / (6 * a2) - arc7 / (336 * a6),
  theta: arc2 / (2 * a2),
  curvature: arc / a2,
 }
}

// Realistic gentle banking/superelevation blended over Kerala monsoon camber.
// Uses IRC:73 equilibrium share (V/1.5 -> v^2*|k|/(g*2.25)), capped to e_max.
export function superelevationAt(
 curvature: number,
 spec: RoadClassSpec,
 designSpeedMs = spec.designSpeedKmh / 3.6,
 isGhat = false,
): { crossfall: number; bankAngleRad: number } {
 if (!Number.isFinite(curvature) || Math.abs(curvature) < 1e-6 || spec.maxSuperelevation <= 0) {
  return { crossfall: spec.normalCamber, bankAngleRad: 0 }
 }
 const g = 9.81
 const eMax = isGhat ? Math.max(spec.maxSuperelevation, 0.1) : spec.maxSuperelevation
 const raw = (designSpeedMs * designSpeedMs * Math.abs(curvature)) / (g * 2.25)
 const bank = clamp(raw, 0, eMax)
 const signed = curvature > 0 ? bank : -bank
 return { crossfall: signed, bankAngleRad: Math.atan(signed) }
}

function clampToChord(px: number, pz: number, ax: number, az: number, bx: number, bz: number, maxDev: number): Point2D {
 if (!Number.isFinite(maxDev) || maxDev <= 0) return { x: px, z: pz }
 const dx = bx - ax
 const dz = bz - az
 const lenSq = dx * dx + dz * dz
 if (lenSq < 1e-9) return { x: ax, z: az }
 const t = clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1)
 const cx = ax + dx * t
 const cz = az + dz * t
 const ox = px - cx
 const oz = pz - cz
 const dist = Math.hypot(ox, oz)
 if (dist <= maxDev) return { x: px, z: pz }
 const s = maxDev / dist
 return { x: cx + ox * s, z: cz + oz * s }
}

// Quadratic Bezier corner filleting. Endpoints and pinned junction/bridge
// indices remain bit-exact; interior corners are rounded up to `radius`
// while respecting `maxTrimFraction` and `maxDeviation`.
export function filletCorners(
 points: readonly number[],
 radius: number,
 opts: {
  pinnedIndices?: ReadonlySet<number>
  steps?: number
  maxTrimFraction?: number
  maxDeviation?: number
 } = {},
): number[] {
 const n = points.length >> 1
 if (n < 3 || !Number.isFinite(radius) || radius <= 0) return points.slice()
 const steps = Math.max(2, Math.floor(opts.steps ?? 4))
 const maxFrac = clamp(opts.maxTrimFraction ?? 0.42, 0.05, 0.48)
 const maxDev = opts.maxDeviation ?? Infinity
 const pinned = opts.pinnedIndices
 const out: number[] = [points[0], points[1]]
 for (let i = 1; i < n - 1; i++) {
  const bx = points[i * 2]
  const bz = points[i * 2 + 1]
  if (pinned?.has(i)) {
   out.push(bx, bz)
   continue
  }
  const ax = points[i * 2 - 2]
  const az = points[i * 2 - 1]
  const cx = points[i * 2 + 2]
  const cz = points[i * 2 + 3]
  const d1 = Math.hypot(bx - ax, bz - az)
  const d2 = Math.hypot(cx - bx, cz - bz)
  if (d1 < 1e-3 || d2 < 1e-3) continue
  const u1x = (ax - bx) / d1
  const u1z = (az - bz) / d1
  const u2x = (cx - bx) / d2
  const u2z = (cz - bz) / d2
  const dot = clamp(u1x * u2x + u1z * u2z, -1, 1)
  const interior = Math.acos(dot)
  const turn = Math.PI - interior
  if (turn < 0.08 || interior < 0.12) {
   out.push(bx, bz)
   continue
  }
  let trim = radius * Math.tan(turn * 0.5)
  trim = Math.min(trim, d1 * maxFrac, d2 * maxFrac)
  // Apex deviation of quadratic Bezier with control point B is
  // 0.5 * |B - midpoint(T1, T2)|. Cap trim so deviation <= maxDev.
  const cosHalf = Math.cos(interior * 0.5)
  if (Number.isFinite(maxDev) && cosHalf > 1e-4) {
   trim = Math.min(trim, (2 * maxDev) / cosHalf)
  }
  if (trim < 0.15) {
   out.push(bx, bz)
   continue
  }
  const t1x = bx + u1x * trim
  const t1z = bz + u1z * trim
  const t2x = bx + u2x * trim
  const t2z = bz + u2z * trim
  for (let s = 0; s <= steps; s++) {
   const u = s / steps
   const inv = 1 - u
   const x = inv * inv * t1x + 2 * inv * u * bx + u * u * t2x
   const z = inv * inv * t1z + 2 * inv * u * bz + u * u * t2z
   if (Math.hypot(x - out[out.length - 2], z - out[out.length - 1]) > 0.01) out.push(x, z)
  }
 }
 const lx = points[points.length - 2]
 const lz = points[points.length - 1]
 if (Math.hypot(lx - out[out.length - 2], lz - out[out.length - 1]) > 1e-6) out.push(lx, lz)
 else {
  out[out.length - 2] = lx
  out[out.length - 1] = lz
 }
 return out
}

function catmullRomPoint(
 p0: Point2D,
 p1: Point2D,
 p2: Point2D,
 p3: Point2D,
 u: number,
 alpha: number,
): Point2D {
 const tj = (ti: number, a: Point2D, b: Point2D) => {
  const d = Math.hypot(b.x - a.x, b.z - a.z)
  return ti + Math.pow(Math.max(d, 1e-4), alpha)
 }
 const t0 = 0
 const t1 = tj(t0, p0, p1)
 const t2 = tj(t1, p1, p2)
 const t3 = tj(t2, p2, p3)
 const t = t1 + (t2 - t1) * u
 const lerpP = (a: Point2D, b: Point2D, ta: number, tb: number): Point2D => {
  const denom = tb - ta
  if (Math.abs(denom) < 1e-6) return { x: a.x, z: a.z }
  const w1 = (tb - t) / denom
  const w2 = (t - ta) / denom
  return { x: a.x * w1 + b.x * w2, z: a.z * w1 + b.z * w2 }
 }
 const a1 = lerpP(p0, p1, t0, t1)
 const a2 = lerpP(p1, p2, t1, t2)
 const a3 = lerpP(p2, p3, t2, t3)
 const b1 = lerpP(a1, a2, t0, t2)
 const b2 = lerpP(a2, a3, t1, t3)
 return lerpP(b1, b2, t1, t2)
}

// Centripetal Catmull-Rom smoothing (alpha=0.5 prevents loops and cusps).
// Splits at pinnedIndices so every junction node and bridge end stays exact.
export function catmullRomResample(points: readonly number[], opts: SmoothOptions = {}): number[] {
 const n = points.length >> 1
 if (opts.locked || n < 3) return points.slice()
 const alpha = opts.alpha ?? 0.5
 const sampleStep = Math.max(0.5, opts.sampleStep ?? 4.0)
 const maxDev = opts.maxDeviation ?? 1.25
 const pinned = opts.pinnedIndices
 const splits = [0]
 for (let i = 1; i < n - 1; i++) if (pinned?.has(i)) splits.push(i)
 splits.push(n - 1)
 const out: number[] = [points[0], points[1]]
 const pt = (i: number): Point2D => ({ x: points[i * 2], z: points[i * 2 + 1] })
 for (let s = 0; s < splits.length - 1; s++) {
  const lo = splits[s]
  const hi = splits[s + 1]
  if (hi - lo < 2) {
   out.push(points[hi * 2], points[hi * 2 + 1])
   continue
  }
  for (let i = lo; i < hi; i++) {
   const p1 = pt(i)
   const p2 = pt(i + 1)
   const p0 = i > lo ? pt(i - 1) : { x: 2 * p1.x - p2.x, z: 2 * p1.z - p2.z }
   const p3 = i + 1 < hi ? pt(i + 2) : { x: 2 * p2.x - p1.x, z: 2 * p2.z - p1.z }
   const segLen = Math.hypot(p2.x - p1.x, p2.z - p1.z)
   const turn =
    Math.abs(
     (p2.x - p1.x) * (p3.z - p2.z) - (p2.z - p1.z) * (p3.x - p2.x),
    ) +
    Math.abs(
     (p1.x - p0.x) * (p2.z - p1.z) - (p1.z - p0.z) * (p2.x - p1.x),
    )
   if (turn < 1e-3 || segLen < 1.5) {
    out.push(p2.x, p2.z)
    continue
   }
   const subdiv = clamp(Math.ceil(segLen / sampleStep), 2, 12)
   for (let k = 1; k < subdiv; k++) {
    const raw = catmullRomPoint(p0, p1, p2, p3, k / subdiv, alpha)
    const bounded = clampToChord(raw.x, raw.z, p1.x, p1.z, p2.x, p2.z, maxDev)
    if (Math.hypot(bounded.x - out[out.length - 2], bounded.z - out[out.length - 1]) > 0.05) {
     out.push(bounded.x, bounded.z)
    }
   }
   out.push(p2.x, p2.z)
  }
 }
 return out
}

export function resampleArcLength(
 points: readonly number[],
 step: number,
 pinnedIndices?: ReadonlySet<number>,
): number[] {
 const n = points.length >> 1
 if (n < 2 || !Number.isFinite(step) || step <= 0) return points.slice()
 const splits = [0]
 for (let i = 1; i < n - 1; i++) if (pinnedIndices?.has(i)) splits.push(i)
 splits.push(n - 1)
 const out: number[] = [points[0], points[1]]
 for (let s = 0; s < splits.length - 1; s++) {
  const slice = points.slice(splits[s] * 2, (splits[s + 1] + 1) * 2)
  const stations = polylineStations(slice)
  const total = stations[stations.length - 1]
  if (total < 1e-4) continue
  const segs = Math.max(1, Math.round(total / step))
  for (let k = 1; k < segs; k++) {
   const p = samplePolyline(slice, (total * k) / segs, stations)
   out.push(p.x, p.z)
  }
  out.push(slice[slice.length - 2], slice[slice.length - 1])
 }
 return out
}

export function smoothRoadPlan(
 points: readonly number[],
 spec: RoadClassSpec,
 opts: SmoothOptions = {},
): number[] {
 if (opts.locked) return points.slice()
 const pruned = prunePolyline(points, opts.minSegment ?? 0.08)
 if ((pruned.length >> 1) < 3) return pruned
 const maxDeviation = opts.maxDeviation ?? Math.min(1.1, spec.shoulderWidth * 0.75 + 0.35)
 return catmullRomResample(pruned, {
  ...opts,
  maxDeviation,
  sampleStep: opts.sampleStep ?? Math.max(2.5, spec.smoothingWindow * 0.35),
  alpha: opts.alpha ?? 0.5,
 })
}

export interface GradeOptions {
 lockedIndices?: ReadonlySet<number>
 locked?: boolean
 maxGrade?: number
 maxVerticalCurvature?: number
 smoothingWindow?: number
 maxDeltaY?: number
}

// Parabolic / weighted moving-average vertical smoothing with bounded max slope
// and max vertical curvature (delta-grade / m). Locked indices (bridge ends,
// junction pins) keep their exact original heights.
export function smoothRoadGrades(
 heights: readonly number[],
 stations: readonly number[],
 spec: RoadClassSpec,
 opts: GradeOptions = {},
): number[] {
 const n = heights.length
 if (n <= 1 || opts.locked || stations.length !== n) return heights.slice()
 const maxGrade = opts.maxGrade ?? spec.maxGrade
 const maxK = opts.maxVerticalCurvature ?? spec.maxVerticalCurvature
 const win = Math.max(2, opts.smoothingWindow ?? spec.smoothingWindow)
 const maxDeltaY = opts.maxDeltaY ?? 1.8
 const locked = (i: number) => i === 0 || i === n - 1 || !!opts.lockedIndices?.has(i)
 const base = heights.map(h => (Number.isFinite(h) ? h : 0))
 let cur = base.slice()

 // 1) Triangular arc-length weighted smoothing pass (keeps endpoints/locked fixed).
 const smoothed = cur.slice()
 for (let i = 0; i < n; i++) {
  if (locked(i)) continue
  let sum = 0
  let weight = 0
  const si = stations[i]
  for (let j = 0; j < n; j++) {
   const d = Math.abs(stations[j] - si)
   if (d >= win) continue
   const w = 1 - d / win
   sum += cur[j] * w
   weight += w
  }
  if (weight > 0) smoothed[i] = clamp(sum / weight, base[i] - maxDeltaY, base[i] + maxDeltaY)
 }
 cur = smoothed

 // 2) Iterative slope & vertical-curvature relaxation.
 for (let iter = 0; iter < 10; iter++) {
  let changed = false
  // Clamp longitudinal grade forward and backward.
  for (let i = 1; i < n; i++) {
   if (locked(i)) continue
   const ds = Math.abs(stations[i] - stations[i - 1])
   if (ds < 1e-4) continue
   const lim = maxGrade * ds
   const lo = Math.max(cur[i - 1] - lim, base[i] - maxDeltaY)
   const hi = Math.min(cur[i - 1] + lim, base[i] + maxDeltaY)
   const clamped = clamp(cur[i], lo, hi)
   if (Math.abs(clamped - cur[i]) > 1e-5) {
    cur[i] = clamped
    changed = true
   }
  }
  for (let i = n - 2; i >= 0; i--) {
   if (locked(i)) continue
   const ds = Math.abs(stations[i + 1] - stations[i])
   if (ds < 1e-4) continue
   const lim = maxGrade * ds
   const lo = Math.max(cur[i + 1] - lim, base[i] - maxDeltaY)
   const hi = Math.min(cur[i + 1] + lim, base[i] + maxDeltaY)
   const clamped = clamp(cur[i], lo, hi)
   if (Math.abs(clamped - cur[i]) > 1e-5) {
    cur[i] = clamped
    changed = true
   }
  }
  // Relax vertical curvature |g_next - g_prev| / ds_mid <= maxK.
  for (let i = 1; i < n - 1; i++) {
   if (locked(i)) continue
   const ds0 = stations[i] - stations[i - 1]
   const ds1 = stations[i + 1] - stations[i]
   if (ds0 < 1e-3 || ds1 < 1e-3) continue
   const g0 = (cur[i] - cur[i - 1]) / ds0
   const g1 = (cur[i + 1] - cur[i]) / ds1
   const dsMid = 0.5 * (ds0 + ds1)
   const curv = Math.abs(g1 - g0) / dsMid
   if (curv > maxK) {
    const target = (cur[i - 1] * ds1 + cur[i + 1] * ds0) / (ds0 + ds1)
    const blend = Math.min(0.65, (curv - maxK) / curv)
    const next = clamp(cur[i] + (target - cur[i]) * blend, base[i] - maxDeltaY, base[i] + maxDeltaY)
    if (Math.abs(next - cur[i]) > 1e-5) {
     cur[i] = next
     changed = true
    }
   }
  }
  if (!changed) break
 }
 return cur
}

export function computeSegmentTangents(
 heights: readonly number[],
 stations: readonly number[],
 maxGrade = Infinity,
): number[] {
 const n = heights.length
 const m = new Array<number>(n).fill(0)
 if (n < 2) return m
 const secant = new Array<number>(n - 1)
 for (let i = 0; i < n - 1; i++) {
  const ds = stations[i + 1] - stations[i]
  secant[i] = Math.abs(ds) > 1e-6 ? clamp((heights[i + 1] - heights[i]) / ds, -maxGrade, maxGrade) : 0
 }
 m[0] = secant[0]
 m[n - 1] = secant[n - 2]
 for (let i = 1; i < n - 1; i++) {
  // Fritsch-Carlson harmonic monotonicity guard prevents artificial humps.
  if (secant[i - 1] * secant[i] <= 0) m[i] = 0
  else m[i] = clamp(0.5 * (secant[i - 1] + secant[i]), -maxGrade, maxGrade)
 }
 return m
}

export function evalHermiteGrade(
 y0: number,
 y1: number,
 g0: number,
 g1: number,
 length: number,
 t: number,
): number {
 const u = clamp(t, 0, 1)
 const u2 = u * u
 const u3 = u2 * u
 return (
  (2 * u3 - 3 * u2 + 1) * y0 +
  (u3 - 2 * u2 + u) * g0 * length +
  (-2 * u3 + 3 * u2) * y1 +
  (u3 - u2) * g1 * length
 )
}

// Minimum parabolic vertical curve length L = K * |A| where A is grade change in %.
export function verticalCurveLength(g1: number, g2: number, kValue: number): number {
 return Math.max(0, Math.abs(g2 - g1) * 100 * Math.max(0, kValue))
}

// IRC:SP:23 summit stopping-sight-distance parabolic vertical curve length (H=1.2m, h=0.15m).
// `gradeDiffPct` is algebraic grade difference in percent (e.g. 4 for 4%).
export function summitVerticalCurveLength(gradeDiffPct: number, sightDistanceM: number): number {
 const n = Math.max(0, Math.abs(gradeDiffPct)) / 100
 const s = Math.max(0, sightDistanceM)
 return (n * s * s) / 4.4
}

// IRC:SP:23 valley headlight-sight-distance parabolic vertical curve length.
// `gradeDiffPct` is algebraic grade difference in percent (e.g. 4 for 4%).
export function valleyVerticalCurveLength(gradeDiffPct: number, sightDistanceM: number): number {
 const n = Math.max(0, Math.abs(gradeDiffPct)) / 100
 const s = Math.max(0, sightDistanceM)
 return (n * s * s) / (1.5 + 0.035 * s)
}

// Bridson's fast Poisson-disc sampler (cell = r / sqrt(2), k = 30 attempts) for
// deterministic tree, bush, boulder, and infill spacing without clumping.
export function poissonDiscSample(
 minX: number,
 minZ: number,
 width: number,
 height: number,
 minRadius: number,
 rng: () => number,
 k = 30,
): Point2D[] {
 if (width <= 0 || height <= 0 || !Number.isFinite(minRadius) || minRadius <= 0) return []
 const cellSize = minRadius / Math.SQRT2
 const cols = Math.max(1, Math.ceil(width / cellSize))
 const rows = Math.max(1, Math.ceil(height / cellSize))
 const grid = new Int32Array(cols * rows).fill(-1)
 const samples: Point2D[] = []
 const active: number[] = []
 const rSq = minRadius * minRadius

 const place = (x: number, z: number) => {
  const idx = samples.length
  samples.push({ x, z })
  active.push(idx)
  const gx = Math.min(cols - 1, Math.max(0, Math.floor((x - minX) / cellSize)))
  const gz = Math.min(rows - 1, Math.max(0, Math.floor((z - minZ) / cellSize)))
  grid[gz * cols + gx] = idx
 }

 place(minX + rng() * width, minZ + rng() * height)
 while (active.length) {
  const pick = Math.floor(rng() * active.length)
  const center = samples[active[pick]]
  let found = false
  for (let a = 0; a < k; a++) {
   const angle = rng() * Math.PI * 2
   const dist = minRadius * (1 + rng())
   const nx = center.x + Math.cos(angle) * dist
   const nz = center.z + Math.sin(angle) * dist
   if (nx < minX || nx >= minX + width || nz < minZ || nz >= minZ + height) continue
   const gx = Math.floor((nx - minX) / cellSize)
   const gz = Math.floor((nz - minZ) / cellSize)
   let ok = true
   for (let dz = -2; dz <= 2 && ok; dz++) {
    const rz = gz + dz
    if (rz < 0 || rz >= rows) continue
    for (let dx = -2; dx <= 2; dx++) {
     const rx = gx + dx
     if (rx < 0 || rx >= cols) continue
     const id = grid[rz * cols + rx]
     if (id === -1) continue
     const other = samples[id]
     const ox = nx - other.x
     const oz = nz - other.z
     if (ox * ox + oz * oz < rSq) {
      ok = false
      break
     }
    }
   }
   if (ok) {
    place(nx, nz)
    found = true
    break
   }
  }
  if (!found) {
   active[pick] = active[active.length - 1]
   active.pop()
  }
 }
 return samples
}

// C2-continuous quintic Hermite ease for road embankment cuts and fills.
// Returns 1 at innerEdge (road crest/lip) and 0 at outerEdge (natural DEM toe).
export function smoothEmbankmentFactor(edge: number, innerEdge: number, outerEdge: number): number {
 if (outerEdge <= innerEdge) return edge <= innerEdge ? 1 : 0
 const t = clamp((outerEdge - edge) / (outerEdge - innerEdge), 0, 1)
 return t * t * t * (t * (t * 6 - 15) + 10)
}

export type SpacingCategory =
 | 'building'
 | 'lamp'
 | 'pole'
 | 'planter'
 | 'tree'
 | 'palm'
 | 'bush'
 | 'sign'
 | 'shelter'

export interface Placement {
 x: number
 z: number
 radius: number
 kind: SpacingCategory
 id?: number
}

// Extra minimum surface-to-surface gap (metres) beyond radiusA + radiusB.
const PAIR_GAP: Partial<Record<SpacingCategory, Partial<Record<SpacingCategory, number>>>> = {
 building: { building: 1.2, tree: 1.5, palm: 1.2, bush: 0.4, lamp: 1.0, pole: 1.0, planter: 0.6, sign: 0.8, shelter: 2.0 },
 lamp: { lamp: 12.0, pole: 4.5, planter: 4.0, tree: 3.2, palm: 3.0, sign: 3.0, shelter: 3.0 },
 pole: { pole: 18.0, planter: 3.0, tree: 3.0, palm: 2.8, sign: 2.5, shelter: 3.0 },
 planter: { planter: 6.0, tree: 2.0, palm: 1.5, sign: 2.0, shelter: 2.5 },
 tree: { tree: 2.2, palm: 1.8, bush: 0.4, sign: 2.0, shelter: 2.5 },
 palm: { palm: 1.6, bush: 0.3, sign: 1.8, shelter: 2.2 },
 bush: { bush: 0.15, sign: 0.6, shelter: 1.0 },
 sign: { sign: 6.0, shelter: 2.0 },
 shelter: { shelter: 6.0 },
}

export function minimumPairGap(a: SpacingCategory, b: SpacingCategory): number {
 return PAIR_GAP[a]?.[b] ?? PAIR_GAP[b]?.[a] ?? 0.5
}

// Deterministic spatial-hash spacing & non-overlap registry. Handles negative
// world coordinates safely with O(1) amortized local neighborhood checks.
export class SpacingRegistry {
 private readonly cellSize: number
 private readonly bins = new Map<string, Placement[]>()
 private count = 0

 constructor(cellSize = 16) {
  this.cellSize = Math.max(2, cellSize)
 }

 get size(): number {
  return this.count
 }

 clear(): void {
  this.bins.clear()
  this.count = 0
 }

 private key(cx: number, cz: number): string {
  return `${cx},${cz}`
 }

 canPlace(
  x: number,
  z: number,
  radius: number,
  kind: SpacingCategory,
  minGapOverride?: (other: Placement) => number,
 ): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(radius) || radius < 0) return false
  // Search radius must cover the largest possible extra pair gap.
  const search = radius + 24
  const cs = this.cellSize
  const x0 = Math.floor((x - search) / cs)
  const x1 = Math.floor((x + search) / cs)
  const z0 = Math.floor((z - search) / cs)
  const z1 = Math.floor((z + search) / cs)
  for (let cx = x0; cx <= x1; cx++) {
   for (let cz = z0; cz <= z1; cz++) {
    const bucket = this.bins.get(this.key(cx, cz))
    if (!bucket) continue
    for (let i = 0; i < bucket.length; i++) {
     const o = bucket[i]
     const gap = minGapOverride ? minGapOverride(o) : minimumPairGap(kind, o.kind)
     const need = radius + o.radius + gap
     const dx = x - o.x
     const dz = z - o.z
     if (dx * dx + dz * dz < need * need) return false
    }
   }
  }
  return true
 }

 insert(
  x: number,
  z: number,
  radius: number,
  kind: SpacingCategory,
  id?: number,
  minGapOverride?: (other: Placement) => number,
 ): boolean {
  if (!this.canPlace(x, z, radius, kind, minGapOverride)) return false
  this.forceInsert(x, z, radius, kind, id)
  return true
 }

 forceInsert(x: number, z: number, radius: number, kind: SpacingCategory, id?: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(radius) || radius < 0) return
  const item: Placement = id === undefined ? { x, z, radius, kind } : { x, z, radius, kind, id }
  const k = this.key(Math.floor(x / this.cellSize), Math.floor(z / this.cellSize))
  let bucket = this.bins.get(k)
  if (!bucket) {
   bucket = []
   this.bins.set(k, bucket)
  }
  bucket.push(item)
  this.count++
 }

 queryRadius(x: number, z: number, radius: number, kind?: SpacingCategory): Placement[] {
  const out: Placement[] = []
  if (!Number.isFinite(x) || !Number.isFinite(z) || radius < 0) return out
  const cs = this.cellSize
  const x0 = Math.floor((x - radius) / cs)
  const x1 = Math.floor((x + radius) / cs)
  const z0 = Math.floor((z - radius) / cs)
  const z1 = Math.floor((z + radius) / cs)
  const rSq = radius * radius
  for (let cx = x0; cx <= x1; cx++) {
   for (let cz = z0; cz <= z1; cz++) {
    const bucket = this.bins.get(this.key(cx, cz))
    if (!bucket) continue
    for (let i = 0; i < bucket.length; i++) {
     const o = bucket[i]
     if (kind && o.kind !== kind) continue
     const dx = o.x - x
     const dz = o.z - z
     if (dx * dx + dz * dz <= rSq) out.push(o)
    }
   }
  }
  return out
 }
}

export function buildingSetback(roadWidthM: number, flags: number, isCommercial = false): number {
 const spec = getRoadSpec(roadWidthM, flags)
 // Commercial shopfronts in Kerala towns sit tighter to the pavement than
 // detached residential lots, while still keeping awning/pedestrian space.
 if (isCommercial) return Math.max(1.55, spec.shoulderWidth + 0.5)
 return spec.frontSetback
}

export function treeRoadClearance(
 kind: 'tree' | 'palm' | 'bush',
 roadClass: RoadClass | number,
 flags = 0,
): number {
 const spec = getRoadSpec(roadClass, flags)
 if (kind === 'bush') return Math.max(1.1, spec.treeClearance * 0.55)
 if (kind === 'palm') return Math.max(1.85, spec.treeClearance * 0.85)
 return spec.treeClearance
}

export function computeLampOffset(roadWidthM: number, flags: number, side: -1 | 1): number {
 const spec = getRoadSpec(roadWidthM, flags)
 const verge = Math.max(1.9, spec.shoulderWidth + spec.drainWidth + 0.35)
 return side * (roadWidthM * 0.5 + verge)
}

export function distributeAlongArcLength(
 stations: readonly number[],
 interval: number,
 phaseOffset = 0,
): number[] {
 if (stations.length < 2 || !Number.isFinite(interval) || interval <= 0) return []
 const total = stations[stations.length - 1]
 if (total <= 0) return []
 const out: number[] = []
 const first = Math.ceil((phaseOffset + 1e-6) / interval) * interval - phaseOffset
 for (let s = first < 0 ? first + interval : first; s < total; s += interval) out.push(s)
 return out
}

// Continuous arc-length prop stationing across segment joins so lamps, poles,
// and planters keep an even global rhythm even across 128 m tile boundaries.
export function generatePropStations(
 startStation: number,
 length: number,
 interval: number,
 phaseOffset = 0,
): { station: number; local: number; seq: number }[] {
 if (!Number.isFinite(interval) || interval <= 0 || length <= 0) return []
 const out: { station: number; local: number; seq: number }[] = []
 const shifted = startStation + phaseOffset
 const firstSeq = Math.ceil((shifted + 1e-6) / interval)
 for (let seq = firstSeq; ; seq++) {
  const station = seq * interval - phaseOffset
  const local = station - startStation
  if (local >= length) break
  if (local >= 0) out.push({ station, local, seq })
 }
 return out
}

export function clampRoadMargin(
 edgeDistance: number,
 desiredOffset: number,
 minEdgeClearance: number,
): number {
 if (!Number.isFinite(edgeDistance)) return desiredOffset
 if (edgeDistance >= minEdgeClearance) return desiredOffset
 return desiredOffset + (minEdgeClearance - edgeDistance)
}

export interface WorldIssue {
 severity: 'error' | 'warn'
 code: string
 message: string
 x?: number
 z?: number
}

export function validateRoad(road: {
 width: number
 flags: number
 points: readonly number[]
 heights?: readonly number[]
 name?: string
 id?: number
}): WorldIssue[] {
 const issues: WorldIssue[] = []
 const spec = getRoadSpec(road.width, road.flags, road.name)
 if (!Number.isFinite(road.width) || road.width <= 0) {
  issues.push({ severity: 'error', code: 'width-invalid', message: `Non-positive or non-finite width: ${road.width}` })
 }
 if (road.points.length < 4 || road.points.length % 2 !== 0) {
  issues.push({ severity: 'error', code: 'geometry-invalid', message: 'Road requires at least 2 finite (x, z) points' })
  return issues
 }
 for (let i = 0; i < road.points.length; i += 2) {
  if (!Number.isFinite(road.points[i]) || !Number.isFinite(road.points[i + 1])) {
   issues.push({ severity: 'error', code: 'coord-nonfinite', message: `Non-finite vertex at index ${i >> 1}` })
   return issues
  }
 }
 const n = road.points.length >> 1
 const stations = polylineStations(road.points)
 for (let i = 1; i < n; i++) {
  if (stations[i] - stations[i - 1] < 1e-4) {
   issues.push({
    severity: 'warn',
    code: 'zero-segment',
    message: `Degenerate zero-length segment at vertex ${i}`,
    x: road.points[i * 2],
    z: road.points[i * 2 + 1],
   })
  }
 }
 if (!(road.flags & ROAD_FLAGS.bridge)) {
  const { minRadius, atIndex } = minCornerRadius(road.points)
  const turn = maxTurnAngle(road.points)
  if (turn.atIndex >= 0 && turn.angleRad > (spec.priority >= 70 ? 0.65 : 1.05)) {
   issues.push({
    severity: 'warn',
    code: 'sharp-corner',
    message: `Turn ${(turn.angleRad * 180 / Math.PI).toFixed(1)}° at vertex ${turn.atIndex} is unfilleted for ${spec.id}`,
    x: road.points[turn.atIndex * 2],
    z: road.points[turn.atIndex * 2 + 1],
   })
  } else if (atIndex >= 0 && minRadius < spec.minCurveRadius) {
   issues.push({
    severity: 'warn',
    code: 'curve-too-tight',
    message: `Radius ${minRadius.toFixed(1)}m below ${spec.id} min ${spec.minCurveRadius}m`,
    x: road.points[atIndex * 2],
    z: road.points[atIndex * 2 + 1],
   })
  }
 }
 if (road.heights) {
  if (road.heights.length !== n) {
   issues.push({ severity: 'error', code: 'height-count-mismatch', message: 'Heights length must match vertex count' })
   return issues
  }
  for (let i = 0; i < n; i++) {
   if (!Number.isFinite(road.heights[i])) {
    issues.push({
     severity: 'error',
     code: 'height-nonfinite',
     message: `Non-finite height at vertex ${i}`,
     x: road.points[i * 2],
     z: road.points[i * 2 + 1],
    })
    return issues
   }
  }
  for (let i = 1; i < n; i++) {
   const ds = stations[i] - stations[i - 1]
   if (ds < 0.05) continue
   const grade = Math.abs(road.heights[i] - road.heights[i - 1]) / ds
   if (grade > spec.maxGrade * 1.05) {
    issues.push({
     severity: 'warn',
     code: 'grade-too-steep',
     message: `Grade ${(grade * 100).toFixed(1)}% exceeds ${spec.id} max ${(spec.maxGrade * 100).toFixed(1)}%`,
     x: road.points[i * 2],
     z: road.points[i * 2 + 1],
    })
   }
  }
  for (let i = 1; i < n - 1; i++) {
   const ds0 = stations[i] - stations[i - 1]
   const ds1 = stations[i + 1] - stations[i]
   if (ds0 < 0.5 || ds1 < 0.5) continue
   const g0 = (road.heights[i] - road.heights[i - 1]) / ds0
   const g1 = (road.heights[i + 1] - road.heights[i]) / ds1
   const curv = Math.abs(g1 - g0) / (0.5 * (ds0 + ds1))
   if (curv > spec.maxVerticalCurvature * 1.15) {
    issues.push({
     severity: 'warn',
     code: 'vertical-kink',
     message: `Vertical curvature ${curv.toFixed(4)}/m exceeds ${spec.id} max ${spec.maxVerticalCurvature}/m`,
     x: road.points[i * 2],
     z: road.points[i * 2 + 1],
    })
   }
  }
 }
 return issues
}

export function validateSpacing(items: readonly Placement[]): WorldIssue[] {
 const issues: WorldIssue[] = []
 const reg = new SpacingRegistry(16)
 for (const item of items) {
  if (!reg.canPlace(item.x, item.z, item.radius, item.kind)) {
   issues.push({
    severity: 'warn',
    code: 'spacing-overlap',
    message: `${item.kind} violates clearance near (${item.x.toFixed(1)}, ${item.z.toFixed(1)})`,
    x: item.x,
    z: item.z,
   })
  }
  reg.forceInsert(item.x, item.z, item.radius, item.kind, item.id)
 }
 return issues
}

export function validateLotClearance(
 footprint: readonly number[],
 roadEdgeDistance: number,
 roadWidthM: number,
 flags: number,
 isCommercial = false,
): WorldIssue[] {
 const issues: WorldIssue[] = []
 const n = footprint.length >> 1
 if (n < 3 || footprint.length % 2 !== 0) {
  issues.push({ severity: 'error', code: 'lot-invalid', message: 'Footprint must have at least 3 vertices' })
  return issues
 }
 let area2 = 0
 for (let i = 0, j = n - 1; i < n; j = i++) {
  const x1 = footprint[j * 2]
  const z1 = footprint[j * 2 + 1]
  const x2 = footprint[i * 2]
  const z2 = footprint[i * 2 + 1]
  if (!Number.isFinite(x2) || !Number.isFinite(z2)) {
   issues.push({ severity: 'error', code: 'lot-nonfinite', message: 'Footprint contains non-finite coordinate' })
   return issues
  }
  area2 += x1 * z2 - x2 * z1
 }
 const area = Math.abs(area2) * 0.5
 if (area < 6) {
  issues.push({ severity: 'warn', code: 'lot-too-small', message: `Footprint area ${area.toFixed(1)}m² below 6m²` })
 }
 const minSetback = buildingSetback(roadWidthM, flags, isCommercial)
 if (Number.isFinite(roadEdgeDistance) && roadEdgeDistance < minSetback) {
  issues.push({
   severity: 'warn',
   code: 'setback-violation',
   message: `Setback ${roadEdgeDistance.toFixed(2)}m below required ${minSetback.toFixed(2)}m`,
   x: footprint[0],
   z: footprint[1],
  })
 }
 return issues
}
