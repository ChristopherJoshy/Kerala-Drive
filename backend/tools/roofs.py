"""Derive categorical roof observations inside Open Buildings height cells.

Only confident groups of colour samples survive. Unknown is zero. The raw
scenes stay in the offline data cache. Run from the repository root.
"""
from contextlib import ExitStack
import gzip
import math

import numpy as np
from pyproj import Transformer
import rasterio
import rasterio.warp
from rasterio.windows import Window

from aerial import data, catalog, cache
from imagery_index import publish

cover = data / "cover"


def classify(rgb, satellite):
    # Relative to the green response of a neutral sunlit roof. The historical
    # WorldView scenes have a pronounced yellow cast unlike the drone data.
    r, g, b = rgb.astype(np.int16)
    if satellite:
        r -= 4
        b += 28
    good = (g >= 69) & (g < 208) & (r > 47) & (b > 46)
    neutral = good & (np.abs(r-g) <= 10) & (np.abs(b-g) <= 13)
    return np.select([
        good & (r-g > 15) & (r-b > 20),
        neutral & (g >= 143),
        neutral & (g >= 100) & (g < 143),
        good & (b-g > 18) & (b-r > 27),
    ], [1, 2, 3, 4], 0).astype(np.uint8)


def observe(src, project, x, z):
    lat = 10-z/110610
    lon = 76+x/(111330*np.cos(np.radians(lat)))
    a, b = project.transform(lon, lat)
    col, row = (~src.transform)*(a, b)
    inside = (col > 0) & (row > 0) & (col < src.width) & (row < src.height)
    if not inside.any():
        return inside, []
    col, row = col[inside], row[inside]
    satellite = src.crs.to_epsg() == 4326
    # Read only a local overview. Nine samples about a metre apart avoid
    # classifying a whole roof from one isolated tree, edge or glint.
    factor = 2 if satellite else 16
    def span(vals, limit):
        first = max(0, math.floor(vals.min()/factor)-2)
        last = min(limit//factor, math.ceil(vals.max()/factor)+2)
        return first, last-first
    left, width = span(col, src.width)
    top, height = span(row, src.height)
    block = src.read([1, 2, 3], window=Window(left*factor, top*factor, width*factor, height*factor),
                     out_shape=(3, height, width))
    i = (col/factor).astype(int)-left
    j = (row/factor).astype(int)-top
    ok = (i >= 1) & (i < width-1) & (j >= 1) & (j < height-1)
    inside[inside] = ok
    i, j = i[ok], j[ok]
    votes = np.stack([classify(block[:, j+v, i+u], satellite)
                      for v in (-1, 0, 1) for u in (-1, 0, 1)])
    value = np.zeros(i.shape, np.uint8)
    for k in range(1, 5):
        value[(votes == k).sum(axis=0) >= 6] = k
    return inside, value


def main():
    with ExitStack() as stack:
        sources = []
        for meta in sorted(catalog(), key=lambda m: m["properties"]["resolution_in_meters"]):
            src = stack.enter_context(rasterio.open(cache / (meta["_id"]+".tif")))
            project = Transformer.from_crs(4326, src.crs, always_xy=True)
            sources.append((src, project, rasterio.warp.transform_bounds(src.crs, 4326, *src.bounds)))
        count, totals = 0, np.zeros(5, dtype=np.int64)
        for path in sorted(cover.glob("ob23-*.gz")):
            cell = path.stem[5:]
            i, j = map(int, cell.split("_"))
            lat = 10-(j+.5)*4096/110610
            lon = 76+(i+.5)*4096/(111330*math.cos(math.radians(lat)))
            nearby = [(s, p) for s, p, (l, b, r, t) in sources
                      if l-.021 < lon < r+.021 and b-.021 < lat < t+.021]
            if not nearby:
                continue
            heights = np.frombuffer(gzip.decompress(path.read_bytes()), np.uint8).reshape(1024, 1024)
            rows, cols = np.nonzero(heights >= 5)
            grid = np.zeros_like(heights)
            for src, project in nearby:
                use, values = observe(src, project, i*4096+4*cols+2, j*4096+4*rows+2)
                grid[rows[use], cols[use]] = values
                pending = grid[rows, cols] == 0
                rows, cols = rows[pending], cols[pending]
            if not grid.any():
                continue
            target = cover / f"roof-{cell}.gz"
            temp = target.with_suffix(".part")
            temp.write_bytes(gzip.compress(grid.tobytes(), compresslevel=3, mtime=0))
            temp.replace(target)
            totals += np.bincount(grid.ravel(), minlength=5)
            count += 1
        publish()
        print(count, "grids, observations by class", totals[1:])


if __name__ == "__main__":
    main()
