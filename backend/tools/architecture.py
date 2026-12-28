"""Keep mapped entrances, roof dimensions and materials associated with the original OSM footprint."""
import gzip
import json
from collections import Counter
from pathlib import Path

import osmium
from world import point, number, data

def collect():
    doors = {}
    for node in osmium.FileProcessor(data/'kerala.osm.pbf', osmium.osm.NODE).with_filter(osmium.filter.KeyFilter('entrance')):
        entrance = node.tags.get('entrance')
        if entrance in ('yes','main','home','shop','building','staircase'):
            doors[node.id] = 2 if entrance == 'main' else 1
    records = []
    tags = Counter()
    ways = osmium.FileProcessor(data/'kerala.osm.pbf').with_locations().with_filter(osmium.filter.KeyFilter('building'))
    for way in ways:
        if not way.is_way() or len(way.nodes)<4 or way.tags.get('building')=='no':
            continue
        t = way.tags
        roof = t.get('roof:material','')
        wall = t.get('building:material','')
        pitch = number(t.get('roof:height'),0)
        direction = t.get('roof:orientation','')
        doors_here = [n for n in way.nodes if n.ref in doors and n.location.valid()]
        if not (roof or wall or pitch or direction or doors_here):
            continue
        if not way.nodes[0].location.valid():
            continue
        door = point(max(doors_here,key=lambda n:doors[n.ref])) if doors_here else []
        records.append([*point(way.nodes[0]),roof,wall,pitch,direction,*door])
        tags['entrances'] += int(bool(door))
        tags['roof'] += int(bool(roof))
        tags['wall'] += int(bool(wall))
        tags['roof:height'] += int(bool(pitch))
    out = Path('frontend/public/architecture.gz')
    out.write_bytes(gzip.compress(json.dumps(records, separators=(',',':')).encode(),mtime=0))
    print(len(records),tags)

if __name__ == '__main__':
    collect()
