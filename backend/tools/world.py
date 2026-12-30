"""Compile the Kerala PBF to a spatial index of independently gzipped JSON cells."""
import gzip, json, math, re, time, sys
from collections import defaultdict,Counter
from pathlib import Path
import osmium
from shapely.geometry import Polygon, box, LineString
from shapely.ops import polygonize, unary_union, linemerge

data=Path("backend/data")
size=1024
cells=defaultdict(list)
hospitals=[]
coast=[]
counts=Counter()
def point(n):
    lat=n.lat
    return (round((n.lon-76)*111330*math.cos(math.radians(lat)),1),round((10-lat)*110610,1))
def number(s,default):
    match=re.match(r'\d+(?:\.\d+)?',s or '')
    return float(match.group()) if match else default
def emit(x,z,arr):
    cells[int(x//size),int(z//size)].append(arr)
    counts[arr[0]]+=1
def split_line(pts):
    # Repeat edge coordinates where a way is divided. Keep one owner per segment.
    group=[]
    key=None
    for a,b in zip(pts,pts[1:]):
        dx,dz=b[0]-a[0],b[1]-a[1]
        chunks=1+int(max(abs(dx),abs(dz))/75)
        for k in range(chunks):
            p=a if k==0 else (round(a[0]+dx*k/chunks,1),round(a[1]+dz*k/chunks,1))
            q=b if k+1==chunks else (round(a[0]+dx*(k+1)/chunks,1),round(a[1]+dz*(k+1)/chunks,1))
            if p==q:continue
            owner=(p[0]//size,p[1]//size)
            if key!=owner:
                if group:yield group
                key=owner
                group=list(p)
            group.extend(q)
    if group:yield group
def line(pts,props):
    for group in split_line(pts):emit(*group[:2],props+[group])
def area(poly,kind):
    if poly.is_empty:return
    if poly.geom_type!='Polygon':
        for p in getattr(poly,'geoms',[]):area(p,kind)
        return
    if poly.area<14:return
    if not poly.is_valid:
        area(poly.buffer(0),kind)
        return
    x,z,X,Z=poly.bounds
    if int(x//size)!=int((X-.001)//size) or int(z//size)!=int((Z-.001)//size):
        for i in range(math.floor(x/size),math.floor(X/size)+1):
            for j in range(math.floor(z/size),math.floor(Z/size)+1):
                piece=poly.intersection(box(i*size,j*size,(i+1)*size,(j+1)*size))
                if piece.area>=14:write_piece(piece,i,j,kind)
    else:write_piece(poly,int(x//size),int(z//size),kind)
def write_piece(poly,i,j,kind):
    if poly.geom_type!='Polygon':
        for p in getattr(poly,'geoms',[]):write_piece(p,i,j,kind)
    elif poly.area>=14:
        rings=[[round(c,1) for pt in list(r.coords)[:-1] for c in pt] for r in [poly.exterior,*poly.interiors]]
        emit(i*size+1,j*size+1,[kind,rings])
def poi(tags,p):
    if tags.get("amenity")=="hospital":
        hospitals.append([*p,tags.get('name','Hospital')])
    if tags.get("place") in ('city','town','village','suburb') and tags.get('name'):
        emit(*p,['p',*p,tags.get('name'),tags.get('name:ml','')])
def excluded_highway(tags):
    # A service area is a place. Its actual access ways are separate roads.
    road=tags.get('highway')
    return road in ('corridor','elevator','escalator','construction','proposed','planned','abandoned',
                    'platform','services','rest_area','bus_stop','emergency_access_point',
                    'traffic_island','separator') or (tags.get('area')=='yes' and road in ('raceway','yes'))

def mapped_height(value):
    match=re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*(m|meter|metre|ft|feet|')?\s*",value or '',re.I)
    if not match:
        return 0
    metres=float(match[1])*(.3048 if (match[2] or '').lower() in ('ft','feet',"'") else 1)
    return round(metres,1) if 0<metres<=250 else 0

def building_record(tags, ring, holes=()):
    height = mapped_height(tags.get('height')) or number(tags.get('building:levels'), 0)*3.2
    use = tags.get('amenity') or ('shop' if tags.get('shop') else tags['building'])
    meta = [use if use != 'yes' else '', tags.get('roof:shape') or tags.get('building:roof:shape',''), tags.get('building:colour',''),
            tags.get('roof:colour',''), tags.get('name',''), holes]
    while meta and not meta[-1]:
        meta.pop()
    return ['b', round(min(height,250),1), ring, *meta]

def run():
    fp=osmium.FileProcessor(data/'kerala.osm.pbf').with_locations().with_areas(osmium.filter.KeyFilter('natural','water','waterway','landuse'))
    fp.with_filter(osmium.filter.KeyFilter('amenity','place','highway','building','natural','waterway','landuse','water'))
    start=time.monotonic()
    for n,obj in enumerate(fp):
        if n%200000==0:print(n,round(time.monotonic()-start),dict(counts),flush=True)
        tags=obj.tags
        if obj.is_node():
            poi(tags,point(obj))
        elif obj.is_way():
            road=tags.get('highway')
            natural=tags.get('natural')
            stream=tags.get('waterway')
            building=tags.get('building')
            if not (road or building or natural=='coastline' or stream or tags.get("amenity")=="hospital"):continue
            pts=[point(a) for a in obj.nodes if a.location.valid()]
            if len(pts)<2:continue
            if tags.get("amenity")=="hospital":poi(tags,pts[0])
            if natural=='coastline':coast.append(LineString(pts))
            if building and len(pts)>=4 and building!='no':
                emit(*pts[0],building_record(tags,[c for p in pts[:-1] for c in p]))
            if stream in ('stream','canal','river','ditch','drain'):
                w=number(tags.get('width'),{'stream':2,'canal':5,'river':9,'drain':.7,'ditch':1}[stream])
                line(pts,['s',min(w,90)])
            if not road or excluded_highway(tags):continue
            typ=road.removesuffix('_link')
            main=typ in ('trunk','primary','motorway','secondary','tertiary')
            narrow=typ in ('path','footway','steps','pedestrian','bridleway','cycleway')
            w=number(tags.get('width'),number(tags.get('lanes'),0)*3.25 or (1.7 if narrow else 7 if main else 3 if typ in ('service','track') else 4.4))
            surface=tags.get('surface','')
            dirt=surface in ('dirt','ground','unpaved','sand','gravel','fine_gravel','earth','mud') or (not surface and typ=='track')
            flags=int(main)+2*int(dirt)+4*int(tags.get('bridge','no')!='no')+8*int(narrow)+16*int(tags.get('oneway') in ('yes','1','-1'))+32*int(tags.get('access') in ('private','no'))
            if tags.get('oneway')=='-1':pts.reverse()
            line(pts,['r',round(max(1,min(w,22)),1),flags,tags.get('name') or tags.get('ref',''),obj.id])
            counts['ways']+=1
        elif obj.is_area():
            if tags.get('natural')=='water' or tags.get('waterway')=='riverbank' or tags.get('landuse') in ('reservoir','basin'):kind='w'
            elif tags.get('natural') in ('wood','scrub') or tags.get('landuse')=='forest':kind='f'
            elif tags.get('landuse') in ('orchard','plantation','farmland','meadow','farm','paddy'):
                crop=tags.get('crop') or tags.get('trees') or tags.get('produce','')
                kind='t' if 'tea' in crop else 'i' if 'rice' in crop or 'paddy' in crop or tags.get('landuse')=='paddy' else 'a'
            elif tags.get('natural')=='beach':kind='e'
            elif tags.get('landuse') in ('retail','industrial','commercial','residential'):kind='u'
            else:continue
            for ring in obj.outer_rings():
                poly=Polygon([point(p) for p in ring],[[point(p) for p in inner] for inner in obj.inner_rings(ring)])
                area(poly.simplify(.75),kind)
    # Close open coastal runs to the west. Islands are handled as holes.
    runs=linemerge(coast)
    islands=[]
    water=[]
    for ln in getattr(runs,'geoms',[runs]):
        if ln.is_ring:
            islands.append(Polygon(ln).buffer(0))
        elif ln.length>1000:
            coords=list(ln.coords)
            west=min(p[0] for p in coords)-8000
            # Subdivide long coastlines into narrow bands to keep offshore coverage bounded.
            shape=Polygon(coords+[(west,coords[-1][1]),(west,coords[0][1])]).buffer(0)
            water.append(shape.intersection(ln.buffer(3300,quad_segs=2)))
    if water:area(unary_union(water).difference(unary_union(islands)).simplify(.8),'o')
    print('Saving',len(cells),len(hospitals),dict(counts),flush=True)
    index={}
    output=Path(sys.argv[1]) if len(sys.argv)>1 else data
    output.mkdir(exist_ok=True)
    with (output/'world.pack').open('wb') as f:
        for (i,j),features in sorted(cells.items()):
            payload=gzip.compress(json.dumps(features,ensure_ascii=False,separators=(',',':')).encode(),compresslevel=3,mtime=0)
            index[f'{i}_{j}']=[f.tell(),len(payload)]
            f.write(payload)
    (output/'world.json').write_text(json.dumps(index))
    (output/'hospitals.json').write_text(json.dumps(hospitals))
    (output/'counts.json').write_text(json.dumps(counts))
if __name__=='__main__':run()
