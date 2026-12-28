"""Match OSM Simple 3D Buildings parts to complete outlines and cut their roof planes."""
from collections import defaultdict
import gzip
import json
from math import cos, radians, sin
from pathlib import Path

import osmium
from shapely import Point, Polygon, STRtree, get_parts, union_all
from shapely.geometry.polygon import orient
from world import data, number, point


def roof_faces(polygon, tags, top, base):
    """Return planar polygons with elevations relative to the same ground datum."""
    rise = min(top-base, number(tags.get('roof:height'), 0))
    shape = tags.get('roof:shape')
    if not rise or shape not in ('skillion','pyramidal','hipped','gabled'):
        return [(polygon, lambda x,z: top)]
    if shape == 'skillion':
        angle = number(tags.get('roof:direction'), None)
        if angle is None:
            return [(polygon, lambda x,z: top)]
        # East is +x and north is -z. OSM bearings point downhill.
        dx, dz = sin(radians(angle)), -cos(radians(angle))
        distances = [x*dx+z*dz for x,z in polygon.exterior.coords]
        low, high = min(distances), max(distances)
        return [(polygon, lambda x,z: top-rise*(x*dx+z*dz-low)/(high-low))]

    # Intersect the four sides of the oriented bounding box with the
    # actual outline so hips, ridges and concave corners remain inside.
    rect = list(polygon.minimum_rotated_rectangle.exterior.coords)[:-1]
    def length(k):
        a,b = rect[k],rect[(k+1)%4]
        return ((b[0]-a[0])**2+(b[1]-a[1])**2)**.5
    if (length(0)<length(1)) != (tags.get('roof:orientation')=='across'):
        rect = rect[1:]+rect[:1]
    inset = 0 if shape=='gabled' else .5 if shape=='pyramidal' else min(.5,.5*length(1)/length(0))
    a,b,c,d = rect
    def ridge(t):
        return tuple(((a[k]+d[k])*(1-t)+(b[k]+c[k])*t)/2 for k in range(2))
    l,r = ridge(inset),ridge(1-inset)
    faces = []
    for start,end,p,q in [(a,b,r,l),(b,c,r,r),(c,d,l,r),(d,a,l,l)]:
        dx,dz = end[0]-start[0],end[1]-start[1]
        def distance(x,z,dx=dx,dz=dz,start=start):
            return (x-start[0])*dz-(z-start[1])*dx
        depth = distance(*p)
        if abs(depth)<1e-7:
            continue
        def height(x,z,dist=distance,depth=depth):
            return top-rise+rise*dist(x,z)/depth
        for face in get_parts(polygon.intersection(Polygon([start,end,p,q]))):
            if face.area>.0001:
                faces.append((face,height))
    return faces


def mesh(poly, tags, top, base):
    # Positive winding keeps window reveals on the outside of each section.
    poly = orient(poly, sign=1.)
    faces = roof_faces(poly,tags,top,base)
    planes = []
    # Insert ridge intersections into the outer wall too. No gable gaps.
    boundary = poly.exterior
    rim = {}
    for face,height in faces:
        vertices = []
        for x,z in list(face.exterior.coords)[:-1]:
            pt = [round(x,3),round(z,3),round(height(x,z),3)]
            vertices.extend(pt)
            position = Point(x,z)
            if boundary.distance(position)<.0001:
                rim[round(boundary.project(position),4)] = pt
        planes.append(vertices)
    wall = [v for _,pt in sorted(rim.items()) for v in pt]
    return [base,tags.get('building:colour',''),tags.get('roof:colour',''),
            tags.get('building:material',''),tags.get('roof:material',''),wall,planes]


def outline_candidates(parts):
    # Only open world cells near the sparse parts. The point of ownership
    # can be on the other side of a 1 km cell boundary.
    cells = set()
    for poly,*_ in parts:
        x,z = poly.exterior.coords[0]
        for i in range(int(x//1024)-1,int(x//1024)+2):
            for j in range(int(z//1024)-1,int(z//1024)+2):
                cells.add(f'{i}_{j}')
    folder = data/'enriched'
    index = json.loads((folder/'world.json').read_bytes())
    with (folder/'world.pack').open('rb') as file:
        for k in sorted(cells):
            if k not in index:
                continue
            offset,n = index[k]
            file.seek(offset)
            for f in json.loads(gzip.decompress(file.read(n))):
                if f[0]=='b' and (len(f)<4 or f[3] not in ('roof','carport')):
                    yield f[2]


def collect():
    parts = []
    ways = osmium.FileProcessor(data/'kerala.osm.pbf').with_locations().with_filter(osmium.filter.KeyFilter('building:part'))
    for way in ways:
        if not way.is_way() or not way.is_closed() or len(way.nodes)<4:
            continue
        t = dict(way.tags)
        if t.get('building:part')=='no' or t.get('indoor'):
            continue
        top = number(t.get('height'), number(t.get('building:levels'),0)*3.2)
        base = number(t.get('min_height'), number(t.get('building:min_level'),0)*3.2)
        if t.get('building:part')=='roof' and not base:
            base = max(0,top-number(t.get('roof:height'),0)-.18)
        if not 0<=base<top<=250 or any(not n.location.valid() for n in way.nodes):
            continue
        polygon = Polygon([point(n) for n in way.nodes])
        if polygon.is_valid and polygon.area>.25:
            parts.append((polygon,t,top,base))
    tree = STRtree([p[0] for p in parts])
    matches = {}
    for ring in outline_candidates(parts):
        outline = Polygon(list(zip(ring[::2],ring[1::2])))
        indices = tree.query(outline)
        if not len(indices) or not outline.is_valid:
            continue
        for i in indices:
            poly = parts[i][0]
            if outline.area>=poly.area*.95 and outline.buffer(.25).covers(poly):
                if i not in matches or matches[i][0].area>outline.area:
                    matches[i] = (outline,tuple(ring))
    groups = defaultdict(list)
    for i,(_,ring) in sorted(matches.items()):
        groups[ring].append(parts[i])
    records = []
    for ring,items in groups.items():
        if len(items)<2:
            continue
        outline = Polygon(list(zip(ring[::2],ring[1::2])))
        ground = union_all([p for p,t,top,base in items if not base])
        covered = union_all([item[0] for item in items])
        if ground.intersection(outline).area<outline.area*.5 or covered.intersection(outline).area<outline.area*.85:
            continue
        records.append([ring,[mesh(*item) for item in items]])
    out = Path('frontend/public/parts.gz')
    out.write_bytes(gzip.compress(json.dumps(records,separators=(',',':'),allow_nan=False).encode(),mtime=0))
    print(len(records),'outlines with',sum(len(p) for _,p in records),'parts',out.stat().st_size,'bytes')


if __name__ == '__main__':
    collect()
