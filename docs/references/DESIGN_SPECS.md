# Kerala Drive — Engineering Design & Reference Specification

> Scope: Authoritative implementation constants, formulas, color palettes, architectural archetypes, road math, arcade NFS vehicle physics, and WebGPU/WebGL2 PBR rendering parameters for Kerala Drive (`frontend/src/`).  
> Coordinate & unit convention: right-handed metres (`+Y` up, 1:1 OSM scale), speeds in `m/s` (display `km/h = m/s * 3.6`), angles in radians (degrees shown in parentheses).  
> Mandatory rule from `agents.md`: **every physical surface must use textured PBR** (sRGB albedo/emissive; linear normal/AO/roughness/metallic; OpenGL `+Y` tangent normals; packed ARM `R=AO, G=Roughness, B=Metalness`; wet dielectrics stay `metalness = 0.0`; geometry foliage, no sprites).

---

## 1. Authentic Kerala Residential & Street Architecture (`@housing`)

All dimensions derive from Kerala vernacular carpentry (*Thachu Shastra*), monsoon-adapted construction, KMBR/KPBR practice, and verified reference photos in [`images/`](images/) (see [`INDEX.md`](INDEX.md)). **Explicit OSM mapped heights, roof shapes, wall/roof colors, multipolygon courtyards, and `landmarkFronts.ts` overrides always take precedence over procedural defaults.**

### 1.1 Core Vernacular & Contemporary Dimensions

| Element | Standard Range | Default / Target | Notes |
| --- | --- | --- | --- |
| Traditional Mangalore-tile roof pitch | `40° – 45°` (up to `50°` heavy rain) | `42°` (`rise/run = 0.90`) | Steep runoff for monsoon |
| Hipped villa / coastal cottage pitch | `28° – 36°` | `32°` (`rise/run = 0.625`) | 4-way hip, softer silhouette |
| Hillside / Munnar metal/slate gable | `35° – 48°` | `40°` (`rise/run = 0.84`) | Sheds mist & highland rain |
| Contemporary flat-roof parapet height | `0.75 – 1.15 m` | `0.90 m` + `0.08 m` coping | Hides tanks/solar heaters |
| Eave overhang depth (traditional) | `0.90 – 1.50 m` | `1.15 m` | Protects plaster walls & veranda |
| Eave overhang depth (modern slab) | `0.60 – 1.20 m` | `0.85 m` | Cantilevered concrete soffit |
| Plinth height (*adithara*) | `0.45 – 0.90 m` | `0.60 m` (`0.90 m` hillside) | Dressed granite or laterite base |
| Veranda / sit-out (*poomukham*) depth | `1.20 – 1.85 m` | `1.50 m` | With pillars (`0.18–0.28 m`) & *charupadi* seating (`0.45 m` high) |
| Chajja sunshade projection | `0.45 – 0.75 m` | `0.60 m` (`0.08–0.12 m` thick) | Horizontal or sloped `20°–25°` eyebrow over openings |
| Ground floor storey height | `3.00 – 3.45 m` | `3.20 m` | Matches existing `3.2 m`/level convention |
| Upper floor storey height | `2.85 – 3.20 m` | `3.00 m` | Add `0.15 m` stringcourse band |
| Window sill / head height | `0.85–1.0 m` / `2.1–2.2 m` | Width `0.9–1.5 m` (bay `2.4–3.4 m`) | Recessed `0.14–0.22 m` dark frame |
| Shop-house ground floor height | `3.30 – 4.00 m` | `3.60 m` | Rolling shutters `2.4–3.0 m` wide |
| Shop-house awning clearance | `2.10 – 2.50 m` above walk | `2.35 m`, proj `1.10–1.60 m` | Never clip road carriageway |
| Mangalore interlocking tile module | `0.40 × 0.25 m` (alt `0.38 × 0.23 m`) | UV repeat ~`2.5 × 4.0` tiles/m | Ridge cap radius `0.11 m` |
| Laterite block (*chenkaallu*) | `0.30–0.40 × 0.15–0.20 × 0.20 m` | Course height `0.22 m` incl mortar | Warm porous ironstone |
| Compound wall (solid base / total) | Base `0.9 m`, total `1.4 – 1.8 m` | `1.55 m` (pier `0.35 × 0.35 m` @ `3–4 m`) | Front wall: solid + grill/slat top |
| Gates (pedestrian / 1-car / 2-car) | `0.9–1.2 m` / `3.0–3.6 m` / `4.3–5.5 m` | `3.4 m` single, `4.6 m` double | Inward swing or sliding only |
| Nalukettu courtyard (*nadumuttam*) | `2.4×2.4 m` to `4.9×4.9 m`+ | Sunk `0.15–0.30 m` | Preserve OSM multipolygon openings |

### 1.2 Rooftop Props (Sintex Water Tanks & Solar Heaters)

Place inset at least `0.6 m` from parapet edge; omit on steep pitched roofs except on flat service pads.

| Prop | Variant | Diameter / Footprint | Height / Tilt | Color (sRGB Hex) |
| --- | --- | --- | --- | --- |
| Water tank (500 L) | Vertical ribbed cylinder | `Ø 0.91 m` | `0.96 m` | `#1F2429` (black), `#D9DEE2` (white), `#2A6496` (blue) |
| Water tank (1,000 L) | Vertical ribbed cylinder | `Ø 1.10 m` | `1.23 m` | Same (`roughness 0.42–0.52`, `metalness 0`) |
| Water tank (1,500–2,000 L) | Duplex/commercial | `Ø 1.35 m` | `1.27 – 1.60 m` | Same |
| Solar water heater (100 LPD) | Flat plate + drum | `2.0 × 1.0 m`, drum `Ø 0.42 × 1.2 m` | Tilt `10°–13°` South | Collector `#1C2530` (glossy glass), drum `#D8DDE3` or `#C94D32` |
| Solar water heater (200 LPD) | Twin plate + drum | `2.2 × 2.0 m`, drum `Ø 0.48 × 1.6 m` | Tilt `10°–13°` South | Matches Kerala latitude (`8.3°N–12.8°N`) |
| TV / Dish antenna | Parabolic dish on mast | `Ø 0.60 – 0.75 m`, mast `0.9 m` | Tilted skyward | `#C7CBD0` / `#3D434A` |

### 1.3 Eight Architectural Archetypes & Regional Weighting

Seed deterministically from a stable hash of the building footprint centroid/vertices (integer quantized before floating-origin subtraction!) so streaming and origin shifts never morph a house.

| # | Archetype | Floors | Roof Form | Distinguishing Features | Coastal | Midland / Rural | Urban | Highland |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: |
| 1 | **Traditional Mangalore Gable** | `1` (opt attic) | Gable `42°`, eave `1.2 m` | Carved bargeboard, pillared sit-out, louvered teak shutters, laterite plinth | 0.16 | **0.30** | 0.08 | 0.14 |
| 2 | **Hipped Bungalow / Villa** | `1 – 2` | 4-way hip `32°`, eave `1.0 m` | Wraparound porch, corner pilasters, horizontal chajjas, parapet band | 0.18 | **0.22** | 0.14 | 0.12 |
| 3 | **Nalukettu / Dual-Tier Heritage** | `1 – 1.5` | Dual-tier stepped hip/gable `44°` | Ochre/cream limewash, dark teak columns, wide *chuttu* veranda, tall ridge finial | 0.06 | 0.12 | 0.03 | 0.05 |
| 4 | **Tropical Modernist Flat-Roof Box** | `1 – 2` | Flat + `0.9 m` parapet + pergola | Cantilevered concrete slab canopy, slatted timber pergola, L-corner glazing, accent volume | 0.14 | 0.14 | **0.26** | 0.08 |
| 5 | **Two-Storey Duplex with Balcony** | `2` | Flat parapet or hybrid hip | Projecting balcony (glass / wrought-iron / concrete rail), stringcourse, stair tower box | 0.12 | 0.10 | **0.24** | 0.08 |
| 6 | **Coastal Pastel Cottage** | `1 – 2` | Hip/gable `34°`, tiled porch hood | Arched/hooded openings, Fort Kochi/Alappuzha pastel limewash, crisp white trims | **0.24** | 0.04 | 0.05 | 0.03 |
| 7 | **Hillside / Munnar Steep-Gable** | `1 – 2` | Steep gable `40°`, corrugated/slate | High stone/laterite retaining plinth (`0.8–1.6 m`), compact footprint, sloped chajjas | 0.00 | 0.02 | 0.02 | **0.40** |
| 8 | **Streetfront Shop-House** | `1 – 3` | Flat parapet or low hidden slope | Ground rolling shutters, cantilevered awning (`2.35 m` clear), upper balcony & fascia board | 0.10 | 0.06 | **0.18** | 0.10 |

*(Weights sum to `1.00` per zone. Filter shop-house higher near `primary`/`secondary`/`tertiary` frontage and commercial POIs; filter Nalukettu higher when footprint area `≥ 140 m²`.)*

### 1.4 Twenty Authentic Kerala Color Palettes (sRGB Hex)

All palettes are daylight-calibrated and muted (avoid pure `#FFFFFF`, pure `#000000`, and neon saturation).

| # | Palette Name | Primary Wall | Accent / Feature | Trim / Chajja | Plinth | Roof | Shutter / Door | Rail / Metal |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Classic Travancore Lime | `#EFE7D8` | `#B85A3A` | `#E3D9C6` | `#5B524B` | `#9E442A` | `#5A3928` | `#2F3336` |
| 2 | Heritage Ochre & Teak | `#DFB96E` | `#A95A3A` | `#F0E6D2` | `#6A4B3C` | `#8F3B26` | `#4E2F1E` | `#2D2926` |
| 3 | Malabar Cream & Laterite | `#F1E4C8` | `#9D4F35` | `#DDD2BF` | `#8C4730` | `#A54B30` | `#6B3F28` | `#3A3D40` |
| 4 | Soft Ivory & Charcoal | `#ECE9E2` | `#8A5A3B` | `#CFCBC2` | `#3A3D40` | `#4A4E52` | `#5E3C26` | `#2A2D30` |
| 5 | Fort Kochi Seafoam Mist | `#E6EDE8` | `#D4A373` | `#F0F2EF` | `#525B58` | `#A04C32` | `#4F6D66` | `#2F3E46` |
| 6 | Coastal Aqua & White | `#E9F0F0` | `#A7CCD4` | `#F2F0EA` | `#5A6264` | `#9B4A34` | `#2E5E6E` | `#2E373B` |
| 7 | Kochi Heritage Mustard | `#D8AD60` | `#ECE2CC` | `#F1ECE1` | `#5E5247` | `#8E3E29` | `#3F5D52` | `#2F3437` |
| 8 | Alappuzha Terracotta Blush | `#E2B7A0` | `#EFE3D4` | `#F0EBE1` | `#685046` | `#94402B` | `#5C3B2B` | `#383433` |
| 9 | Backwater Mint Stucco | `#D4E3D7` | `#E8E3D5` | `#EFECE4` | `#575E57` | `#9A492F` | `#3E5C4E` | `#2F3532` |
| 10 | Dutch Bungalow Peach | `#E8C9B0` | `#C77B58` | `#F0EAE0` | `#625449` | `#8C3D28` | `#5E3C2C` | `#35302E` |
| 11 | Modernist Sand & Slate | `#DDD3C3` | `#6B7073` | `#464A4D` | `#45423F` | `#55585B` | `#7A5137` | `#2B2E31` |
| 12 | Sage & Exposed Laterite | `#DCE1D8` | `#97AE99` | `#EAE8E0` | `#904B32` | `#5A5E5B` | `#6A452F` | `#323836` |
| 13 | Warm Greige & Timber | `#D8D2C8` | `#8B6244` | `#EDEAE3` | `#524F4B` | `#4E5255` | `#644029` | `#2C2F32` |
| 14 | Periwinkle Coastal Pastel | `#D5DCE4` | `#E7E4DC` | `#EEF0F2` | `#575B62` | `#8E4431` | `#38526B` | `#30363D` |
| 15 | Munnar Misty Green | `#CFD8CD` | `#6E8570` | `#E6EAE4` | `#5B5B58` | `#3E5C6B` | `#4E3B2B` | `#2E3431` |
| 16 | High-Range Tin & Stone | `#E4E0D6` | `#B8B2A6` | `#505458` | `#676058` | `#7B858C` | `#5C4030` | `#36393C` |
| 17 | Kasaragod Laterite Red | `#B36348` | `#EDE2CF` | `#E5D9C3` | `#6F3A2A` | `#863724` | `#4F3122` | `#2F2A28` |
| 18 | Thrissur Buttercream | `#EDE0B8` | `#C0603F` | `#F2ECE0` | `#5A5044` | `#99432C` | `#563826` | `#35322F` |
| 19 | Kozhikode Shop-House Blue | `#C9DAE5` | `#E6E8E4` | `#EDF0F2` | `#525A60` | `#5E6468` | `#325A78` | `#2B343B` |
| 20 | Wayanad Clay & Moss | `#DFD4C0` | `#7D8868` | `#ECE7DB` | `#594E43` | `#7D3F2A` | `#593C29` | `#33352F` |

*Optional per-house albedo micro-variation: multiply linear luminance by `±5%` and shift hue by `±4°` using the deterministic footprint seed.*

### 1.5 Facade Detail Rules

- **Window & door rhythm:** Bays spaced `2.4–3.4 m` along street-facing walls, minimum `0.65 m` margin from wall corners. Avoid openings on blank side walls within `0.8 m` of a neighbor.
- **Window style weights:** Louvered timber shutter (`0.30`), recessed casement with horizontal MS grill (`0.30`), contemporary sliding dark-aluminium glass (`0.25`), arched coastal casement (`0.15`, weighted for archetype 6 & 3).
- **Sit-out columns:** Round tapered (`0.22 m → 0.17 m`), square chamfered (`0.22 × 0.22 m`), or paired timber posts (`0.14 m` on `0.45 m` stone pedestal).
- **Draw-call budget:** Batch across shared PBR material buckets (plaster, tile, laterite, teak, metal, glass, asphalt) using vertex colors for per-house wall/trim/roof tinting so adding 20 palettes and 8 archetypes adds **zero** extra material draw calls.

---

## 2. Mathematical Procedural Road & World-Gen Constraints (`@roadgen`, `@housing`, `@graphics`)

Keep 1:1 OSM scale, mapped connectivity, bridge deck clearances, and water crossings intact. **Never fabricate roads across water gaps or shift pinned junction/bridge endpoints.**

### 2.1 Road-Class Hierarchy (IRC:73, IRC:86, KMBR/KPBR)

| Class | Design Speed `V` | Carriageway Width | Shoulder (each) | Kerb Type / Height | Min Radius `R_min` | Max Grade (Plain / Ghat) | Summit / Valley `K` | Front Setback | Lamp / Pole Interval |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| `motorway` / `trunk` | `80–100 km/h` | `7.5 – 14.0 m` (3.5 m/lane) | `1.5 – 2.5 m` | Barrier `0.20 m` | `230 – 360 m` | `3.3% / 6.0%` | `25–40 / 30–45` | `3.0 – 5.0 m` | `32 – 40 m` |
| `primary` | `60–80 km/h` | `7.0 – 10.5 m` | `1.2 – 2.0 m` | Barrier `0.18 m` | `130 – 230 m` | `4.0% / 6.5%` | `11–25 / 14–30` | `3.0 – 4.0 m` | `28 – 34 m` |
| `secondary` | `50–60 km/h` | `7.0 m` (intermed `5.5 m`) | `1.0 – 1.5 m` | Semi-barrier `0.15 m` | `85 – 130 m` | `4.5% / 7.0%` | `6–11 / 9–14` | `3.0 m` | `24 – 30 m` |
| `tertiary` | `40–50 km/h` | `5.5 – 6.5 m` | `0.75 – 1.2 m` | Mountable `0.12 m` | `55 – 85 m` | `5.0% / 7.5%` | `3–6 / 6–9` | `3.0 m` | `22 – 28 m` |
| `residential` | `30–40 km/h` | `3.75 – 5.0 m` | `0.50 – 0.75 m` | Mountable `0.10 m` | `25 – 50 m` | `6.0% / 9.0%` | `1–3 / 3–6` | `2.0 – 3.0 m` | `20 – 26 m` |
| `unclassified` | `30–40 km/h` | `3.75 – 4.5 m` | `0.50 m` | Flush / `0.08 m` | `25 – 45 m` | `6.0% / 9.5%` | `1–3 / 3–6` | `2.0 m` | `24 – 32 m` |
| `living_street` | `20–25 km/h` | `3.5 – 4.0 m` | `0.35 m` | Flush | `15 – 25 m` | `6.0% / 9.0%` | `1 / 2` | `2.0 m` | `18 – 24 m` |
| `service` | `15–25 km/h` | `3.0 – 3.75 m` | `0.25 m` | Flush | `10 – 18 m` | `7.0% / 10.0%` | `1 / 2` | `1.5 m` | `20 – 30 m` |
| `track` | `15–20 km/h` | `2.5 – 3.2 m` | `0.25 m` | None | `8 – 15 m` | `8.0% / 12.0%` | `—` | `1.5 m` | None |
| `path` | `—` | `1.2 – 2.0 m` | `0.0 m` | None | `4 m` | `12.0%` | `—` | `1.0 m` | None |

*(Existing OSM road width tags remain authoritative; clamp inferred/untagged widths to class range and taper smoothly across max `1:10` width transition rate.)*

### 2.2 Horizontal Curve Smoothing Formulas

1. **Centripetal Catmull-Rom (`α = 0.5`)** — prevents cusps and self-intersections on uneven OSM segment lengths:
   - Given consecutive points `P_0, P_1, P_2, P_3`, chord lengths `d_k = max(ε, ||P_{k+1} - P_k||)`, `ε = 1e-4`.
   - Knots: `t_0 = 0`, `t_{k+1} = t_k + d_k^0.5`.
   - Equivalent Cubic Hermite tangents at `P_1, P_2` (scaled to normalized `s = (t - t_1) / (t_2 - t_1) ∈ [0, 1]`):
     - `m_1 = ((P_2 - P_0) / (t_2 - t_0)) * (t_2 - t_1)`
     - `m_2 = ((P_3 - P_1) / (t_3 - t_1)) * (t_2 - t_1)`
     - `P(s) = (2s³ - 3s² + 1)P_1 + (s³ - 2s² + s)m_1 + (-2s³ + 3s²)P_2 + (s³ - s²)m_2`
   - **Pin constraint:** lock junction vertices, chunk border split nodes, and bridge start/end nodes so graphs never detach. Clamp lateral smoothing displacement to `maxOffset = min(0.35 * width, 1.8 m)` to stay on mapped land.
2. **Minimum Curvature Cap & Superelevation (IRC:73):**
   - `R_min = V² / (127 * (e_max + f))` where `V` is `km/h`, `f = 0.15`, `e_max = 0.07` (plain/urban) or `0.10` (ghat/hill).
   - Design superelevation for signed curvature `κ = 1/R`:
     - `e_raw = (V_ms² * κ) / (g * 2.25)` (using IRC equilibrium share `V/1.5`), clamped to `[-e_max, +e_max]`, blended to `0` across junctions and bridges.
   - Normal straight crown / cross-camber: `2.5%` (`0.025`) shedding toward edges; match `surface.ts` drain threshold (`slope ∈ [0.018, 0.096]`).
3. **Clothoid (Euler Spiral) Fillet Transition:**
   - Curvature grows linearly with arc length `s ∈ [0, L_s]`: `κ(s) = s / A²`, where `A² = R · L_s`, heading `θ(s) = s² / (2A²)`.
   - Minimum spiral length (comfort jerk `C = 0.6 m/s³`): `L_s >= max(V_ms³ / (C · R), 2.7 * V_ms² / R)` capped at `0.5 * segLen`.
   - Fast parametric Fresnel polynomial (for `|θ| ≤ 0.8 rad`): `x(s) ≈ s - s⁵/(40 A⁴)`, `y(s) ≈ s³/(6 A²) - s⁷/(336 A⁶)`.
4. **Junction Corner Kerb Fillet Radii:**
   - `motorway/primary`: `9.0 – 12.0 m` | `secondary/tertiary`: `5.0 – 7.5 m` | `residential/local`: `3.0 – 4.5 m` | `service`: `2.0 – 3.0 m`.
   - Clamp tangent pullback `d = r / tan(θ/2)` to `≤ 0.42 * min(adjLenA, adjLenB)` so fillets never invert adjacent edges.

### 2.3 Vertical-Curve Smoothing & Grade Limits

- Parabolic vertical curve joining grades `g_1, g_2` (in `%`, algebraic diff `N = |g_2 - g_1|`):
  - `L = K · N` (horizontal curve length, metres).
  - Summit SSD (`H = 1.2 m`, `h = 0.15 m`): `L = N · S² / 4.4` (for `L > S`).
  - Valley HSD: `L = N · S² / (1.5 + 0.035 S)`; comfort: `L = N · V_kmh³ / 395` (approx `0.38 √(N V³)` variant in older IRC tables — cap by `max(Δg/Δs)` below for real-time smoothing).
- **Real-time polyline grade limiter:** clamp longitudinal slope `|Δy/Δs| ≤ g_max` (class table above) and vertical curvature `|Δg/Δs| ≤ 1 / (100 * K_min)` using bidirectional iterative clamping while keeping **bridge deck vertices and water-clearance spans strictly locked**.
- **Embankment grading:** blend road shoulder height smoothly into terrain over `blendWidth = max(2.0, 1.5 * |h_road - h_terrain|)` using smoothstep `t²(3 - 2t)` to eliminate stair-stepping.

### 2.4 Spacing, Setbacks & Non-Overlap Rules (`SpacingRegistry`)

| Rule | Minimum Clearance | Notes |
| --- | --- | --- |
| Building → road edge (NH/SH/MDR/arterial) | `3.0 m` (ideal `3.5–4.5 m`) | KMBR/KPBR Rule 23 |
| Building → road edge (local `< 6 m` wide) | `2.0 m` (tight urban `1.2 m` shopfront) | Small-plot relaxation |
| Building → building (residential w/ openings) | `2.0 m` (`1.0 m` each side yard) | KPBR standard; rear `1.5 m` |
| Building → building (small plot / blank wall) | `1.2 m` (`0.6 m` each) / `0.5 m` blank | Hard non-overlap floor `≥ 0.35 m` |
| Tree / palm trunk → road carriageway edge | `2.2 m` (`3.5 m` on `primary+`) | Clear vehicle mirror sweep |
| Tree / palm trunk → building footprint | `2.5 m` (`1.5 m` small shrubs) | No canopy clipping through roofs |
| Tree → tree (coconut palm / broadleaf) | `4.5 m` / `6.0 m` (bananas `2×3 m`, coffee `2.5 m`) | Matches `architecture.md` TNAU rows |
| Street lamp / utility pole → kerb edge | `0.85 m` (`0.55 m` tight lane) | Aligned to arc-length phase |
| Street lamp → driveway/junction corner | `≥ 3.0 m` from corner fillet tangent | Keep sightlines open |
| Shop signage / awning → kerb edge | `0.40 m` setback, `≥ 2.35 m` vertical | Never strike trucks/buses |

**Bridson's Poisson-Disc Sampling** (for procedural trees, bushes, boulders, infill props):
- Background spatial grid cell size `cell = r / √2`; candidates per active point `k = 30` in annulus `[r, 2r]`.
- For non-uniform radii (e.g., palms `r=2.25 m`, broadleaf `r=3.0 m`, rocks `r=0.8 m`), test `dist(a, b) ≥ r_a + r_b + pad`.

**World-Gen Validation Invariants:**
1. Every road vertex has finite `(x, y, z)` and positive `width > 0.8 m`.
2. Zero detached junction endpoints (shared junction node gap `< 0.01 m`).
3. Every bridge deck retains original clearance above water plane.
4. Zero building-to-building penetration (except explicit OSM multipart sections sharing a parent footprint).
5. Zero trees/poles/furniture inside carriageway polygons (`d < halfWidth + margin`).
6. Deterministic seed from quantized world `(x, z)` so streaming and floating-origin shifts remain invariant.

---

## 3. Arcade Need-for-Speed Car Physics (`@physics`)

Tailored directly to `frontend/src/drive.ts` (`step = 1/120`, `wheelbase = 2.69 m`, `front = 1.19 m`, `rear = 1.50 m`, `halfTrack = 0.81 m`, `tyreRadius = 0.358 m`, `Driver`, `Controls`). Goals: snappy NFS Underground / Most Wanted / Heat feel — agile corners, effortless handbrake/brake-to-drift, forgiving countersteer, zero frustrating spinouts, juicy nitro surge, and distinct classes.

### 3.1 Steering Lock & Ackermann Turning-Circle Targets

Compute steering rack limits from real curb-to-curb vehicle turning circles so compact hatches dart around Kerala lanes instead of driving like trucks:

- **Kinematic bicycle turning radius:** `δ_base = atan(L / R_curb)`
- **True Ackermann wheel angles** (track width `T = 2 * halfTrack`):
  - `δ_inner = atan(L / (R_c - T / 2))`
  - `δ_outer = atan(L / (R_c + T / 2))`
  - *(where `R_c = L / tan(δ_base)` is centreline turning radius; use `0.75–0.90` Ackermann factor on sport/drift cars for sharper turn-in under load).*

| Vehicle Class | Example | Wheelbase `L` (m) | Track `T` (m) | Curb-to-Curb Radius `R_curb` (m) | Base Lock `δ_base` | Inner / Outer Ackermann Lock | Arcade Rack Cap |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Compact Hatch | Maruti Swift / Polo | `2.45` | `1.52` | **`4.8 m`** (`9.6 m` Ø) | `27.0°` (`0.471 rad`) | `31.1° / 23.8°` | `38°` (`0.66 rad`) |
| Auto-Rickshaw | Kerala Bajaj RE | `2.00` | `1.15` | **`2.9 m`** (`5.8 m` Ø) | `34.6°` (`0.604 rad`) | `—` (single front) | `44°` (`0.77 rad`) |
| Sedan / Taxi | Mid-size saloon | `2.65` | `1.58` | **`5.2 m`** (`10.4 m` Ø) | `27.0°` (`0.471 rad`) | `31.0° / 23.9°` | `36°` (`0.63 rad`) |
| Sports / GT | Arcade hero coupe | `2.58` | `1.62` | **`5.3 m`** (`10.6 m` Ø) | `26.0°` (`0.454 rad`) | `29.8° / 22.9°` | `38°` (`0.66 rad`) |
| Compact SUV | Off-road / crossover | `2.70` | `1.64` | **`5.5 m`** (`11.0 m` Ø) | `26.1°` (`0.456 rad`) | `29.9° / 23.1°` | `35°` (`0.61 rad`) |
| Van / Bus | KSRTC / minibus | `4.20` | `2.02` | **`8.5 m`** (`17.0 m` Ø) | `26.3°` (`0.459 rad`) | `29.4° / 23.7°` | `34°` (`0.59 rad`) |

**Speed-sensitive steering fix** (replaces overly clamped `1 / (1 + 0.009*s + 0.00325*s²)` in `drive.ts`):
- `steerLimit(s) = clamp(δ_max / (1 + 0.008*s + 0.0014*s²), 0.16, 0.72)` (keeps `~20.5°` at `100 km/h`, vs old `~12°` stiff lock, and full nimble lock at city speeds).
- Turn-in rack rate: `steerRateIn = 34 s⁻¹` (returning/countersteer: `46 s⁻¹`). Reduce `steering.ts` `assist()` throttle cut from `0.60` down to `0.15` so corner exit feels lively!

### 3.2 Trail Braking & Longitudinal Weight-Transfer Formulas

Replace constant axle bias with physically motivated dynamic normal-load transfer using CG height `h_cg`:

- Typical `h_cg`: Sports/GT `0.48 m`, Hatch/Sedan `0.55 m`, SUV `0.72 m`, Van/Bus `0.95 m`.
- **Longitudinal load transfer (N):** `ΔF_z = m · a_x · h_cg / L`  
  *(normalized to static weight `m·g`: `Δw = (a_x / g) · (h_cg / L)`, where braking gives `a_x < 0` → shifts load **forward**).*
- **Normalized axle loads:**
  - `w_F = clamp(rear / L - (a_x / g) * (h_cg / L), 0.25, 0.78)`
  - `w_R = 1 - w_F` (lightened under hard braking!)
- **Load-sensitive lateral capacity** (arcade exponent `0.85`):
  - `F_y_max,axle = μ_axle · (m · g) · w_axle^0.85`
- **Combined friction circle (ellipse) per axle:**
  - `√((F_x / F_x_max)² + (F_y / F_y_max)²) ≤ 1`  
  - Rear brake allocation leaves lateral headroom during trail braking: when `brake ∈ [0.1, 0.65]` and `|turn| > 0.2`, rear vertical load drops by `Δw`, naturally tipping the rear toward playful turn-in oversteer without locking up.

### 3.3 E-Brake / Handbrake-Tap Friction-Circle Physics

**Current bugs in `drive.ts` to fix:** holding `input.slide` sets `throttle = 0` AND adds `braking += 7.6 * grip` (killing speed & stopping powerslides!), and drops rear force to `0.28` with zero exit-recovery ramp.

**Target NFS Handbrake-Tap Model:**
- Maintain a persistent state `rearBreak ∈ [0, 1]` and `driftState: 'grip' | 'initiating' | 'drifting' | 'recovering'`.
- **On handbrake tap / hold (`input.slide`):**
  1. Momentarily break rear static friction: `rearBreak → 1.0` fast (`rate = 28 s⁻¹`).
  2. **Preserve front lateral grip high:** `frontGripScale = 0.96 – 1.00` (car pivots cleanly around the front axle!).
  3. **Drop rear lateral grip sharply:** `rearGripScale = mix(1.0, 0.28, rearBreak)` (arcade range `0.26–0.40`; loose/wet `0.22–0.32`).
  4. **Allow throttle during slide** (do NOT zero `throttle` when `input.slide` is active and `brake === 0` — blend power oversteer!) and reduce longitudinal handbrake drag from `7.6 * grip` to a light `2.1 * grip` (tapered to `0.8 * grip` once `|slipAngle| > 12°` so speed stays high through the slide!).
  5. **Initial pivot impulse:** when `|turn| > 0.15` and `s > 6 m/s`, add clean yaw kick `yaw += sign(turn) * 1.45 * rearBreak * dt` (capped so no instant 180° whip).
- **On handbrake release:**
  - Fast exponential rear grip restoration: `rearBreak → 0` at `rate = 14 s⁻¹` (faster `22 s⁻¹` if player straightens wheel `|turn| < 0.15`).
  - **Drift exit turbo snap:** if exiting a clean drift (`peakSlip ≥ 14°` for `≥ 0.45 s`), apply `1.18×` torque boost pulse for `0.65 s` and realign velocity smoothly toward heading.

### 3.4 Brake-to-Drift (B2D) & Controlled Oversteer Thresholds

- **B2D Trigger:** when `s > 11 m/s` (`40 km/h`), `brake > 0.22` (tap or hold), and `|turn| > 0.35` → set `driftState = 'drifting'`, ease `rearBreak` to `0.62` while keeping `frontGripScale = 0.98`.
- **Modified Arcade Slip-Angle Grip Curve** (replaces sharp drop-off above `0.14 rad / 8°`):
  - `tyreForceArcade(α, k, drifting)`:
    - Grip mode: `tanh(k · α) · (1 - 0.18 · ease(0.18, 0.65, |α|))` (peak around `~10°`, gentle progressive drop).
    - Drift mode: plateau sustained out to **`42°` (`0.73 rad`)** (`1 - 0.10 · ease(0.45, 0.85, |α|)`) so wide powerslides stay controllable and silky!
- **Controlled Oversteer Thresholds & Yaw-Damping Assist:**

| Slip Angle Band `|β|` (`atan2(side, max(s, 3))`) | Radians | Assist Behavior |
| --- | ---: | --- |
| `0° – 12°` | `0.00 – 0.21` | **Free grip band** — zero yaw assist intervention (fixes old `0.034 rad = 2°` nanny clamp!). |
| `12° – 32°` | `0.21 – 0.56` | **Sweet-spot arcade drift** — gentle damping (`k_damp = 1.6 s⁻¹`), full countersteer authority, charges Nitro fast! |
| `32° – 46°` | `0.56 – 0.80` | **Progressive catch band** — smoothly ramps counter-yaw moment (`k_catch = 6.5 → 14 s⁻¹`) preventing unintentional spins while holding wide cinematic angle. |
| `> 46°` | `> 0.80` | **Hard anti-spin clamp** — strongly opposes outward yaw rate and biases heading back toward velocity vector (capped at `52°` unless player spins deliberately on low-speed handbrake `< 6 m/s`). |

- **Speed retention ("NFS maintain speed force"):** during clean drift (`12° ≤ |β| ≤ 45°` with `throttle > 0.3`), compensate lateral scrub by `65%` via forward thrust assist so players sweep around hairpins without bogging down to a crawl.

### 3.5 Drift-to-Boost / Nitro (NOS), Wall Bounce & Air Control

- **Nitro tank `nitro ∈ [0, 1]`** (starts at `0.50` or `1.00`):
  - **Charge rates:** clean drift (`12°–45°`, `s > 8 m/s`): **`+0.18 / s`** (×`1.35` above `25°`); airtime (`!grounded`, `s > 10 m/s`): **`+0.20 / s`**; high-speed clean (`s > 36 m/s`, `|β| < 8°`): **`+0.04 / s`**.
  - **Activation (`input.boost` / Shift):** drain **`-0.32 / s`** (3.1 s full burst; min `0.08` to ignite).
  - **Nitro physics surge:** **`+5.5 m/s²`** additive punchy thrust (`~1.45×` effective launch/mid-range torque) and **`+18%`** temporary top-speed ceiling (smoothly decays back over `1.2 s` after release).
- **Punchy arcade powertrain:** raise mid-range torque factor ~`1.30–1.40×` for brisk `0–100 km/h` targets: Compact Hatch `~6.8 s`, Sedan `~6.2 s`, SUV `~7.2 s`, GT/Sports `~3.8–4.4 s`, Bus `~14 s` (with `nitro`: ~`30%` faster!).
- **Glancing wall / kerb bounce:** on contact with normal `n̂` and velocity `v⃗`:
  - Normal component `v_n = v⃗ · n̂` (`< 0` moving into wall), tangent `v_t = v⃗ - v_n n̂`.
  - Slide & deflect (never stop dead or wedge!): `v_n' = -0.22 * v_n` (clamped `0.8–3.5 m/s`), `v_t' = v_t * (0.94 - 0.14 * min(1, |v_n| / 12))` (glancing `< 25°` scrape loses only `~6–10%` speed!). Apply gentle yaw align away from wall (`0.35 * impact`).
- **Arcade jump air control:** while `!grounded`, damp `pitchSpeed` toward level (`rate = 2.8 s⁻¹`), allow gentle nose pitch `±0.28 rad` via gas/brake and roll leveling toward `0` (`rate = 3.5 s⁻¹`), keep `yaw` damped (`rate = 2.4 s⁻¹`). On landing, trigger squash `compression = clamp(|v_y| * 0.015, 0, 0.12)` and expose `landingImpact = clamp(|v_y| / 12, 0, 1)`.

### 3.6 Recommended Telemetry Interface (`@physics` → `@graphics` & `hud.ts`)

```ts
export interface DriveTelemetry {
  speedKmh: number       // abs(speed) * 3.6
  driftRatio: number     // 0..1 intensity of active slide (smoothly damped)
  slipAngle: number      // signed radians atan2(side, max(abs(speed), 3))
  nitro: number          // 0..1 charge tank
  boosting: boolean      // true while nitro surge actively firing
  airborne: boolean      // !grounded && !swimming
  landingImpact: number  // 0..1 one-frame/decaying landing thump
  handbrake: boolean     // input.slide active
  gear: number
  rpm: number
}
```

### 3.7 Dynamic Chase Camera (`cameraBoom.ts`) & Audio (`driveAudio.ts`)

| Parameter | Base Value | Dynamic Scaling | Smoothing Rate |
| --- | --- | --- | --- |
| Vertical FOV | `56°` | `+12° * ease(0, 180, speedKmh)` + `+9°` Nitro punch (`max 78°`) | `6.5 s⁻¹` (`9.0 s⁻¹` on Nitro) |
| Chase distance offset | `length` | `+0.9 m * boosting` + `+0.45 m * speedRatio` | `5.0 s⁻¹` |
| Drift yaw swing | `0°` | `-0.35 * clamp(slipAngle, -0.7, 0.7)` (reveals car side profile!) | `4.8 s⁻¹` |
| Accel squat / brake dive | `0 m` | `pitchOffset = clamp(-weight * 0.004, -0.04, 0.04)` | `8.0 s⁻¹` |
| Micro screen shake | `0` | `0.015 * boosting + 0.03 * landingImpact` | Instant decay `12 s⁻¹` |
| Tire screech gain | `0` | `clamp((driftRatio - 0.18) / 0.65, 0, 1) * (1 - 0.35 * wet)` | `10 s⁻¹` |
| Nitro whoosh / turbo | `0` | Ramps `0 → 1` on `boosting`, pitch sweep `+4 semitones` | `14 s⁻¹` |

---

## 4. Three.js PBR Graphics & Atmosphere Upgrades (WebGPU + WebGL2) (`@graphics`)

### 4.1 Mandatory Surface Encoding Rules (`agents.md`)

- **Color space:** `map` (albedo) and `emissiveMap` → `THREE.SRGBColorSpace`. `normalMap`, `aoMap`, `roughnessMap`, `metalnessMap` (or packed **ARM**) → `THREE.NoColorSpace` (linear).
- **Normal maps:** OpenGL tangent-space (`+X` right, `+Y` up, `+Z` out). Verify `normalScale` sign matches `materials.ts`: `dx = h(x-1,y) - h(x+1,y)`, `dy = h(x,y-1) - h(x,y+1)` (Wait: verify UV orientation in Three.js; periodic relief must be symmetric so ridges catch sunlight from above!).
- **ARM packing:** `R = Ambient Occlusion (0–255)`, `G = Roughness (0–255)`, `B = Metalness (0–255)`. Set scalar `material.roughness = 1.0` when `roughnessMap` encodes absolute roughness, or encode modulation cleanly matching existing `materials.ts`.
- **Wet dielectric law:** water, puddles, asphalt, concrete, soil, stucco, clay tiles, wood, laterite MUST keep **`metalness = 0.0`** even when wet! Wetness lowers `roughness` and darkens linear albedo by `0.55–0.72×` (porous materials darken more than sealed concrete).
- **Floating-origin stability:** drive world-space procedural tiling/puddles from fixed world coordinates (matching `surface.ts` `period = 128 m` origin-independent field) so puddles and seams never crawl when the floating origin shifts.
- **Intel 120 FPS target:** reuse `DataTexture` / `CanvasTexture` instances (`256²` or `512²` with mipmaps + `anisotropy = 4–8`), use geometry trees/grass/crops (zero sprites), keep Fast mode textured PBR!

### 4.2 Surface Material PBR Parameter Table

*(Baseline dielectric `F0 ≈ 0.04` / `IOR ≈ 1.50`; water puddle `IOR = 1.33`, `F0 ≈ 0.02`.)*

| Surface | `metalness` | Roughness Range | `normalScale` | Albedo Wet Multiplier | Procedural Relief / Detail Recipe |
| --- | ---: | ---: | ---: | ---: | --- |
| **Mangalore Clay Tile** (dry / mossed) | `0.0` | `0.55 – 0.78` | `0.75 – 0.95` | `0.68×` (`r → 0.25–0.42`) | Interlocking sinusoidal ridges (`22–28` cols) + stepped overlap courses (`8–10` rows) + sparse green-olive moss crevices (`#3E4D2F`) |
| **Stucco / Limewash Plaster** | `0.0` | `0.72 – 0.92` | `0.30 – 0.45` | `0.78×` (`r → 0.45–0.65`) | Multi-octave trowel grain + subtle vertical monsoon rain streaks near eaves/plinth + micro-pitting |
| **Exposed Laterite Masonry** | `0.0` | `0.76 – 0.94` | `0.85 – 1.10` | `0.62×` (`r → 0.48–0.68`) | Running-bond `0.35 × 0.20 m` blocks, deep recessed grey-tan mortar (`#8D8377`), ironstone pores (`3–5 mm` pitted noise), rust/umber variation |
| **Worn Kerala Asphalt (dry)** | `0.0` | `0.70 – 0.86` | `0.55 – 0.75` | `0.54×` (see wet below) | Fine mineral aggregate noise (`#3B3E42` base), wheel-track polishing (`-0.12` rough), subtle tar patch seams & micro cracks |
| **Wet Asphalt (damp sheen)** | `0.0` | `0.12 – 0.28` | `0.30 – 0.42` | `0.52×` (`#1D2024`) | Moisture fills micro-pores; strong sharp sun/sky specular reflection while staying **non-metallic** |
| **Road Puddle (standing water)** | `0.0` | `0.02 – 0.05` | `0.04 – 0.08` (wind ripples) | `0.45×` + Fresnel env | Driven by shared `surface.ts` `depressions` (`512²`, `period=128 m`) & grade drain falloff (`0.018–0.096`) |
| **Concrete Kerb / Veranda** | `0.0` | `0.68 – 0.86` | `0.40 – 0.55` | `0.70×` (`r → 0.35–0.52`) | Formwork seams, sandy aggregate, edge wear & damp moss staining along base |
| **Weathered Teak Wood** | `0.0` | `0.58 – 0.78` | `0.45 – 0.65` | `0.72×` (`r → 0.30–0.45`) | Anisotropic grain fibers (`#6B4229`–`#4B2D1C`), plank groove seams, UV plank darkening |
| **Corrugated Metal Roof** | `0.82` (raw) / `0.25` (painted) | `0.32 – 0.55` | `0.80` | `0.85×` (`r → 0.16–0.28`) | Sinusoidal corrugation ribs (`14` cycles/m), oxidized seam rust (`metalness → 0.0`, `r → 0.85`) |
| **Architectural Glass / Glazing** | `0.0` | `0.04 – 0.10` | `0.02` | `1.0×` | Dark tinted `#1D2C36`, high crisp env reflection (`IOR 1.52`, optional `clearcoat: 1.0` on hero sites) |
| **Laterite Soil / Shoulder Earth** | `0.0` | `0.84 – 0.96` | `0.75 – 0.95` | `0.60×` (`r → 0.38–0.55` wet mud) | Reddish-brown Kerala loam (`#7B4A32`), pebbles, dry dust roughness variation |
| **Painted Shopfront Fascia / Metal** | `0.15` | `0.30 – 0.48` | `0.15` | `0.90×` (`r → 0.14–0.22`) | Subtle panel ribs + glossy lettering contrast |

### 4.3 Tropical Daylight, Golden Hour & Monsoon Lighting Table

| Mood / Time | Sun Temp (K) | Sun Hex | `DirectionalLight` Int. | Sun Elev. | Sky / Ground Fill Hex | `FogExp2` Color | `FogExp2` Density | ACES Exposure |
| --- | ---: | --- | ---: | ---: | --- | --- | ---: | ---: |
| **Tropical Daylight** (10am–3pm) | `5,600 K` | `#FFF7EA` | `3.2 – 3.6` | `48° – 68°` | `#B8DCFF` / `#6F6A58` | `#CFE4F2` | `0.00055 – 0.00075` | `1.05 – 1.15` |
| **Late Afternoon Warm** | `4,400 K` | `#FFD8A8` | `2.8 – 3.1` | `20° – 32°` | `#8CB7E8` / `#635542` | `#E3D9CB` | `0.00080` | `1.08` |
| **Golden Hour / Sunset** | `3,400 K` | `#FFB36B` | `2.4 – 2.9` | `6° – 16°` | `#7F8FC4` / `#5A4030` | `#EBB991` | `0.00095 – 0.00120` | `1.05 – 1.12` |
| **Monsoon / Overcast Rain** | `6,800 K` | `#C7D6E8` | `1.1 – 1.6` | `38° – 55°` | `#8FA6BC` / `#3E484B` | `#9FB1BE` | `0.00160 – 0.00240` | `0.98 – 1.05` |
| **Blue Hour / Dusk** | `7,500 K` | `#809CD1` | `0.35 – 0.65` | `0° – 4°` | `#394D78` / `#1D2129` | `#2B3B58` | `0.00130` | `1.18` |

- **Tone mapping:** `THREE.ACESFilmicToneMapping`. Keep exposure balanced so cream Kerala stucco (`#F1E4C8`) stays textured instead of clipping white.
- **Shadow configuration:** `PCFSoftShadowMap`; `shadowSize` via `lightingBudget` (`1024` Fast / `1536` Auto / `2048` Native); `shadow.bias = -0.0004`, `shadow.normalBias = 0.035–0.05` (tightly fitted frustum around player car).
- **WebGPU/TSL aerial perspective:** use exponential distance haze blended subtly with sun-direction warm forward scattering (Mie glow toward sun) so distant Western Ghats / palm ridges separate cleanly without washing out the foreground road.
- **Contact shadows:** soft radial multiply/darken ellipse under cars & roadside props (`alpha 0.38–0.52`, softer in rain/overcast `0.22–0.32`).

### 4.4 Arcade NFS VFX Targets (`view.ts`, `streetEffects.ts`)

Consume `@physics`'s `DriveTelemetry`:
- **Tire smoke:** emit low-poly puff/billboard-free or soft particle puffs behind rear tyres when `driftRatio > 0.22` (scale size & opacity by `driftRatio`, tint warm cream `#E8E2D8` dry / cool mist `#C7D2DA` wet).
- **Drift skid ribbons & sparks:** fade dark rubber ribbons on asphalt (`alpha 0.45 * driftRatio`); emit brief amber spark flecks (`#FFA84A`) on hard kerb/wall scrape or high-angle dry drift `> 0.7`.
- **Nitro exhaust flame:** dual/single tapered emissive cones behind exhaust (`#45B7FF` core → `#FF8A3D` tip, pulsing scale `1 + 0.18*sin(t*55)`), subtle radial speed-line overlay when `boosting && speedKmh > 110`.
- **Wet rain spray mist:** tyre wake mist behind all 4 wheels scaled by `rain * ease(30, 110, speedKmh)`.

---

## 5. Primary Source Highlights

- Kerala vernacular architecture (*Thachu Shastra*, plinths, overhangs, *nadumuttam*, Mangalore tile dimensions): regional conservation & building guides; Fort Kochi coastal colonial palettes & laterite *chenkaallu* dimensions (`acubeindia.com`, `lateritestone.com`, `nuvocotto.com`, `keralarealestate.com`).
- Road geometry & setbacks: **IRC:73** (rural highways), **IRC:86** (urban roads), **IRC:SP:23** (vertical curves), **KMBR & KPBR** Rule 23 (Kerala building setbacks).
- Spline & spatial sampling: Centripetal Catmull-Rom (`α = 0.5`, Yuksel et al. 2011), Bridson (2007) Fast Poisson Disk Sampling.
- Vehicle dynamics: Ackermann steering geometry, Maruti Swift/compact hatch/SUV wheelbase & turning-circle benchmarks, Pacejka Magic Formula, Criterion/Ghost NFS brake-to-drift & slip-angle tuning analyses.
- PBR & lighting: Three.js WebGPU/TSL `MeshStandardMaterial` / `MeshPhysicalMaterial`, standard dielectric `F0 = 0.04` (`metalness = 0`), color-temperature Kelvin conversions.
- Verified visual references & licenses: [`INDEX.md`](INDEX.md).
