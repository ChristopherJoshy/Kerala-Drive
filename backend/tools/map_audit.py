"""Compare the current OSM snapshot to the enriched road and building cells.

Run from the repository root with backend/.venv/Scripts/python backend/tools/map_audit.py.
The optional JSON report stays with the local input data. No network access.
"""
from collections import Counter, defaultdict
from pathlib import Path
import gzip
import json
import math
import struct

import osmium
import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components
from world import data, point, split_line, building_record, excluded_highway
from navigation import classes

public = Path('frontend/public')
samples = {
    'Thampanoor': (8.487981, 76.951975),
    'Edappally': (10.027209, 76.308122),
    'Palai': (9.71359, 76.67908),
    'Alappuzha': (9.49807, 76.33885),
    'Munnar': (10.08890, 77.05950),
    'Lakkidi': (11.51210, 76.01830),
    'Kasaragod': (12.49956, 74.98694)
}


def extract(excluded, surveys):
    roads, features = defaultdict(list), Counter()
    buildings = {}
    regions = {}
    for name,(lat,lon) in samples.items():
        x,z=(lon-76)*111330*math.cos(math.radians(lat)),(10-lat)*110610
        regions[name] = (math.floor(x/1024), math.floor(z/1024))
    by_region = {name:Counter() for name in samples}
    index = json.loads((data/'enriched/world.json').read_bytes())
    with (data/'enriched/world.pack').open('rb') as f:
        for key,(offset,size) in index.items():
            i,j=map(int,key.split('_'))
            here=[name for name,(x,z) in regions.items() if abs(i-x)<=1 and abs(j-z)<=1]
            f.seek(offset)
            for item in json.loads(gzip.decompress(f.read(size))):
                kind=item[0]
                features[kind]+=1
                if kind=='r':
                    roads[item[4]].append((item[2],item[5]))
                    if item[4] in excluded:
                        features['filtered_segments']+=1
                        continue
                if kind=='b' and (item[1] or any(item[4:7]) or tuple(item[2]) in surveys):
                    buildings.setdefault(tuple(item[2]),[]).append(item)
                for name in here:
                    by_region[name][kind]+=1
                    if kind=='r' and item[2]&4:
                        by_region[name]['bridge']+=1
    return roads,features,buildings,by_region


def connectivity():
    with gzip.open(public/'navigation.gz') as f:
        version,n,m,k=struct.unpack('<4I',f.read(16))
        assert version==1
        f.seek(8*n,1)
        a,b=np.frombuffer(f.read(8*m),dtype='<u4').reshape(2,m)
        f.seek(4*(m+1+k),1)
        flags=np.frombuffer(f.read(),dtype='u1')
        assert len(flags)==m and a.max()<n and b.max()<n
        two_way=(flags&128)==0
        u,v=np.r_[a,b[two_way]],np.r_[b,a[two_way]]
        g=csr_matrix((np.ones(len(u),dtype='u1'),(u,v)),shape=(n,n))
        count,groups=connected_components(g,connection='strong')
        counts=np.bincount(groups)
        main=counts.argmax()
        assert np.array_equal((flags&32)!=0,(groups[a]!=main)|(groups[b]!=main))
        return dict(nodes=n,links=m,one_way=int((~two_way).sum()),bridges=int(((flags&64)!=0).sum()),
                    strongly_connected=count,largest_component=int(counts[main]),non_returnable_links=int(((flags&32)!=0).sum()))


def audit():
    excluded=set(json.loads(gzip.decompress((public/'complexes.gz').read_bytes()))['indoor'])
    surveys={tuple(row[0]):row[-1] for row in json.loads(gzip.decompress((public/'architecture.gz').read_bytes()))}
    roads,features,buildings,regions=extract(excluded,surveys)
    print(len(roads),'packed way IDs',features,regions,flush=True)
    highway=defaultdict(Counter)
    diff=[]
    source=osmium.FileProcessor(data/'kerala.osm.pbf').with_locations()
    for way in source.with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter('highway')):
        t=way.tags
        kind=t['highway']
        c=highway[kind]
        c['source']+=1
        actual=roads.pop(way.id,[])
        c['packed']+=bool(actual)
        if excluded_highway(t):
            assert not actual or way.id in excluded, way.id
            c['filtered']+=1
            continue
        pts=[point(n) for n in way.nodes if n.location.valid()]
        if t.get('oneway')=='-1':
            pts.reverse()
        expected=list(split_line(pts))
        if not expected:
            c['degenerate']+=1
            continue
        assert way.id not in excluded, way.id
        if kind.removesuffix('_link') in classes:
            if any(t.get(k) in ('no','private','agricultural','forestry','customers')
                   for k in ('access','vehicle','motor_vehicle','motorcar')):
                c['restricted']+=1
            else:
                c['route_class']+=1
        c['seams']+=len(expected)-1
        if not actual:
            c['missing']+=1
        if sorted(expected)!=sorted(line for _,line in actual):
            c['changed']+=1
            diff.append([way.id,kind,len(expected),len(actual)])
        if any(bool(flags&4)!=(t.get('bridge','no')!='no') for flags,_ in actual):
            c['bridge_changed']+=1
    print('Highways',sum(highway.values(),Counter()),'unexpected IDs',len(roads),'diff',diff[:12],flush=True)
    tags,shapes,checks=Counter(),Counter(),Counter()
    source=osmium.FileProcessor(data/'kerala.osm.pbf').with_locations()
    keys=['height','building:levels','roof:shape','roof:colour','building:colour','roof:color','building:color',
          'building:height','roof:material','building:material','roof:height','roof:orientation',
          'roof:angle','roof:direction','roof:levels','roof:type','building:roof:shape','building:roof:colour']
    for way in source.with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter(*keys)):
        t=way.tags
        if t.get('building','no')=='no' or len(way.nodes)<4:
            continue
        for key in keys:
            if t.get(key):tags[key]+=1
        if t.get('roof:shape'):shapes[t['roof:shape']]+=1
        ring=[v for n in list(way.nodes)[:-1] if n.location.valid() for v in point(n)]
        expected=building_record(t,ring)
        if not (expected[1] or any(expected[4:7])):continue
        checks['tagged']+=1
        actual=buildings.get(tuple(ring))
        if actual is None:
            checks['missing']+=1
            continue
        extra=surveys.get(tuple(ring),{})
        for i,key in ((1,'height'),(4,'roof:shape'),(5,'building:colour'),(6,'roof:colour')):
            if len(expected)>i and expected[i]:
                checks[key]+=1
                values=[item[i] if len(item)>i else None for item in actual]
                if i==1 and 'height' in extra:
                    # Duplicate school outlines can carry one floor-count
                    # estimate and one explicit ground-to-peak measurement.
                    if not t.get('height') and extra.get('measured') and expected[i]!=extra['height']:
                        checks['shared_ring_height_override']+=1
                        continue
                    values=[extra['height']]
                if i==4 and 'shape' in extra:
                    values=[extra['shape']]
                if expected[i] not in values:
                    print('Changed building',way.id,key,expected[i],values,flush=True)
                    checks[key+'_changed']+=1
    print('Buildings',checks,tags,shapes,flush=True)
    graph=connectivity()
    print('Routing',graph,flush=True)
    report=dict(highway=highway,unexpected=len(roads),changed=diff,features=features,regions=regions,
                attributes=tags,roof_shapes=shapes,buildings=checks,graph=graph)
    (data/'map_audit.json').write_text(json.dumps(report,indent=2,sort_keys=True),encoding='utf8')
    if checks['missing'] or any(key.endswith('_changed') for key in checks):
        raise ValueError('Check building import differences in backend/data/map_audit.json')
    if diff or roads or any(c['bridge_changed'] for c in highway.values()):
        raise ValueError('Check road import differences in backend/data/map_audit.json')


if __name__=='__main__':
    audit()
