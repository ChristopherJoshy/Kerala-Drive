"""Extract mapped compound walls and fences, leaving gates and entrances open."""
from collections import Counter, defaultdict
from pathlib import Path
import gzip
import json
import re

import osmium
from shapely import LineString
from shapely.ops import substring

from world import data, point, split_line


def metres(text, fallback):
    m = re.fullmatch(r"([0-9]*\.?[0-9]+)\s*(m|ft|')?", text.strip())
    if not m:
        return fallback
    return float(m[1]) * (.3048 if m[2] in ('ft', "'") else 1)


def sections(points, openings):
    if not openings:
        yield points
        return
    path = LineString(points)
    gaps = []
    for distance, width in openings:
        offsets = (0, path.length, -path.length) if path.is_closed else (0,)
        for delta in offsets:
            start, end = distance + delta - width/2, distance + delta + width/2
            if end > 0 and start < path.length:
                gaps.append((max(0,start), min(path.length,end)))
    cursor = 0
    for start, end in sorted(gaps) + [(path.length, path.length)]:
        if start > cursor + .3:
            yield [(round(x,1),round(z,1)) for x,z in substring(path,cursor,start).coords]
        cursor = max(cursor,end)


def compile_walls():
    source = data/'kerala.osm.pbf'
    gates, counts, cells = {}, Counter(), defaultdict(list)
    for node in osmium.FileProcessor(source, osmium.osm.NODE).with_filter(osmium.filter.KeyFilter('barrier','entrance')):
        tags = node.tags
        if (tags.get('barrier') in ('gate','swing_gate','lift_gate','entrance','kissing_gate','stile','opening')
                or tags.get('entrance','no') != 'no'):
            width = metres(tags.get('width',''), 4.5 if tags.get('barrier','').endswith('gate') else 2.5)
            gates[node.id] = max(1.4,min(16,width))
    ways = osmium.FileProcessor(source).with_locations().with_filter(osmium.filter.KeyFilter('barrier'))
    for way in ways:
        if not way.is_way() or len(way.nodes)<2 or any(not n.location.valid() for n in way.nodes):
            continue
        tags = way.tags
        kind = tags.get('barrier')
        if kind not in ('wall','fence','retaining_wall','city_wall') or tags.get('indoor') or tags.get('building'):
            continue
        material = tags.get('material') or tags.get('wall') or tags.get('fence_type','')
        if material in ('stone','rock','masonry','dry_stone','stone_wall'):
            finish = 'stone'
        elif 'brick' in material:
            finish = 'brick'
        elif kind == 'fence' and 'concrete' not in material and material not in ('wall','cement_block'):
            finish = 'wood' if material=='wood' else 'rail'
        else:
            finish = 'plaster'
        default = {'retaining_wall':1.15,'city_wall':3.2,'fence':1.45,'wall':1.65}[kind]
        height = round(min(16,max(.1,metres(tags.get('height',''),default))),2)
        line, openings, distance = [], [], 0
        for node in way.nodes:
            x,z = point(node)
            if line:
                a,b = line[-1]
                distance += ((x-a)**2+(z-b)**2)**.5
            if node.ref in gates:
                openings.append((distance,gates[node.ref]))
            line.append((x,z))
        counts[kind]+=1
        counts['gaps']+=len(openings)
        for section in sections(line,openings):
            for group in split_line(section):
                key = f'{int(group[0]//1024)}_{int(group[1]//1024)}'
                cells[key].append([finish,height,group])
    body = json.dumps(cells,separators=(',',':'),allow_nan=False).encode()
    out = Path('frontend/public/walls.gz')
    out.write_bytes(gzip.compress(body,mtime=0))
    print(counts,len(cells),'cells',out.stat().st_size,'bytes')


if __name__ == '__main__':
    compile_walls()
