"""Supplement only missing OSM footprints with Microsoft Global ML Building Footprints."""
import csv,gzip,json,math,shutil
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from collections import defaultdict
import requests

root=Path('backend/data')
cache=root/'microsoft'
cache.mkdir(exist_ok=True)
links=root/'dataset-links.csv'
if not links.exists():
    res=requests.get('https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv', timeout=40)
    res.raise_for_status()
    links.write_bytes(res.content)
def quadkey(cell):
    i,j=map(int,cell.split('_'))
    lat=10-(j+.5)*1024/110610
    lon=76+(i+.5)*1024/(111330*math.cos(math.radians(lat)))
    x=int((lon+180)*512/360)
    y=int((1-math.asinh(math.tan(math.radians(lat)))/math.pi)*256)
    return ''.join(str((x>>i&1)+2*(y>>i&1)) for i in range(8,-1,-1))
cells=json.loads((root/'world.json').read_text())
keys=set(map(quadkey,cells))
sources=[r for r in csv.DictReader(links.open()) if r['Location']=='India' and r['QuadKey'] in keys]
def acquire(src):
    path=cache/(src['QuadKey']+'.gz')
    if not path.exists():
        tmp=path.with_suffix('.part')
        with requests.get(src['Url'],stream=True,timeout=80) as resp:
            resp.raise_for_status()
            with tmp.open('wb') as f:shutil.copyfileobj(resp.raw,f)
        tmp.replace(path)
    print(path.name,path.stat().st_size,flush=True)
    return path
with ThreadPoolExecutor(5) as pool: files=list(pool.map(acquire,sources))
out=Path('frontend/public/buildings')
out.mkdir(exist_ok=True)
def point(lon,lat):
    return [round((lon-76)*111330*math.cos(math.radians(lat)),1),round((10-lat)*110610,1)]
areas=defaultdict(list)
count=0
for path in files:
    with gzip.open(path) as src:
        for line in src:
            obj=json.loads(line)
            if obj['geometry']['type']!='Polygon':continue
            poly=obj['geometry']['coordinates'][0][:-1]
            if not 3<=len(poly)<36:continue
            x,z=point(*poly[0])
            k=f'{int(x//1024)}_{int(z//1024)}'
            if k not in cells:continue
            conf=obj['properties'].get('confidence',-1)
            if conf is not None and 0<conf<.76:continue
            p=[v for pt in poly for v in point(*pt)]
            height=obj['properties'].get('height',0) or 0
            areas[k].append(['b',round(height,1) if 2.5<height<100 else 0,p])
            count+=1
    print('processed',path.name,count,flush=True)
print('candidates',count,flush=True)
# Spatial checks in the client reject conflicts with the current road width,
# water, buildings in adjacent cells and any newer map data.
index=[]
for k,features in areas.items():
    (out/(k+'.gz')).write_bytes(gzip.compress(json.dumps(features,separators=(',',':')).encode(),compresslevel=3,mtime=0))
    index.append(k)
(out/'index.json').write_text(json.dumps(index,separators=(',',':')))
print('tiles',len(index),flush=True)
