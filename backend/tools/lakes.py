"""Extract simplified inland water rings for the driving atlas."""
from pathlib import Path
import json, gzip
from shapely.geometry import Polygon

data = Path("backend/data")
def lakes():
    rings=[]
    with (data/'world.pack').open('rb') as file:
        for start, length in json.loads((data/'world.json').read_text()).values():
            file.seek(start)
            raw=gzip.decompress(file.read(length))
            if b'["w",' not in raw:continue
            for f in json.loads(raw):
                if f[0]!='w':continue
                for path in f[1]:
                    p=Polygon(zip(path[::2],path[1::2]))
                    if p.area>=18000:
                        rings.append([round(c) for xy in p.exterior.simplify(32).coords for c in xy])
    return rings
if __name__=='__main__':
    path=Path('frontend/public/kerala.gz')
    overview=json.loads(gzip.decompress(path.read_bytes()))
    overview['lakes']=lakes()
    path.write_bytes(gzip.compress(json.dumps(overview,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
    print(len(overview['lakes']))
