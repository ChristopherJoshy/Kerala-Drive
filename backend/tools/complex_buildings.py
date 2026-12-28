"""Restore OSM building multipolygons that cannot be represented by individual ways."""
from collections import defaultdict, Counter
import gzip
import json
from pathlib import Path

import osmium
from shapely import Polygon, normalize

from world import data, point, building_record, indoor_route


def collect():
    # Match member ways by ID before projection. Only retire an outer way
    # when its complete replacement has been assembled and validated.
    pbf = data / 'kerala.osm.pbf'
    members = defaultdict(set)
    for rel in osmium.FileProcessor(pbf, osmium.osm.RELATION).with_filter(osmium.filter.KeyFilter('building')):
        if rel.tags.get('type') == 'multipolygon' and rel.tags.get('building') != 'no':
            for m in rel.members:
                if m.type == 'w' and m.role in ('outer', ''):
                    members[m.ref].add(rel.id)
    ways, groups = {}, defaultdict(list)
    source = osmium.FileProcessor(pbf).with_areas(osmium.filter.KeyFilter('building'))
    source.with_filter(osmium.filter.KeyFilter('building'))
    for item in source:
        if item.tags.get('building') == 'no':
            continue
        if item.is_way() and item.id in members and len(item.nodes) >= 4:
            pts = [point(n) for n in item.nodes if n.location.valid()]
            if len(pts) >= 4:
                ways[item.id] = [v for p in pts[:-1] for v in p]
        if not item.is_area() or item.from_way():
            continue
        for outer in item.outer_rings():
            poly = Polygon([point(n) for n in outer],
                           [[point(n) for n in ring] for ring in item.inner_rings(outer)])
            groups[item.orig_id()].append((poly, dict(item.tags)))

    cells = defaultdict(lambda: [[], []])
    def cell(ring):
        return cells[f'{int(ring[0]//1024)}_{int(ring[1]//1024)}']

    outlines, accepted = {}, set()
    counts = Counter()
    for rid, polygons in sorted(groups.items()):
        if any(not p.is_valid or p.area < 1 for p,_ in polygons):
            continue
        accepted.add(rid)
        for poly, tags in polygons:
            # Relations 14942274–76 describe different courts of the same
            # building. Keep one exterior and all distinct openings.
            key = normalize(Polygon(poly.exterior)).wkb
            if key not in outlines:
                outlines[key] = (poly.exterior, {}, tags)
            _, holes, _ = outlines[key]
            for hole in poly.interiors:
                holes[normalize(Polygon(hole)).wkb] = hole

    def flatten(boundary):
        return [v for p in list(boundary.coords)[:-1] for v in p]

    for outer, courts, tags in outlines.values():
        if not Polygon(outer, list(courts.values())).is_valid:
            raise ValueError(f'Conflicting courtyard surveys near {outer.coords[0]}')
        ring = flatten(outer)
        holes = [flatten(hole) for hole in courts.values()]
        cell(ring)[1].append(building_record(tags, ring, holes))
        counts['openings'] += len(holes)
        counts['with_courtyard'] += bool(holes)
        counts['buildings'] += 1
    for wid, ring in ways.items():
        if members[wid].issubset(accepted):
            cell(ring)[0].append(ring)
            counts['replaced_ways'] += 1
    # Older packs include upper-storey pedestrian corridors as 6.4 m wide
    # public roads. Retain real roads and covered pedestrian bridges.
    indoor = [w.id for w in osmium.FileProcessor(pbf, osmium.osm.WAY).with_filter(osmium.filter.KeyFilter('highway'))
              if indoor_route(w.tags['highway'])]
    print(len(indoor), 'indoor ways')
    output = Path('frontend/public/complexes.gz')
    output.write_bytes(gzip.compress(json.dumps(dict(cells=cells, indoor=indoor), ensure_ascii=False, separators=(',',':'),
                                              allow_nan=False, sort_keys=True).encode(), mtime=0))
    print(len(cells), 'cells', counts, output.stat().st_size, 'bytes')


if __name__ == '__main__':
    collect()
