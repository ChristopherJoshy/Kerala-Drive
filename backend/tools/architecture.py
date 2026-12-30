"""Preserve mapped measurements, roof attributes and entrance coordinates.

Keep the entire ring as the key. Two adjoining buildings may start on the
same shared corner. Heights in OSM metres or feet measure the roof peak.
"""
from collections import Counter
import gzip
import json
from pathlib import Path

import osmium
from world import point, number, mapped_height, building_record, data


def collect():
    doors = {}
    for node in osmium.FileProcessor(data/'kerala.osm.pbf', osmium.osm.NODE).with_filter(osmium.filter.KeyFilter('entrance')):
        entrance = node.tags.get('entrance')
        if entrance in ('yes', 'main', 'home', 'shop', 'building', 'staircase'):
            doors[node.id] = 2 if entrance == 'main' else 1
    records = []
    tags = Counter()
    ways = osmium.FileProcessor(data/'kerala.osm.pbf').with_locations().with_filter(osmium.filter.KeyFilter('building'))
    for way in ways:
        if not way.is_way() or len(way.nodes) < 4 or way.tags.get('building') == 'no':
            continue
        t = way.tags
        roof = t.get('roof:material', '')
        wall = t.get('building:material', '')
        pitch = number(t.get('roof:height'), 0)
        orientation = t.get('roof:orientation', '')
        levels = number(t.get('roof:levels'), 0)
        direction = number(t.get('roof:direction'), None)
        alias = t.get('building:roof:shape', '')
        height = t.get('height')
        doors_here = [n for n in way.nodes if n.ref in doors and n.location.valid()]
        if not (roof or wall or pitch or orientation or doors_here or height or levels or direction is not None or alias):
            continue
        points = [point(n) for n in way.nodes if n.location.valid()]
        if len(points) < 4:
            continue
        ring = [v for p in points[:-1] for v in p]
        door = point(max(doors_here, key=lambda n: doors[n.ref])) if doors_here else [None, None]
        extra = {}
        if height:
            extra['height'] = building_record(t, ring)[1]
            extra['measured'] = bool(mapped_height(height))
        if levels:
            extra['levels'] = levels
        if direction is not None:
            extra['azimuth'] = direction
        if alias and not t.get('roof:shape'):
            extra['shape'] = alias
        records.append([ring, roof, wall, pitch, orientation, *door, extra])
        tags['entrances'] += int(bool(doors_here))
        tags['roof'] += int(bool(roof))
        tags['wall'] += int(bool(wall))
        tags['roof:height'] += int(bool(pitch))
        tags.update(extra.keys())
    out = Path('frontend/public/architecture.gz')
    out.write_bytes(gzip.compress(json.dumps(records, separators=(',', ':'), allow_nan=False).encode(),mtime=0))
    print(len(records), tags)


if __name__ == '__main__':
    collect()
