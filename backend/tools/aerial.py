"""Acquire the original Kerala OpenAerialMap scenes and retain their provenance."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json
import requests
import rasterio
from sentinel import get

data=Path('backend/data')
cache=data/'aerial'
cache.mkdir(exist_ok=True)

def acquire(meta):
    path=cache/(meta['_id']+'.tif')
    if path.exists():return
    url=meta['uuid']
    part=path.with_suffix('.tmp')
    size=meta['file_size']
    start=part.stat().st_size if part.exists() else 0
    with part.open('ab') as out:
        for offset in range(start,size,8*1024**2):
            out.write(get(url,offset,min(size,offset+8*1024**2)-1))
    if part.stat().st_size!=size:raise ValueError(url)
    with rasterio.open(part) as src:
        print(meta['title'],src.shape,src.bounds,src.overviews(1),flush=True)
    part.replace(path)

def catalog():
    meta=data/'aerial-meta.json'
    if not meta.exists():
        r=requests.get('https://api.openaerialmap.org/meta',params={'bbox':'74.85,8.17,77.42,12.80','limit':100},timeout=25)
        r.raise_for_status()
        meta.write_bytes(r.content)
    return [e for e in json.loads(meta.read_bytes())['results'] if e['properties'].get('license')=='CC-BY 4.0'
            and e['uuid'].startswith('https://oin-hotosm-temp.s3.') and e['uploaded_at'][:10]<='2026-12-26']

if __name__=='__main__':
    with ThreadPoolExecutor(5) as pool:
        list(pool.map(acquire,catalog()))
