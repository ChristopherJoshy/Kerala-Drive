"""Bake ESA Sentinel-2 annual reflectance into 16 m, world-aligned terrain tiles.

Only the 2x overview of each one-degree COG is needed. Read the TIFF block
table first, then request the overview ranges, never the full-size base layer.
"""
import gzip
import json
import math
from pathlib import Path
import struct
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import rasterio
import requests
from imagery_index import publish

data = Path("backend/data")
cache = data / "sentinel"
server = "https://esa-worldcover-s2.s3.eu-central-1.amazonaws.com/rgbnir/2021/"
cache.mkdir(exist_ok=True)


def get(url, start, end):
    for attempt in range(5):
        try:
            r = requests.get(url, headers={"Range": f"bytes={start}-{end}"}, timeout=60)
            r.raise_for_status()
            if (r.status_code != 206 or not r.headers.get("Content-Range","").startswith(f"bytes {start}-{end}/")
                    or len(r.content) != end - start + 1):
                raise ValueError("Unexpected Sentinel-2 byte range")
            return r.content
        except (requests.RequestException, ValueError) as error:
            if isinstance(error, requests.HTTPError) and error.response.status_code == 404:
                raise
            if attempt == 4:
                raise
            time.sleep(2 + attempt)


def acquire(coord):
    lat, lon = coord
    name = f"N{lat:02}E{lon:03}"
    path = cache / (name + ".overview.tif")
    if not path.exists():
        url = f"{server}N{lat:02}/ESA_WorldCover_10m_2021_v200_{name}_S2RGBNIR.tif"
        header = get(url, 0, 32767)
        if not header.startswith(b"II*\x00"):
            raise ValueError("Unexpected TIFF format " + name)
        offset = struct.unpack_from("<I", header, 4)[0]
        count = struct.unpack_from("<H", header, offset)[0]
        tags = dict()
        for n in range(count):
            key, dtype, size, value = struct.unpack_from("<HHII", header, offset+2+n*12)
            tags[key] = (dtype, size, value)
        dtype, size, value = tags[324]
        if dtype != 4 or size < 2 or tags[256][2] != 12000:
            raise ValueError("Unexpected COG dimensions")
        stop = min(struct.unpack_from("<" + "I"*size, header, value))
        part = path.with_suffix(".tmp")
        with part.open("wb") as out:
            out.write(header)
            step = 16 * 1024**2
            for start in range(len(header), stop, step):
                out.write(get(url, start, min(start + step, stop) - 1))
        with rasterio.open(part, overview_level=0) as src:
            if src.shape != (6000, 6000) or src.count != 4:
                raise ValueError("Unexpected overview " + name)
            print(name, stop, src.read(window=((2950,3050),(2950,3050))).mean(axis=(1,2)), flush=True)
        part.replace(path)
    return coord, path


def sources():
    coords = set()
    for k in json.loads((data / "enriched/world.json").read_bytes()):
        i, j = map(int, k.split("_"))
        lat = 10-(j+.5)*1024/110610
        lon = 76+(i+.5)*1024/(111330*math.cos(math.radians(lat)))
        coords.add((math.floor(lat), math.floor(lon)))
    with ThreadPoolExecutor(4) as pool:
        return dict(pool.map(acquire, sorted(coords)))


def sample(src, i, j):
    # Include the east and south edge for interpolation. Both neighbours
    # evaluate exactly the same projected coordinates on a shared edge.
    x = i * 4096 + np.arange(257) * 16
    z = j * 4096 + np.arange(257) * 16
    lat = 10 - z[:, None] / 110610
    lon = 76 + x[None, :] / (111330 * np.cos(np.radians(lat)))
    grid = np.zeros((257, 257, 4), dtype=np.uint8)
    for north in range(math.floor(lat.min()), math.floor(lat.max()) + 1):
        for east in range(math.floor(lon.min()), math.floor(lon.max()) + 1):
            raster = src.get((north, east))
            if raster is None:
                continue
            u = np.floor((lon - east) * 6000).astype('int32')
            v = np.floor((north + 1 - lat) * 6000).astype('int32')
            good = (u >= 0) & (u < 6000) & (v >= 0) & (v < 6000)
            if not good.any():
                continue
            cols, rows = u[good], np.broadcast_to(v, u.shape)[good]
            left, top = int(cols.min()), int(rows.min())
            data = raster.read(window=((top, int(rows.max())+1), (left, int(cols.max())+1)))
            r, g, b, nir = data[:, rows-top, cols-left].astype('float32')
            ndvi = (nir-r) / np.maximum(nir+r, 1)
            # Store linear albedo, with a modest atmospheric black correction.
            # A zero fourth byte is reserved for pixels without observations.
            grid[good] = np.stack([
                np.clip((r-95)*.034, 2, 105), np.clip((g-110)*.034, 2, 105),
                np.clip((b-210)*.031, 2, 105),
                np.where(nir+r > 0, np.clip(128+ndvi*127, 1, 255), 0)
            ], axis=-1).round().astype('uint8')
    return grid


def bake(files):
    output = data / "cover"
    output.mkdir(exist_ok=True)
    cells = {tuple(int(v)//4 for v in k.split("_"))
             for k in json.loads((data / "enriched/world.json").read_bytes())}
    src = {k: rasterio.open(path, overview_level=0) for k, path in files.items()}
    count = 0
    try:
        for a, b in sorted({(i//4, j//4) for i, j in cells}):
            coarse = np.zeros((257, 257, 4), dtype=np.uint8)
            for p in range(4):
                for q in range(4):
                    i, j = a*4+p, b*4+q
                    grid = sample(src, i, j)
                    coarse[q*64:q*64+65, p*64:p*64+65] = grid[::4, ::4]
                    if (i, j) in cells:
                        write(output / f"s2-16-{i}_{j}.gz", grid)
                        count += 1
            write(output / f"s2-64-{a}_{b}.gz", coarse)
            if count % 100 < 16:
                print(count, "local grids", flush=True)
    finally:
        for raster in src.values():
            raster.close()
    print(count, "local grids baked")
    publish()


def write(path, grid):
    tmp = path.with_suffix(".part")
    tmp.write_bytes(gzip.compress(grid.tobytes(), compresslevel=2, mtime=0))
    tmp.replace(path)


if __name__ == "__main__":
    bake(sources())
