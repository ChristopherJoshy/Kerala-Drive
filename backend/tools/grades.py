"""Bound DEM-induced spikes without changing mapped road coordinates.

Use the midpoint of the upper and lower Lipschitz envelopes on the connected
road graph. A shared junction has one height, even across streaming cells.
The limits are gameplay estimates, not surveyed vertical alignments.
"""
from pathlib import Path
import gzip,json,math,struct
import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra

data=Path('backend/data')
world=data/'enriched'
nodes={}
edges={}
def vertex(x,z):
    key=round(x*10),round(z*10)
    return nodes.setdefault(key,len(nodes))

with (world/'world.pack').open('rb') as f:
    for start,length in json.loads((world/'world.json').read_text()).values():
        f.seek(start)
        raw=gzip.decompress(f.read(length))
        if b'["r",' not in raw:continue
        for way in json.loads(raw):
            if way[0]!='r' or way[2]&8:continue
            path=way[5]
            grade=.095 if way[2]&1 else .165
            a=vertex(*path[:2])
            for i in range(2,len(path),2):
                b=vertex(*path[i:i+2])
                if a!=b:
                    edge=(min(a,b),max(a,b))
                    rise=grade*math.hypot(path[i]-path[i-2],path[i+1]-path[i-1])
                    edges[edge]=min(edges.get(edge,math.inf),rise)
                a=b
print(len(nodes),'vertices,',len(edges),'edges',flush=True)
points=np.array(list(nodes),dtype=np.int32)
del nodes
ab=np.array(list(edges),dtype=np.int32)
limits=np.fromiter(edges.values(),dtype=float)
del edges
raw=np.fromfile(data/'relief.bin',dtype='<i2')
left,top,w,h=map(int,raw[:4])
scale=256*4096  # zoom 12, as exported by relief.py
assert left>=2048 and top<2048
dem=raw[4:].reshape(h,w).cumsum(axis=1,dtype=np.int32)
def heights(pts):
    x,z=pts.T/10
    lat=np.deg2rad(10-z/110610)
    lon=76+x/(111330*np.cos(lat))
    a=(lon+180)*scale/360-left*256-.5
    b=(1-np.arcsinh(np.tan(lat))/np.pi)*(scale/2)-top*256-.5
    assert a.min()>=0 and a.max()<w-1 and b.min()>=0 and b.max()<h-1
    i=np.floor(a).astype(int).clip(0,w-2)
    j=np.floor(b).astype(int).clip(0,h-2)
    u,v=a-i,b-j
    return np.maximum(1.45,.25*((1-v)*((1-u)*dem[j,i]+u*dem[j,i+1])+v*((1-u)*dem[j+1,i]+u*dem[j+1,i+1])))
bed=np.concatenate([heights(p) for p in np.array_split(points,20)])
n=len(points)
def envelope(values):
    # One super-source edge per road node initializes the distance transform.
    row=np.concatenate((ab[:,0],ab[:,1],np.full(n,n,dtype=np.int32)))
    col=np.concatenate((ab[:,1],ab[:,0],np.arange(n,dtype=np.int32)))
    cost=np.concatenate((limits,limits,values))
    graph=csr_matrix((cost,(row,col)),shape=(n+1,n+1))
    return dijkstra(graph,indices=n,directed=True)[:n]
upper=envelope(bed)
lower=3200-envelope(3200-bed)
levels=(upper+lower)*.5
def excess(v):
    return int(np.count_nonzero(abs(v[ab[:,0]]-v[ab[:,1]])>limits+.011))
print('Grade violations',excess(bed),'->',excess(levels),flush=True)
assert not excess(levels)
dest=Path('frontend/public/grades.gz')
changed=np.flatnonzero(abs(bed-levels)>.004)
values=np.column_stack((points[changed],np.rint(levels[changed]*100))).astype('<i4')
ordered=values[np.lexsort((values[:,1],values[:,0]))]
dest.write_bytes(gzip.compress(ordered.tobytes(),compresslevel=5,mtime=0))
print(len(changed),'corrected elevations,',dest.stat().st_size,'bytes')
