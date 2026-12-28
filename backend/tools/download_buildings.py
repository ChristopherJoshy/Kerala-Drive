"""Fetch the two Open Buildings v3 cells used by tools/infill, in resumable ranges."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import time

import requests

root = Path("backend/data/google")
source = "https://storage.googleapis.com/open-buildings-data/v3/polygons_s2_level_4_gzip/"
step = 16 * 1024 * 1024


def fetch(job):
    tile, size, start = job
    end = min(start + step, size) - 1
    path = root / f"{tile}.{start:010d}"
    if path.exists() and path.stat().st_size == end - start + 1:
        return
    for attempt in range(5):
        try:
            response = requests.get(source + tile + "_buildings.csv.gz",
                                    headers={"Range": f"bytes={start}-{end}"}, timeout=60)
            response.raise_for_status()
            if (response.status_code != 206 or len(response.content) != end - start + 1
                    or response.headers.get("Content-Range") != f"bytes {start}-{end}/{size}"):
                raise ValueError(f"Unexpected content range in {tile} at {start}")
            tmp = path.with_name(f"{tile}.tmp{start}")
            tmp.write_bytes(response.content)
            tmp.replace(path)
            return
        except (requests.RequestException, ValueError):
            if attempt == 4:
                raise
            time.sleep(2 + 2*attempt)


if __name__ == "__main__":
    root.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(6) as pool:
        for tile, size in [("3b1", 1592235758), ("3bb", 4834435913)]:
            jobs = [(tile, size, n) for n in range(0, size, step)]
            for i, _ in enumerate(pool.map(fetch, jobs), 1):
                if i % 15 == 0 or i == len(jobs):
                    print(tile, i, "of", len(jobs), flush=True)
