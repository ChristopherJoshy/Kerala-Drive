"""Mapped tree positions, rows, crop boundaries and open hardscape in the world grid."""
import gzip
import json
import re
from collections import Counter, defaultdict
from math import hypot
from pathlib import Path

import osmium
from shapely import Polygon
from world import point, data


def variety(tags):
    value = ' '.join(tags.get(k, '') for k in ('crop','trees','produce','species','genus','taxon','name')).lower()
    for pattern,kind in [(r'\btea\b|camellia sinensis', 't'), ('coconut|cocos|areca|palm', 'palm'),
                         ('rubber|hevea', 'rubber'), ('banana|plantain|musa', 'banana'),
                         (r'\brice\b|paddy', 'i'), ('coffee|coffea', 'coffee')]:
        if re.search(pattern,value):
            return kind


def build():
    trees, areas, campuses = defaultdict(list), defaultdict(list), defaultdict(list)
    kinds = Counter()
    def tree(x,z,kind,height):
        trees[f'{int(x//128)}_{int(z//128)}'].append([round(x,1),round(z,1),kind,height])
    keys = ('crop','trees','produce','landuse','species','genus','amenity','area','leisure')
    fp = osmium.FileProcessor(data/'kerala.osm.pbf').with_areas(osmium.filter.KeyFilter(*keys))
    fp.with_filter(osmium.filter.KeyFilter(*keys, 'natural'))
    for obj in fp:
        tags = obj.tags
        natural = tags.get('natural')
        if natural in ('tree','tree_row') and (obj.is_node() or obj.is_way()):
            kind = 'palm' if variety(tags)=='palm' else 'tree'
            match = re.match(r'\d+(?:\.\d+)?',tags.get('height',''))
            height = min(28,float(match[0])) if match else 0
            if obj.is_node():
                tree(*point(obj),kind,height)
            else:
                line = [point(n) for n in obj.nodes if n.location.valid()]
                along = 0
                for (x,z),(X,Z) in zip(line,line[1:]):
                    length = hypot(X-x,Z-z)
                    while along<length:
                        tree(x+(X-x)*along/length,z+(Z-z)*along/length,kind,height)
                        along += 8
                    along -= length
        if not obj.is_area():
            continue
        parking = tags.get('amenity') == 'parking' and tags.get('parking','surface') == 'surface'
        plaza = tags.get('highway') == 'pedestrian' and tags.get('area') == 'yes'
        campus = tags.get('amenity') in ('school','college','university','hospital') and not tags.get('building')
        if campus:
            kind = tags['amenity']
        elif tags.get('leisure') in ('pitch','playground') and not tags.get('building'):
            kind = 'yard' if tags.get('surface') in ('paved','concrete','asphalt','paving_stones') else 'pitch'
        elif (parking or plaza) and not tags.get('building') and tags.get('surface') not in ('grass','dirt','earth','unpaved','gravel'):
            kind = 'yard'
        elif tags.get('landuse') in ('plantation','orchard','farm','farmland','forest','meadow','paddy'):
            kind = variety(tags)
        else:
            continue
        if not kind:
            continue
        for ring in obj.outer_rings():
            poly = Polygon([point(n) for n in ring]).simplify(.2 if campus else 1.2)
            if poly.is_empty or poly.area<20:
                continue
            a,b,c,d = poly.bounds
            coords = [v for pt in list(poly.exterior.coords)[:-1] for v in pt]
            holes = [[v for n in hole for v in point(n)] for hole in obj.inner_rings(ring)]
            record = [kind,a,b,c,d,coords,holes]
            for i in range(int(a//1024),int(c//1024)+1):
                for j in range(int(b//1024),int(d//1024)+1):
                    (campuses if campus else areas)[f'{i}_{j}'].append(record)
            kinds[kind]+=1
    print('Mapped trees and row samples',sum(map(len,trees.values())), 'plots',kinds)
    # The smaller of two nested campuses supplies the more specific use.
    for plots in campuses.values():
        plots.sort(key=lambda p: (p[3]-p[1])*(p[4]-p[2]))
    for plots in areas.values():
        plots.sort(key=lambda p: p[0] not in ('yard','pitch'))
    blob = json.dumps([trees,areas,campuses],separators=(',',':')).encode()
    Path('frontend/public/vegetation.gz').write_bytes(gzip.compress(blob,mtime=0))


if __name__ == '__main__':
    build()
