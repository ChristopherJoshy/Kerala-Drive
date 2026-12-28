"""Build shared abutments and chainage in metres for every mapped highway bridge."""
from collections import defaultdict
from pathlib import Path
import gzip
import json
import math
import osmium
from world import data, point, split_line

# Follow the same rounded vertices, direction and cell boundaries as world.py.
ways = {}
ends = defaultdict(list)
fp = (osmium.FileProcessor(data/'kerala.osm.pbf').with_locations()
      .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
      .with_filter(osmium.filter.KeyFilter('bridge')))
for w in fp:
    if not w.tags.get('highway') or w.tags.get('bridge') == 'no':
        continue
    pts = [point(p) for p in w.nodes if p.location.valid()]
    if w.tags.get('oneway') == '-1':
        pts.reverse()
    pieces = list(split_line(pts))
    if not pieces:
        continue
    starts = []
    distance = 0
    for piece in pieces:
        starts.append((*piece[:2], distance))
        distance += sum(math.hypot(piece[i+2]-piece[i], piece[i+3]-piece[i+1])
                        for i in range(0, len(piece)-2, 2))
    a, b = tuple(pieces[0][:2]), tuple(pieces[-1][-2:])
    ways[w.id] = (a, b, distance, starts)
    for end, neighbor in [(a, pieces[0][2:4]), (b, pieces[-1][-4:-2])]:
        unit = tuple((n-p)/math.dist(end, neighbor) for n,p in zip(neighbor,end))
        ends[end, w.tags.get('layer','1')].append((w.id,unit))

# Only join unambiguous through spans, never parallel carriageways or branches.
links = {}
for (pt,layer), matches in ends.items():
    if len(matches) == 2:
        (a,u),(b,v) = matches
        if a != b and sum(x*y for x,y in zip(u,v)) < -.7:
            links[a,pt] = b
            links[b,pt] = a
profiles = {}
def trace(first, start):
    key, end, length = first, start, 0
    chain = {}
    while key is not None and key not in chain and key not in profiles:
        a,b,size,starts = ways[key]
        forward = end == a
        chain[key] = (length if forward else length+size, 1 if forward else -1)
        length += size
        end = b if forward else a
        key = links.get((key,end))
    for key,(offset,sign) in chain.items():
        # Each clipped piece starts at a known station along the full structure.
        row = [*start,*end,round(length,4),sign]
        for x,z,s in ways[key][3]:
            row.extend([x,z,round(offset+sign*s,4)])
        profiles[key] = row

for key,(a,b,_,_) in ways.items():
    if key in profiles:
        continue
    for end in (a,b):
        if (key,end) not in links:
            trace(key,end)
            break
for key in ways:  # Closed loops.
    if key not in profiles:
        trace(key,ways[key][0])
out = Path('frontend/public/bridges.gz')
out.write_bytes(gzip.compress(json.dumps(profiles,separators=(',',':')).encode(),mtime=0))
print(len(profiles),'bridge ways,',len(links)//2,'linked abutments,',out.stat().st_size,'bytes')
for key in (389738885,691681452):
    print(key,profiles.get(key))
