"""Extract the mapped waterfalls and attach watercourse orientation where available."""
import gzip,json,math,osmium
from world import data,point,number
from pathlib import Path
falls=[]
fp=osmium.FileProcessor(data/'kerala.osm.pbf').with_locations().with_filter(osmium.filter.TagFilter(('waterway','waterfall'),('natural','waterfall')))
for w in fp:
    if w.is_node():
        x,z=point(w)
    elif w.is_way():
        points=[point(p) for p in w.nodes if p.location.valid()]
        if not points:continue
        x,z=points[len(points)//2]
    else:continue
    name=w.tags.get('name:en') or w.tags.get('name','')
    height=number(w.tags.get('height'),0)
    if w.id==2013145760:height=24
    falls.append([x,z,name,height])
Path('frontend/public/falls.gz').write_bytes(gzip.compress(json.dumps(falls,ensure_ascii=False).encode(),mtime=0))
print(len(falls),[f for f in falls if f[3]])
