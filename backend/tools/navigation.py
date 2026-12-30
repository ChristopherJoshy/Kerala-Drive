"""Compile the same Kerala OSM extract as world.py into a lazy driving graph."""
from array import array
import gzip
from pathlib import Path
import struct

import numpy as np
import osmium
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components
from world import data, point


# Relative time weights for the game, not posted speed limits.
classes = dict(motorway=10, trunk=11, primary=12, secondary=14, tertiary=16,
               unclassified=18, residential=22, living_street=26, service=30,
               road=23, track=31, minor=21)


def roads(locations=False):
    source = osmium.FileProcessor(data / 'kerala.osm.pbf')
    if locations:
        source = source.with_locations()
    for way in source.with_filter(osmium.filter.KeyFilter('highway')).with_filter(
            osmium.filter.EntityFilter(osmium.osm.WAY)):
        t = way.tags
        kind = t['highway'].removesuffix('_link')
        if kind not in classes or len(way.nodes) < 2:
            continue
        if any(t.get(k) in ('no', 'private', 'agricultural', 'forestry', 'customers')
               for k in ('access', 'vehicle', 'motor_vehicle', 'motorcar')):
            continue
        yield way, kind


def build():
    # Only shared nodes can be junctions. In particular, a deck crossing
    # another street never gains a turn from a geometric intersection.
    refs = array('q')
    for way, _ in roads():
        refs.extend(n.ref for n in way.nodes)
    ids, counts = np.unique(refs, return_counts=True)
    junctions = set(ids[counts > 1].tolist())
    del refs, ids, counts
    vertices, coords = {}, array('i')
    starts, ends, offsets = array('I'), array('I'), array('I', [0])
    bends, costs = array('h'), bytearray()

    def vertex(ref, x, z):
        if ref not in vertices:
            vertices[ref] = len(vertices)
            coords.extend((x, z))
        return vertices[ref]

    for way, kind in roads(True):
        tags = way.tags
        direction = tags.get('oneway')
        one = direction in ('yes', 'true', '1', '-1') or (
            direction is None and (kind == 'motorway' or tags.get('junction') == 'roundabout'))
        rate = classes[kind]
        if tags.get('surface') in ('unpaved', 'sand', 'gravel', 'mud', 'dirt', 'earth', 'ground'):
            rate = 31
        code = rate | (64 if tags.get('bridge', 'no') != 'no' else 0) | (128 if one else 0)
        pts = [(n.ref, *(round(v*10) for v in point(n))) for n in way.nodes if n.location.valid()]
        if len(pts) < 2:
            continue
        if direction == '-1':
            pts.reverse()
        ref, x, z = pts[0]
        start = vertex(ref, x, z)
        for i in range(1, len(pts)):
            ref, X, Z = pts[i]
            # Split long rural edges for quick nearest-road queries and
            # store interior vertices in decimetres relative to their start.
            if (i == len(pts)-1 or ref in junctions or max(abs(X-x), abs(Z-z)) > 2000 or
                    (pts[0][0] == pts[-1][0] and i == len(pts)//2)):
                end = vertex(ref, X, Z)
                starts.append(start)
                ends.append(end)
                costs.append(code)
                offsets.append(len(bends)//2)
                start, x, z = end, X, Z
            else:
                bends.extend((X-x, Z-z))
    # Flag roads outside the main returnable network. A disconnected
    # driveway by a landmark shouldn't block routing to its public approach.
    a, b = np.asarray(starts), np.asarray(ends)
    codes = np.frombuffer(costs, dtype='u1')
    both = (codes & 128) == 0
    u, v = np.r_[a, b[both]], np.r_[b, a[both]]
    graph = csr_matrix((np.ones(len(u), dtype='u1'), (u, v)), shape=(len(vertices),)*2)
    _, labels = connected_components(graph, connection='strong')
    main = np.bincount(labels).argmax()
    codes[(labels[a] != main) | (labels[b] != main)] |= 32
    path = Path('frontend/public/navigation.gz')
    with path.open('wb') as out, gzip.GzipFile(fileobj=out, mode='wb', mtime=0, compresslevel=6) as gz:
        gz.write(struct.pack('<4I', 1, len(vertices), len(costs), len(bends)//2))
        for a in (coords, starts, ends, offsets, bends, costs):
            gz.write(a)
    print(f'{len(vertices):,} vertices, {len(costs):,} links, {len(bends)//2:,} shape points, {path.stat().st_size:,} bytes')


if __name__ == '__main__':
    build()
