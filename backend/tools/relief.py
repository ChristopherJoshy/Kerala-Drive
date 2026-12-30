"""Resample the public Copernicus GLO-30 surface model on the game's Mercator grid.

Run after height.py. Keep its Terrarium grid for the buffer beyond Kerala.
The output feeds both grades.py and the frontend terrain and tile compilers.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import time
import numpy as np
import rasterio
import requests
from scipy.ndimage import map_coordinates, median_filter, gaussian_filter

data = Path('backend/data')
cache = data / 'copernicus'
cache.mkdir(exist_ok=True)
# One-degree cells intersecting the state outline with a 0.15 degree buffer.
cells = [(8, 76), (8, 77), (9, 76), (9, 77), (10, 75), (10, 76), (10, 77),
         (11, 75), (11, 76), (12, 74), (12, 75), (12, 76)]


def fetch(cell):
    lat, lon = cell
    dest = cache / f'{lat}_{lon}.tif'
    name = f'Copernicus_DSM_COG_10_N{lat:02}_00_E{lon:03}_00_DEM'
    partial = dest.with_suffix('.part')
    for attempt in range(8):
        if dest.exists():
            return dest
        host = ['s3.amazonaws.com', 's3.eu-central-1.amazonaws.com'][attempt % 2]
        url = f'https://copernicus-dem-30m.{host}/{name}/{name}.tif'
        offset = partial.stat().st_size if partial.exists() else 0
        try:
            headers = {'Range': f'bytes={offset}-'} if offset else {}
            with requests.get(url, stream=True, headers=headers, timeout=(10, 18)) as r:
                r.raise_for_status()
                if r.status_code == 206 and not r.headers['Content-Range'].startswith(f'bytes {offset}-'):
                    raise ValueError('Wrong range for ' + name)
                with partial.open('ab' if r.status_code == 206 else 'wb') as f:
                    for chunk in r.iter_content(131072):
                        f.write(chunk)
            with rasterio.open(partial) as src:
                assert src.shape == (3600, 3600) and src.crs.to_epsg() == 4326
            partial.replace(dest)
            print('Downloaded', name, flush=True)
            return dest
        except requests.RequestException:
            if attempt == 7:
                raise
            time.sleep(1 + attempt)


def build():
    with ThreadPoolExecutor(4) as pool:
        paths = list(pool.map(fetch, cells))
    # GLO-30 degree tiles are point samples, with the first sample exactly
    # on their northwest corner. Interpolate across shared degree edges.
    surface = np.full((5*3600, 4*3600), -9999, np.float32)
    for (lat, lon), path in zip(cells, paths):
        with rasterio.open(path) as src:
            assert np.allclose(src.xy(0, 0), (lon, lat+1), rtol=0, atol=1e-7)
            i, j = (lon-74)*3600, (12-lat)*3600
            surface[j:j+3600, i:i+3600] = src.read(1)
    old = np.fromfile(data/'elevation.bin', dtype='<i2')
    left, top, w, h = map(int, old[:4])
    assert left < 2048 and old.size == w*h+4
    base = old[4:].reshape(h, w).cumsum(axis=1, dtype=np.float32) * .25
    left, top, w, h = left*2, top*2, w*2, h*2
    scale = 256 * 4096
    out = np.empty((h, w), dtype='<i2')
    col = np.arange(w)
    lon = (col+left*256+.5)*360/scale-180
    for first in range(0, h, 256):
        row = np.arange(first, min(h, first+256))[:, None]
        lat = np.degrees(np.arctan(np.sinh(np.pi*(1-2*(row+top*256+.5)/scale))))
        fine = map_coordinates(surface, np.broadcast_arrays((13-lat)*3600, (lon-74)*3600),
                               order=1, cval=-9999)
        coarse = map_coordinates(base, np.broadcast_arrays(row*.5-.25, col*.5-.25),
                                 order=1, mode='nearest')
        # Feather only the outside of the source mosaic. Neighbouring
        # one-degree files share samples regardless of the render tile grid.
        margin = np.minimum(np.minimum(lon-74, 78-lon), np.minimum(lat-8, 13-lat))
        for y in range(8, 13):
            for x in range(74, 78):
                if (y, x) in cells:
                    continue
                distance = np.maximum(np.abs(lon-x-.5), np.abs(lat-y-.5))-.5
                np.minimum(margin, distance, out=margin)
        weight = np.clip((margin-1/3600)*40, 0, 1)
        valid = (fine > -100) & (fine < 3400)
        out[first:first+len(row)] = np.rint(4*np.where(valid,
            coarse+(fine-coarse)*weight, coarse))
    # Suppress isolated canopy and building peaks. Retain connected ridges
    # and valley floors, then remove residual sample steps on the road grid.
    median = median_filter(out, size=3)
    np.minimum(out, median+8, out=out)
    del median
    # Filtering into integers would round down after each axis.
    out[:] = np.rint(gaussian_filter(out, sigma=.48, output=np.float32))
    out[:, 1:] = np.diff(out, axis=1)
    with (data/'relief.tmp').open('wb') as f:
        f.write(np.array([left, top, w, h], dtype='<i2').tobytes())
        out.tofile(f)
    (data/'relief.tmp').replace(data/'relief.bin')
    print('Built', w, 'x', h, 'Mercator relief')


if __name__ == '__main__':
    build()
