"""Export mapped signals, crossings, fuelling stops and bus stops."""
import osmium,json,gzip
from pathlib import Path
from world import point,data
items=[]
types=['traffic_signals','crossing','bus_stop','stop','give_way']
for node in osmium.FileProcessor(data/'kerala.osm.pbf',osmium.osm.NODE).with_filter(osmium.filter.TagFilter(*[('highway',k) for k in types],('amenity','fuel'),('amenity','charging_station'))):
    k=node.tags.get('highway') or node.tags.get('amenity')
    if k=='crossing' and node.tags.get('crossing')=='traffic_signals':k='traffic_signals'
    x,z=point(node)
    items.append([x,z,k,node.tags.get('name','')])
from collections import Counter
print(Counter(a[2] for a in items))
Path('frontend/public/stops.gz').write_bytes(gzip.compress(json.dumps(items,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
