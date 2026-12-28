"""Sample Google Open Buildings Temporal 2023 into local 4 m height grids.

Read only band 2 of the 4 m overview. The full 0.5 m TIFF includes fractional
counts and presence and is much larger than the effective sensor resolution.
"""
import gzip
import json
import math
import struct
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import numpy as np
import requests
from pyproj import Transformer
from rasterio.io import MemoryFile

from sentinel import get
from imagery_index import publish

data = Path("backend/data")
cache = data / "height-source"
cache.mkdir(exist_ok=True)
output = data / "cover"
server = "https://storage.googleapis.com/open-buildings-temporal-data/v1/"
utm = Transformer.from_crs(4326, 32643, always_xy=True)


def overview(url):
    # The manifest uses the same TIFF layout for all Kerala cells. Locate
    # the IFD by size and relocate its planar tile pointers into a small
    # memory file, leaving floating-point predictor decoding to GDAL.
    header = bytearray(get(url, 0, 98303))
    if not header.startswith(b"II*\x00"):
        raise ValueError("Unsupported TIFF format")
    pos = struct.unpack_from("<I", header, 4)[0]
    while pos:
        n = struct.unpack_from("<H", header, pos)[0]
        tags = {}
        for i in range(n):
            key, dtype, size, value = struct.unpack_from("<HHII", header, pos+2+i*12)
            tags[key] = dtype, size, value
        tail = pos+2+12*n
        if tags[256][2] == 3125 and tags[257][2] == 3125:
            break
        pos = struct.unpack_from("<I", header, tail)[0]
    if not pos or tags[284][2] != 2 or tags[324][:2] != (4, 147) or tags[325][:2] != (4, 147):
        raise ValueError("Missing 4 m height overview")
    offsets = struct.unpack_from("<147I", header, tags[324][2])[49:98]
    sizes = struct.unpack_from("<147I", header, tags[325][2])[49:98]
    start = min(offsets)
    end = max(a+b for a, b in zip(offsets, sizes))
    if start < len(header) or end-start > 48*1024**2:
        raise ValueError("Invalid tile offsets")
    block = get(url, start, end-1)
    struct.pack_into("<I", header, 4, pos)
    struct.pack_into("<I", header, tail, 0)
    new = [a-start+len(header) for a in offsets]
    struct.pack_into("<147I", header, tags[324][2], *(new*3))
    struct.pack_into("<147I", header, tags[325][2], *(sizes*3))
    with MemoryFile(bytes(header)+block) as mem, mem.open() as raster:
        return raster.read(2)


def sources():
    manifest = cache / "manifest.json"
    if not manifest.exists():
        resp = requests.get(server+"manifests/3b_EPSG_32643_2023_06_30.json", timeout=30)
        resp.raise_for_status()
        manifest.write_bytes(resp.content)
    meta = json.loads(manifest.read_bytes())
    if meta['bands'][1]['id'] != 'building_height':
        raise ValueError("Unrecognised height product")
    for source in meta["tilesets"][0]["sources"]:
        a = source["affineTransform"]
        if a["scaleX"] != .5 or a["scaleY"] != -.5 or source["dimensions"] != dict(width=25000, height=25000):
            raise ValueError("Unrecognised source grid")
        url = (meta["uriPrefix"] + source["uris"][0]).replace("gs://", "https://storage.googleapis.com/")
        yield int(a["translateX"]), int(a["translateY"]), url


def fetch(tile):
    x, y, url = tile
    path = cache / f"{x}_{y}.npy"
    if not path.exists():
        values = overview(url)
        grid = np.where(np.isfinite(values) & (values >= 2), np.clip(np.rint(values*2), 0, 255), 0).astype('uint8')
        tmp = path.with_suffix(".tmp")
        with tmp.open("wb") as file:
            np.save(file, grid)
        tmp.replace(path)
    return path


def project(x, z):
    lat = 10-z/110610
    return utm.transform(76+x/(111330*math.cos(math.radians(lat))), lat)


def bake(key, tiles):
    i, j = key
    # UTM is locally affine to subpixel precision within one 4 km grid.
    x, z = i*4096, j*4096
    base = project(x, z)
    east, south = project(x+4096, z), project(x, z+4096)
    t = (np.arange(1024)+.5)/1024
    u, v = [base[k]+(east[k]-base[k])*t[None, :]+(south[k]-base[k])*t[:, None] for k in (0, 1)]
    grid = np.zeros((1024, 1024), dtype=np.uint8)
    for X, Y, _ in tiles:
        src = np.load(cache / f"{X}_{Y}.npy", mmap_mode='r')
        valid = (X <= u) & (u < X+12500) & (Y-12500 < v) & (v <= Y)
        grid[valid] = src[((Y-v[valid])/4).astype('int32'), ((u[valid]-X)/4).astype('int32')]
    path = output / f"ob23-{i}_{j}.gz"
    tmp = path.with_suffix('.part')
    tmp.write_bytes(gzip.compress(grid.tobytes(), compresslevel=2, mtime=0))
    tmp.replace(path)


def main():
    cells = {tuple(int(v)//4 for v in k.split("_")) for k in json.loads((data/"enriched/world.json").read_bytes())}
    tiles = [(x, y, url) for x, y, url in sources() if 430000 < x < 820000 and 840000 < y < 1500000]
    important = [(74647,32418),(33753,-3010),(44195,61447),(122000,-11000),(62342,-31502)]
    def priority(k):
        return min(math.hypot((k[0]+.5)*4096-x, (k[1]+.5)*4096-z) for x,z in important)
    work = {}
    for key in sorted(cells, key=priority):
        if (output / f"ob23-{key[0]}_{key[1]}.gz").exists():
            continue
        u, v = project((key[0]+.5)*4096, (key[1]+.5)*4096)
        work[key] = [t for t in tiles if t[0]-2200 < u < t[0]+14700 and t[1]-14700 < v < t[1]+2200]
        if not work[key]:
            raise ValueError(f"No source for {key}")
    todo = dict.fromkeys(t for group in work.values() for t in group)
    print(len(todo), "source tiles for", len(work), "grids", flush=True)
    ready = set()
    errors = []
    with ThreadPoolExecutor(5) as pool:
        tasks = {pool.submit(fetch, tile):tile for tile in todo}
        for f in as_completed(tasks):
            try:
                f.result()
            except Exception as e:
                errors.append((tasks[f], str(e)))
                print("Retry on next run", errors[-1], flush=True)
                continue
            ready.add(tasks[f])
            for key in list(work):
                if all(t in ready for t in work[key]):
                    bake(key, work.pop(key))
            if len(ready)%10 == 0:
                publish()
                print(len(ready), "sources read,", len(work), "grids left", flush=True)
    publish()
    if work:
        raise RuntimeError(f"{len(errors)} source failures, {len(work)} grids left")
    print(len(cells), "grids ready", flush=True)


if __name__ == "__main__":
    main()
