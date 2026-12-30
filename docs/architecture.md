# Kerala building and landscape sources

The world uses a local metre grid. To inspect a location, open the map with **M**, paste decimal latitude and longitude such as `9.9676, 76.3202`, and select the result. The pin stays at those coordinates. Fast travel puts the car on a nearby driveable road. Zoom in to compare outlines around the pin. Search by site name to see a reference photo where available.

## What the game knows about a building

1. The base map uses [OpenStreetMap](https://www.openstreetmap.org/copyright) footprints. [Microsoft](https://github.com/microsoft/GlobalMLBuildingFootprints) and [Google Open Buildings v3](https://sites.research.google/open-buildings/) supply additional candidates. The Google layer includes 8,547,902 candidate detections before checking overlap with other sources. This is not a unique building count. The game checks for overlaps, roads, water and incompatible land uses. Road clearances can trim or exclude a footprint. The remote map preview uses base map data until the driving area loads.
2. Mapped heights and floor counts take priority. For unlabelled buildings, the game samples distinct cell centres inside the footprint from the 2023 [Google Open Buildings Temporal](https://sites.research.google/open-buildings/temporal/) height overview. It uses a median with at least two valid observations. It estimates missing heights from the use and size of the building. Some large public buildings need a minimum plausible height. A roof return can include a tree or a nearby taller block.
3. OSM roof shape, material, colour and entrance nodes guide the exterior. The local architectural supplement has 5,728 records keyed by complete footprints, including 905 with entrance positions. The [map audit](map-audit.md) documents the import checks, road classes, roof support and regional defaults. The renderer uses the road-facing side when the entrance is unknown. A level floor and a foundation extending below the downhill corners reduce buried or floating walls. Covered forecourts, carports, bicycle shelters and bus shelters have open sides and collision at their columns. A shelter without a surveyed height uses 3.05 m.
4. Optional historical [OpenAerialMap](https://openaerialmap.org/about/) observations cover **105 local grids**, concentrated in parts of Ernakulam and Alappuzha districts. The offline tool compares nine samples at each 4 m height cell. Six must agree on a palette class. The renderer requires at least two agreeing cells and a strict majority among valid height cells inside a building. Red, light neutral, grey and blue are estimates from colour. They cannot establish the construction material or the roof shape. Explicit mapped attributes override the corresponding guess.
5. Large roofs without this coverage can take a tint from the annual Sentinel composite when the vegetation signal is weak. Other missing details, such as windows, railings and verandas, use procedural geometry and textured materials. Aerial colour does not reveal the front, sides, interior or present condition of a house.

The place index contains 238,562 records across all 14 districts. It includes 47,167 school, 4,420 college, 8,797 hospital and 8,037 church records. Campuses can have several mapped structures and labels. Counts describe records and cannot be interpreted as counts of distinct institutions. A point of interest alone is insufficient evidence to add a new building.

## School and health directories

Search for `31085` or UDISE `32101000214` to see St Thomas High School in Palai. The selected pin links to its [KITE profile](https://maps.kite.kerala.gov.in/ui/map/school/31085). [Sametham](https://sametham.kite.kerala.gov.in/) listed 12,760 school codes in the local snapshot. [KITE Maps](https://maps.kite.kerala.gov.in/) supplied 12,732 positions. The [compiler](../backend/tools/institutions.py) checked the district at each location, cross-referenced school codes with [Wikidata P7065](https://www.wikidata.org/wiki/Property:P7065) and compared mapped school names, identifiers and distances. It matched 8,408 codes to existing records and added 4,284 pins. A further 68 codes lack a sufficiently reliable match. No student or staff information enters the game.

The Kerala State Health Agency's [public](https://sha.kerala.gov.in/?page_id=1507) and [private](https://sha.kerala.gov.in/?page_id=1509) directories provided 493 entries. The compiler resolved 407 entries, some referring to the same location. It leaves 86 unresolved. Other public sites, including colleges, churches and railway stations, use Kerala-filtered Wikidata coordinates and class identifiers. See `backend/data/directory/coverage.json` for source counts and omissions. Name and position matches are estimates. A directory pin can appear on the map or a roadside sign without adding walls or claiming a nearby home.

OSM supplied 11,207 school grounds, 927 college grounds, 59 university grounds and 1,957 hospital grounds. An unnamed, unclassified building of at least 75 square metres can inherit its enclosing campus type. Holes, crossing footprints and explicit building uses take priority. This supports separate wings without labelling them all with the same name. A campus boundary cannot identify the purpose of every room or building.

## Street recognition

Search includes mapped [shops](https://wiki.openstreetmap.org/wiki/Key:shop), banks, restaurants, clinics, post offices, pharmacies, libraries, public offices and childcare centres. On the ground, a named shop needs a compatible building containing its pin, a suitable outward-facing wall and a nearby surface street. Matching excludes homes, courtyards, malls and attached institutions. Signs use the recorded name and Malayalam where supplied. Independent tenants share a facade in order of their positions along the wall. Heights follow the street side. The game estimates doors, colour, bay widths and shade depth. Individual signs can be omitted on a dense street. Search for `9.71184, 76.69359` to visit the Chethimattom bank and salon.

The [boundary compiler](../backend/tools/compound_walls.py) reads [walls](https://wiki.openstreetmap.org/wiki/Tag:barrier%3Dwall), fences and [entrances](https://wiki.openstreetmap.org/wiki/Key:entrance). The extract includes 2,639 walls, 332 fences, 49 retaining walls and 15 city walls across 589 cells before road and building clearance checks. It found 207 opening node occurrences. The compiler cuts measured gates, using 4.5 m for an unmeasured gate or 2.5 m for an entrance. Unknown heights and finishes use estimates. Road checks exclude elevated decks. Short surviving spans share endpoints between mesh and collision. Missing boundaries stay open.

## Building outlines and open courts

The [multipolygon importer](../backend/tools/complex_buildings.py) assembles closed buildings from [OpenStreetMap relations](https://wiki.openstreetmap.org/wiki/Relation:multipolygon). It replaces the corresponding outer ways, deduplicates equal polygons and excludes indoor highway corridors, escalators and lifts from the outdoor road network. The same supplement applies to the map preview, baked streets and runtime geometry.

The current extract yields 1,413 distinct exteriors in 784 cells. Of these, 664 contain 918 openings. When multiple relations describe different courts of a single building, the importer keeps their distinct openings under the same exterior. A local check against the road network produced 1,394 usable buildings with 912 openings. Road clearance changed 180 outlines and excluded 19. The openings are excluded from collision, roof triangles and satellite height samples. Estimated infill cannot close a courtyard. To check the result, search for `8.54581, 76.90384` at the College of Engineering Trivandrum. The computer science block has an 11 m mapped height and its court covers the pin.

The renderer uses the building's own mapped use when a pin is missing. Separate wings with identical names prefer the pin in their own footprint. Mapped height takes precedence over the satellite estimate. A low school wing does not inherit extra floors just because its footprint is large. Irregular houses with an explicit hipped roof or evidence of sloping roof materials can have intersecting ridges within their actual footprint. These ridge heights and directions are estimates. A mapped flat roof still takes precedence.

## Detailed building sections

The offline compiler reads [OSM Simple 3D Buildings](https://wiki.openstreetmap.org/wiki/Simple_3D_Buildings) and matches each part to the smallest enclosing mapped footprint. It requires at least two parts, coverage of at least 85% of the outline and ground contact over at least half of the outline. Matched sections share a single foundation. Heights include the roof. Where specified, the compiler uses the [downhill bearing](https://wiki.openstreetmap.org/wiki/Key:roof:direction) for single-slope roofs. It clips gabled, hipped and pyramidal roof planes to the actual section boundaries. Unsupported shapes use a flat cap. Window spacing is estimated.

After excluding indoor corridors from the road network, a check of all 57 matching outlines found 1,435 usable parts on 55 buildings out of 1,475 candidate parts. The road check trimmed flat sections at eight sites. The multipart models for Palakkad Junction Railway Station and St Thomas Block still conflict with access roads. Their usual footprint adjustment or exclusion still applies.

| Map search | Location | Sections |
| --- | --- | ---: |
| `9.45519, 76.55150` | [St Mary's Basilica, Parel](https://www.keralatourism.org/1000festivals/assets/uploads/pdf/1507783340-0.pdf) | 27 |
| `9.89098, 76.70264` | St Mary's Forane Church, Chungam | 108 |
| `8.48807, 76.95136` | [Thampanoor KSRTC terminal](https://commons.wikimedia.org/wiki/Special:Redirect/page/94465103) | 250 |
| `10.53044, 76.21739` | Thrissur Taluk Office | 43 |

## Photographed sites

The map links 1,341 pins to 1,251 distinct local Commons thumbnails across all districts. These include pin labels for 203 school, 108 college, 47 hospital and 226 church records. The [additional photo matches](../backend/tools/photographed_sites.json) use both the institution name and nearby Commons coordinates. File title, author and licence are in [the photo index](../frontend/public/places/index.json). These are reference views. Some show only a gate, a campus or an older version of a site. The following sites have individually modelled elevations. Proportions and wall selection are estimates unless a plan is specified.

| Site | Features used | Commons reference |
| --- | --- | --- |
| Fort High School, Thiruvananthapuram, `8.48556, 76.94137` | Blue shutters, white walls and Malayalam name band facing the open schoolyard | [155913158](https://commons.wikimedia.org/wiki/Special:Redirect/page/155913158) |
| Pushpagiri dental campus, `9.41249, 76.55585` | Central entrance and stepped blue-grey wings facing the college road | [121686233](https://commons.wikimedia.org/wiki/Special:Redirect/page/121686233) |
| Amal Jyothi Research Square, `9.52747, 76.82287` | Red bays, triangular window heads, portico and estimated planting beside the approach | [156582421](https://commons.wikimedia.org/wiki/Special:Redirect/page/156582421) |
| MGM Senior Secondary School, Karuvatta, `9.30748, 76.43641` | Three gallery levels, projecting central entrance and red sunshades | [52574037](https://commons.wikimedia.org/wiki/Special:Redirect/page/52574037) |
| Sunrise Eye Care Hospital, Kannur, `11.88982, 75.36957` | Gold reveals, blue glass bay and stepped entrance | [84154937](https://commons.wikimedia.org/wiki/Special:Redirect/page/84154937) |
| B R Hospital, `8.84172, 76.69010` | Masonry end panels, gridded windows and covered entrance | [84919955](https://commons.wikimedia.org/wiki/Special:Redirect/page/84919955) |
| St Joseph’s College of Engineering and Technology, Palai, `9.72676, 76.72589` | Red and cream bays, clock, gables, entrance canopy and estimated positions for the flowering beds. The south wall of St Joseph’s Block is inferred from the forecourt and campus road | [44491394](https://commons.wikimedia.org/wiki/Special:Redirect/page/44491394) |
| Ananthapuri Hospital, `8.48650, 76.92669` | Blue glazing, three projecting bands and canopy on the north side. Entrance height follows the terrain at the centre of the drop-off | [169343153](https://commons.wikimedia.org/wiki/Special:Redirect/page/169343153) |
| Govt Muhammadan LP School, Vadakkekara, `10.16500, 76.21374` | Mint walls, timber posts and shaded tiled verandah | [75947706](https://commons.wikimedia.org/wiki/Special:Redirect/page/75947706) |
| St Michael’s High School, Thathampally, `9.50607, 76.34437` | L-shaped school with two gallery elevations, screened upper level and bell opening. The overlapping rectangular outline becomes open school grounds only when the matching wing is present | [167726652](https://commons.wikimedia.org/wiki/Special:Redirect/page/167726652) |
| Thampanoor KSRTC bus terminal | Glazed office curve, podium, radial entrance arch and projecting canopy over the mapped sections | [94465103](https://commons.wikimedia.org/wiki/Special:Redirect/page/94465103) |
| St Thomas Cathedral, Pala | Red gable, white recessed arch, radial window, steps and borders | [23657153](https://commons.wikimedia.org/wiki/Special:Redirect/page/23657153) |
| LuLu, Edappally | Glazed frontage, lighting, illuminated lettering | [69975666](https://commons.wikimedia.org/wiki/Special:Redirect/page/69975666) |
| KSRTC terminal, Pala | Coral frontage, platform canopy and colonnade | [191572678](https://commons.wikimedia.org/wiki/Special:Redirect/page/191572678) |
| St Mary's Metropolitan Church, Changanassery | Three crowns, raised gallery and five portals | [22335904](https://commons.wikimedia.org/wiki/Special:Redirect/page/22335904) |
| St Thomas High School, Palai | Three levels of arched openings and a projecting central entry | [176198878](https://commons.wikimedia.org/wiki/Special:Redirect/page/176198878) |
| Mar Sleeva Medicity, Palai | White bands, dark ribbon glazing and turquoise fins around the angled wings | [191531906](https://commons.wikimedia.org/wiki/Special:Redirect/page/191531906) |
| St George's Church, Aruvithura | Western bell tower, crosses and nave arcades | [11978561](https://commons.wikimedia.org/wiki/Special:Redirect/page/11978561) |
| Vimalagiri Cathedral, Kottayam | Slender spire, stone reveals and lancet windows | [22336256](https://commons.wikimedia.org/wiki/Special:Redirect/page/22336256) |
| St Thomas Church, Cherthala | Green facade and two towers | [137826983](https://commons.wikimedia.org/wiki/Special:Redirect/page/137826983) |
| St Joseph's Metropolitan Cathedral, Palayam | White tower, rose window and portals | [110487057](https://commons.wikimedia.org/wiki/Special:Redirect/page/110487057) |
| LuLu, Kottayam | Ribbon glazing, grey end block and entrance facing the MC Road forecourt | [156642194](https://commons.wikimedia.org/wiki/Special:Redirect/page/156642194) |

LuLu Kottayam's [environmental clearance](https://www.kottayam.lulumall.in/wp-content/uploads/2025/02/FINAL-EC-COMBINED-KTYM-APRIL-2022.pdf#page=7) lists 14.20 m for the commercial block and 10.20 m for its multilevel parking structure. The [landscape layout](https://www.kottayam.lulumall.in/wp-content/uploads/2025/02/FINAL-EC-COMBINED-KTYM-APRIL-2022.pdf#page=38) and the mapped entrance roof establish the forecourt side. These are approved design dimensions. They have not been checked against an as-built survey. Custom elevations are keyed to particular rings and walls. Recheck their vertices after replacing the base extract.

## Vegetation and ground

[ESA WorldCover](https://esa-worldcover.org/en/data-access) and the [2021 Sentinel-2 annual composite](https://registry.opendata.aws/esa-worldcover-vito-composites/) supply land classes, colour and vegetation density. The local grids sample an approximately 18 m overview at 16 m intervals and a coarser layer at 64 m intervals. These cannot resolve individual windows or narrow garden boundaries.

[Meta and WRI CHMv2](https://registry.opendata.aws/dataforgood-fb-forestsv2/) supplies estimated canopy heights from a roughly 4.7 m overview sampled every 4 m. All 3,224 indexed 4,096 m grids have data. Some individual cells have no observation, including portions of two coastal source quads. Code 255 selects the land-cover fallback. Zero denotes observed open ground. Mapped trees and orchard rows take precedence. Tree placement favours local high points in the measured canopy and limits infill to one stem per 4 m cell. Each 128 m grove reserves up to 16 of its existing candidates for pronounced isolated crowns. The game estimates orchard heights from the same data. In lowland towns, adjoining height cells give a rough estimate of crown width. The game uses some broadleaf trees under wide crowns and leaves isolated high points slender. The distant palm pass checks loaded roads, buildings, water and paved yards. The imagery cannot identify individual trunks or species. Statewide, 13,409 tree and row samples, crop boundaries and 1,780 paved areas and 3,312 mapped pitches and play areas help distinguish planted and open land.

Mapped banana and coffee plots use separate planting grids. The spacing follows examples from Tamil Nadu Agricultural University for [Nendran banana](https://agritech.tnau.ac.in/horticulture/horti_fruits_banana.html) at 2 by 3 m and [Robusta coffee](https://agritech.tnau.ac.in/horticulture/horti_plantation%20crops_coffee.html) at 2.5 m. Crop species at individual farms, row bearings and actual spacing remain uncertain. Fast mode doubles the grid spacing.

## Refresh the layers

Run from the project root with the existing local environment, `backend/data/kerala.osm.pbf`, prepared world index, overview and land cover. The GIS tools use osmium, Shapely, NumPy, Rasterio, pyproj and requests. The download steps cache large files in `backend/data`. Preserve caches for the same data release and use a fresh data directory when changing source releases.

```powershell
$python = "backend/.venv/Scripts/python"
& $python backend/tools/landmarks.py
& $python backend/tools/fetch_institutions.py
& $python backend/tools/institutions.py
& $python backend/tools/site_photos.py
& $python backend/tools/architecture.py
& $python backend/tools/building_parts.py
& $python backend/tools/complex_buildings.py
& $python backend/tools/compound_walls.py
& $python backend/tools/carriageways.py
& $python backend/tools/vegetation.py
& $python backend/tools/sentinel.py
& $python backend/tools/building_heights.py
& $python backend/tools/canopy.py
& $python backend/tools/aerial.py
& $python backend/tools/roofs.py
& $python backend/tools/imagery_index.py
Set-Location frontend
npm run bake
npm run validate:bake
npm run build
```

The source TIFFs stay offline. Serve the matching compressed derivative grids, imagery index, place photos, map packs and active baked archive together. Every source has its own observation date. See [credits](../frontend/public/credits.txt) for attribution and licensing. The OpenAerialMap catalogue lists CC BY 4.0. Review the original DigitalGlobe disaster-response terms and the vehicle licences before commercial distribution.
