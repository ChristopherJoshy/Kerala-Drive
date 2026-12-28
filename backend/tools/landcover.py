"""Sample ESA WorldCover 2021 v200 into compact 10 m land-class grids."""
import gzip,json,math,shutil
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import requests
import rasterio
from rasterio.windows import Window
import numpy as np

data=Path('backend/data')
source=data/'cover-source'
output=data/'cover'
source.mkdir(exist_ok=True)
output.mkdir(exist_ok=True)
def acquire(pos):
    lat,lon=pos
    name=f'ESA_WorldCover_10m_2021_v200_N{lat:02d}E{lon:03d}_Map.tif'
    path=source/name
    if not path.exists():
        temp=path.with_suffix('.part')
        url='https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/'+name
        with requests.get(url,stream=True,timeout=70) as r:
            r.raise_for_status()
            with temp.open('wb') as f:shutil.copyfileobj(r.raw,f)
            if temp.stat().st_size!=int(r.headers['content-length']):raise ValueError(name)
        temp.replace(path)
    print(name,flush=True)
    return pos,path
with ThreadPoolExecutor(4) as pool:
    files=dict(pool.map(acquire,[(lat,lon) for lat in (6,9,12) for lon in (72,75)]))
src={k:rasterio.open(p) for k,p in files.items()}
keys={tuple(int(v)//4 for v in k.split('_')) for k in json.loads((data/'world.json').read_text())}
for i,j in sorted(keys):
    # Raster aligned with 4x4 source cells. One byte per 10.24 m sample.
    x=i*4096+(np.arange(400)+.5)*10.24
    z=j*4096+(np.arange(400)+.5)*10.24
    lat=10-z[:,None]/110610
    lon=76+x[None,:]/(111330*np.cos(np.radians(lat)))
    grid=np.zeros((400,400),dtype='uint8')
    for y in range(math.floor(lat.min()/3)*3,math.floor(lat.max()/3)*3+1,3):
        for a in range(math.floor(lon.min()/3)*3,math.floor(lon.max()/3)*3+1,3):
            if (y,a) not in src:continue
            raster=src[(y,a)]
            u=((lon-a)*raster.width/3).astype('int32')
            v=((y+3-lat)*raster.height/3).astype('int32')
            good=(u>=0)&(u<raster.width)&(v>=0)&(v<raster.height)
            if not good.any():continue
            us=u[good]
            vs=np.broadcast_to(v,u.shape)[good]
            x0,z0=int(us.min()),int(vs.min())
            block=raster.read(1,window=Window(x0,z0,int(us.max())-x0+1,int(vs.max())-z0+1))
            grid[good]=block[vs-z0,us-x0]
    (output/f'{i}_{j}.gz').write_bytes(gzip.compress(grid.tobytes(),compresslevel=3,mtime=0))
for f in src.values():f.close()
print(len(keys),'grids')
