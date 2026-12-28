"""Build the world map from the same Kerala extract and coordinates as the game."""
from collections import defaultdict
from pathlib import Path
import gzip, json
import osmium
from shapely.geometry import LineString
from shapely.ops import polygonize, linemerge, unary_union
from world import data, point

districts = {'Idukki','Wayanad','Alappuzha','Ernakulam','Kasaragod','Kannur',
             'Kozhikode','Malappuram','Palakkad','Thrissur','Kottayam',
             'Pathanamthitta','Kollam','Thiruvananthapuram'}
source = data/'kerala.osm.pbf'
members = defaultdict(list)
for r in osmium.FileProcessor(source, osmium.osm.RELATION).with_filter(osmium.filter.TagFilter(('admin_level','5'))):
    name=r.tags.get('name')
    if name in districts:
        for m in r.members:
            if m.type=='w' and m.role!='inner':
                members[name].append(m.ref)

def coords(line):
    return [round(v) for pt in line.coords for v in pt]

def ways(selector):
    return osmium.FileProcessor(source).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(selector)

boundaries={}
for w in ways(osmium.filter.IdFilter(set(i for ids in members.values() for i in ids))):
    pts=[point(n) for n in w.nodes if n.location.valid()]
    if len(pts)>1: boundaries[w.id]=LineString(pts)
result={'districts':{},'towns':[]}
polys=[]
for name,ids in members.items():
    parts=list(polygonize([boundaries[i] for i in ids if i in boundaries]))
    print(name,len(ids),len(parts),sum(p.area for p in parts)/1e6,flush=True)
    result['districts'][name]=[coords(p.exterior.simplify(55)) for p in parts if p.area>100000]
    polys.extend(parts)
state=unary_union(polys)
result['state']=[coords(p.exterior.simplify(40)) for p in getattr(state,'geoms',[state]) if p.area>100000]
classes={'trunk':'highways','motorway':'highways','primary':'major','secondary':'minor','tertiary':'local'}
lines=defaultdict(list)
tags=[('highway',k) for k in classes]+[('waterway','river'),('natural','coastline')]
for w in ways(osmium.filter.TagFilter(*tags)):
    pts=[point(n) for n in w.nodes if n.location.valid()]
    if len(pts)<2:continue
    kind=classes.get(w.tags.get('highway'),'rivers' if w.tags.get('waterway')=='river' else 'coast')
    lines[kind].append(LineString(pts))
for kind,group in lines.items():
    merged=linemerge(group)
    result[kind]=[coords(s.simplify(40 if kind!='coast' else 25)) for s in getattr(merged,'geoms',[merged]) if s.length>60]
    print(kind,len(result[kind]),flush=True)
for n in osmium.FileProcessor(source,osmium.osm.NODE).with_filter(osmium.filter.KeyFilter('place')):
    name=n.tags.get('name:en') or n.tags.get('name')
    rank={'city':1,'town':2,'village':3,'suburb':4,'neighbourhood':5,'hamlet':5,'locality':6}.get(n.tags.get('place'))
    if name and rank:
        result['towns'].append([*point(n),name,n.tags.get('name:ml',''),rank])
result['towns'].sort(key=lambda t:t[4])
assert len(result['districts'])==14 and all(result['districts'].values()),'Missing district polygons'
from lakes import lakes
result['lakes']=lakes()
payload=gzip.compress(json.dumps(result,separators=(',',':'),ensure_ascii=False).encode(),mtime=0)
Path('frontend/public/kerala.gz').write_bytes(payload)
print(len(payload),'bytes')
