"""Sample Meta/WRI CHMv2 into 4 m world cells. 255 means unobserved."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor, as_completed
import struct
import gzip

import numpy as np
import requests
from rasterio.io import MemoryFile

from sentinel import get
from imagery_index import publish

root = Path("backend/data")
cache = root / "canopy-source"
cache.mkdir(exist_ok=True)
cover = root / "cover"
server = "https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm/"


def quadkey(x, y):
    return "".join(str(((x >> i) & 1) + 2*((y >> i) & 1)) for i in range(9, -1, -1))


def coordinates(x, z):
    lat = np.radians(10-z/110610)
    lon = 76 + x/(111330*np.cos(lat))
    return (lon+180)*1024/360, 512*(1-np.arcsinh(np.tan(lat))/np.pi)


def overview_end(data):
    # COGs store smaller overviews and their validity masks first. Stop
    # before the expensive 2x and full-resolution bands.
    if data[:4] != b"II*\0":
        raise ValueError("Invalid canopy TIFF")
    pos = struct.unpack_from("<I", data, 4)[0]
    ends = []
    while pos:
        n = struct.unpack_from("<H", data, pos)[0]
        tags = {}
        for j in range(n):
            k, t, s, v = struct.unpack_from("<HHII", data, pos+2+12*j)
            tags[k] = (t, s, v)
        if tags[256][2] == 8192:
            if tags[324][:2] != (4, 256) or tags[325][:2] != (4, 256):
                raise ValueError("Unknown tile layout")
            offsets = struct.unpack_from("<256I", data, tags[324][2])
            sizes = struct.unpack_from("<256I", data, tags[325][2])
            ends.append(max(a+b for a, b in zip(offsets, sizes)) + 4)
        pos = struct.unpack_from("<I", data, pos+2+n*12)[0]
    if len(ends) != 2 or max(ends) > 96*1024**2:
        raise ValueError("Missing canopy or mask overview")
    return max(ends)


def fetch(tile):
    x, y = tile
    key = quadkey(x, y)
    path = cache / (key + ".npy")
    if path.exists():
        return
    url = server + key + ".tif"
    try:
        data = bytearray(get(url, 0, 131071))
    except requests.HTTPError as error:
        # Some coastal cells straddle a quad with no published data.
        # Preserve observations on the landward side of the seam.
        if error.response.status_code != 404:
            raise
        print("No published canopy quad", key, flush=True)
        return
    end = overview_end(data)
    while len(data) < end:
        data.extend(get(url, len(data), min(end, len(data)+8388608)-1))
    with MemoryFile(bytes(data)) as mem, mem.open(overview_level=1) as src:
        if src.shape != (8192, 8192) or src.crs.to_epsg() != 3857:
            raise ValueError("Unexpected projection")
        heights = src.read(1, masked=True).filled(255)
    tmp = path.with_suffix(".tmp")
    with tmp.open("wb") as file:
        np.save(file, heights)
    tmp.replace(path)


def bake(i, j, tiles):
    p = (np.arange(1024)+.5)*4
    u, v = coordinates(i*4096+p[None, :], j*4096+p[:, None])
    v = np.broadcast_to(v, u.shape)
    grid = np.full(u.shape, 255, np.uint8)
    for a, b in tiles:
        source = cache / (quadkey(a, b)+".npy")
        if not source.exists():
            continue
        arr = np.load(source, mmap_mode="r")
        mask = (u >= a) & (u < a+1) & (v >= b) & (v < b+1)
        grid[mask] = arr[((v[mask]-b)*8192).astype(int), ((u[mask]-a)*8192).astype(int)]
    path = cover / f"chm-{i}_{j}.gz"
    temp = path.with_suffix(".part")
    temp.write_bytes(gzip.compress(grid.tobytes(), compresslevel=1, mtime=0))
    temp.replace(path)


def main():
    work = {}
    for name in sorted(cover.glob("ob23-*.gz")):
        cell = name.stem[5:]
        if (cover / f"chm-{cell}.gz").exists():
            continue
        i, j = map(int, cell.split("_"))
        work[i, j] = {(int(u), int(v)) for x in [i, i+1] for z in [j, j+1]
                      for u, v in [coordinates(x*4096, z*4096)]}
    tiles = set().union(*work.values())
    ready = set()
    def priority(tile):
        return min(np.hypot(*(coordinates(x,z)-np.array(tile)-.5)) for x,z in
                   [(74647,32418),(33753,-3010),(44195,61447),(122000,-11000),(62342,-31502)])
    print(len(tiles), "sources for", len(work), "grids", flush=True)
    with ThreadPoolExecutor(5) as pool:
        tasks = {pool.submit(fetch, tile): tile for tile in sorted(tiles, key=priority)}
        for task in as_completed(tasks):
            tile = tasks[task]
            try:
                task.result()
            except Exception as err:
                print("Retry on next run", tile, str(err), flush=True)
                continue
            ready.add(tile)
            for cell in list(work):
                if work[cell] <= ready:
                    bake(*cell, work.pop(cell))
            print(tile, len(ready), "sources ready,", len(work), "grids left", flush=True)
    publish()
    if work:
        raise RuntimeError(f"{len(work)} missing canopy grids")


if __name__ == "__main__":
    main()
