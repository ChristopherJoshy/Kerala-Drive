"""Retain explicit road survey measurements without rebuilding the source pack."""
import gzip
import json
import re
from pathlib import Path
import osmium


def collect():
    roads = []
    source = osmium.FileProcessor('backend/data/kerala.osm.pbf', osmium.osm.WAY)
    for way in source.with_filter(osmium.filter.KeyFilter('highway')):
        t = way.tags
        width = re.fullmatch(r'([0-9]+(?:\.[0-9]+)?)\s*(?:m|metres?)?', t.get('width', '').strip())
        lanes = t.get('lanes', '')
        n = int(lanes) if lanes.isdigit() and 1 <= int(lanes) <= 8 else 0
        w = float(width[1]) if width else 0
        if not 1 <= w <= 36:
            w = 0
        marked = {'no':-1,'yes':1}.get(t.get('lane_markings'), 0)
        if w or n or marked:
            roads.append([way.id, round(w, 2), n, marked])
    roads.sort()
    path = Path('frontend/public/carriageways.gz')
    path.write_bytes(gzip.compress(json.dumps(roads, separators=(',', ':')).encode(), mtime=0))
    print(len(roads), 'ways,', sum(bool(w) for _, w, _, _ in roads), 'mapped widths,',
          sum(bool(n) for _, _, n, _ in roads), 'lane counts')


if __name__ == '__main__':
    collect()
