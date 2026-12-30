# Map import audit

The comparison uses the local Kerala [OpenStreetMap](https://www.openstreetmap.org/copyright) snapshot, enriched world pack and navigation graph. It establishes what the import preserved. Unmapped or outdated locations can still differ from present-day Kerala. Counts describe the files available for this run.

## Roads

* Of 499,548 highway ways, 498,881 pass the world import filter. Each retained way matched its projected geometry, split points and bridge flags in the pack. The 168,187 splits between owner cells yield 667,068 outdoor road and path sections.
* The 667 exclusions comprise 346 construction ways, 137 indoor corridors, elevators and escalators, 10 proposed roads, 5 planned roads, 7 platforms, 132 service and rest areas, 20 bus stops and 10 other outlines or markers. The existing raw pack still has 318 sections of excluded ways. The compatibility supplement omits those sections in driving and on the map. Actual access roads, bus lanes and covered bridges remain.
* Residential ways number 239,907, unclassified roads 140,144, service roads 29,022, tracks 14,513 and living streets 12,102. The public driving graph uses 473,010 eligible ways. It omits 5,155 ways with restricted vehicle or general access in those road classes. A visible private drive, footpath or bus-only lane need not be a car route.
* The 1,149,216 directed or bidirectional links include 21,297 one-way links and 19,479 bridge links. The largest strongly connected component contains 998,995 of 1,006,504 vertices. The remaining 6,409 links outside the returnable network are flagged in the routing graph. No road was added across a gap based on proximity alone.

Each sample below counts geometry owned by the 3 × 3 cells around the indicated pin. Each cell is 1,024 m square. A bridge or a long street can have several sections. Building counts precede the satellite infill and clearance checks.

| Location | Latitude, longitude | Road and path sections | Bridge sections | Building records |
| --- | --- | ---: | ---: | ---: |
| Thampanoor | 8.487981, 76.951975 | 2,119 | 41 | 18,457 |
| Edappally | 10.027209, 76.308122 | 1,574 | 17 | 2,548 |
| Palai | 9.713590, 76.679080 | 344 | 13 | 1,035 |
| Alappuzha | 9.498070, 76.338850 | 1,053 | 41 | 11,430 |
| Munnar | 10.088900, 77.059500 | 528 | 15 | 527 |
| Lakkidi | 11.512100, 76.018300 | 75 | 4 | 63 |
| Kasaragod | 12.499560, 74.986940 | 253 | 10 | 304 |

## Buildings

The audit checked 23,275 building ways carrying a usable height, level count, roof form or colour. Of these, 21,832 have a height or floor estimate, 2,159 have a roof shape including one alternate tag, 1,497 have wall colours and 549 have roof colours. These categories overlap. Two school ways in Panamaram share the same exact footprint. [Way 858411112](https://www.openstreetmap.org/way/858411112) gives a 5 m height which takes precedence over the one-storey estimate on [way 858411111](https://www.openstreetmap.org/way/858411111).

An explicit building height includes the top of the roof. The supplement converts feet to metres, retains roof bearings, and attaches measurements to an exact footprint to keep neighbours sharing a corner separate. A skillion roof falls in the mapped compass direction where present. For pitched roofs without a measured rise, positive roof storeys count as 3.2 m per level. Without those tags the renderer estimates a rise from the span. Regional defaults use lighter plaster finishes and a mix of tiled, metal and concrete roofs, with greater use of pitched roof forms on small rural houses. These defaults are inferred. Complex roof styles such as mansard, gambrel and onion roofs can still have simplified geometry even though the original shape tag survives import. [Building and landscape sources](architecture.md) covers the additional surveys and visual estimates.

## Rechecking

Use the existing GIS Python environment at the repository root. The audit reads the local snapshot, background pack and compiled frontend data. Its class-by-class JSON report goes to **backend/data/map_audit.json**.

~~~powershell
backend/.venv/Scripts/python backend/tools/map_audit.py
~~~

When the matching source data changes, regenerate both supplements before recreating the street previews. A new extract also requires the matching enriched pack and routing graph. The previews keep one-metre coordinates for city zoom. Close views use the full decimetre geometry.

~~~powershell
backend/.venv/Scripts/python backend/tools/complex_buildings.py
backend/.venv/Scripts/python backend/tools/architecture.py
Set-Location frontend
node streets.mjs
node --experimental-strip-types --test tests/mapStreets.test.mjs tests/architectureSurvey.test.mjs tests/complexes.test.mjs
~~~
