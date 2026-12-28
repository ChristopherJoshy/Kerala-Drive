"""Build the delta-encoded elevation raster. Run from the repository root."""
import io, math, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
import requests
from PIL import Image

def xy(lon,lat):
    return int((lon+180)/360*2048),int((1-math.asinh(math.tan(math.radians(lat)))/math.pi)*1024)
left,top=xy(74.74,12.95)
right,bottom=xy(77.55,8.08)
cache=Path('backend/data/terrarium')
cache.mkdir(exist_ok=True)
grid=np.zeros(((bottom-top+1)*256,(right-left+1)*256),dtype='<i2')
def get(pos):
    x,y=pos
    path=cache/f'{x}_{y}.png'
    for attempt in range(4):
        try:
            if not path.exists():
                r=requests.get(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/11/{x}/{y}.png',timeout=15)
                r.raise_for_status()
                im=Image.open(io.BytesIO(r.content)).convert('RGB')
                path.write_bytes(r.content)
            else: im=Image.open(path).convert('RGB')
            p=np.asarray(im,dtype=np.int32)
            heights=p[:,:,0]*256+p[:,:,1]-32768+p[:,:,2]/256
            i,j=(y-top)*256,(x-left)*256
            grid[i:i+256,j:j+256]=np.round(heights.clip(-20,3200)*4)
            return
        except Exception:
            if attempt==3:raise
            time.sleep(1+attempt)
with ThreadPoolExecutor(9) as pool:
    list(pool.map(get,[(x,y) for x in range(left,right+1) for y in range(top,bottom+1)]))
print(left,top,grid.shape,grid.max())
grid[:,1:]=np.diff(grid,axis=1)
with open('backend/data/elevation.bin','wb') as f:
    f.write(np.array([left,top,grid.shape[1],grid.shape[0]],dtype='<i2').tobytes())
    f.write(grid.tobytes())
