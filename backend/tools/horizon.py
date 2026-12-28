"""Compact statewide land cover for the distant terrain, independent of tile loads."""
from pathlib import Path
import gzip
import numpy as np

# 64 m samples are taken at the exact positions of the two outer terrain grids.
# Keep cells sparse and sorted. Each record has two signed 16-bit indices.
src = Path('backend/data/cover')
dest = Path('frontend/public/horizon.gz')
k = np.arange(64)*400//64
count = 0
with gzip.open(dest, 'wb', compresslevel=5) as f:
    for tile in sorted(src.glob('*.gz')):
        a = np.frombuffer(gzip.decompress(tile.read_bytes()),dtype=np.uint8).reshape(400,400)
        f.write(np.array(tile.stem.split('_'),dtype='<i2').tobytes())
        f.write(a[np.ix_(k,k)].tobytes())
        count += 1
print(count,'cover grids',dest.stat().st_size,'bytes')
