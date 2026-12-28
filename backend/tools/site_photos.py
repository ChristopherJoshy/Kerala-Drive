"""Build an offline, attributed collection of site photographs from Wikimedia.

Run after landmarks.py. Only follow Wikimedia IDs, never arbitrary URLs in OSM.
The game loads a local thumbnail when the player selects the matching map pin.
"""
from collections import Counter
import gzip
import html
import json
from math import cos, hypot, radians
from pathlib import Path
import re
import time
from urllib.parse import urlsplit
from concurrent.futures import ThreadPoolExecutor

import osmium
import requests

from landmarks import category, coordinates, data

public = Path("frontend/public")
cache = data / "site-photos"
photos = public / "places"
session = requests.Session()
session.headers.update({"User-Agent": "KeralaDrive/0.1 (local Kerala geographic reference research)"})


def sources():
    """Only accept objects present in the playable site layer."""
    sites = json.loads(gzip.decompress((public / "landmarks.gz").read_bytes()))
    existing = {(x, z, kind) for x, z, _, _, kind, *_ in sites}
    keys = ("wikidata", "wikimedia_commons")
    fp = osmium.FileProcessor(data / "kerala.osm.pbf").with_areas(osmium.filter.KeyFilter(*keys))
    fp.with_filter(osmium.filter.KeyFilter(*keys))
    found = {}
    for obj in fp:
        t = obj.tags
        name = t.get("name:en") or t.get("name") or t.get("brand") or ""
        kind = category(t, name)
        if not kind:
            continue
        pos = coordinates(obj)
        if pos is None or pos.is_empty:
            continue
        x, z = round(pos.x, 1), round(pos.y, 1)
        if (x, z, kind) not in existing:
            continue
        qid, title = t.get("wikidata", ""), t.get("wikimedia_commons", "")
        if not re.fullmatch(r"Q[1-9][0-9]*", qid):
            qid = ""
        if not title.startswith("File:"):
            title = ""
        if qid or title:
            found[x, z] = [x, z, name, kind, qid, title[5:]]
    return list(found.values())


def request(url, **params):
    for attempt in range(4):
        try:
            response = session.get(url, params=params, timeout=35)
            if response.status_code not in (429, 500, 502, 503, 504):
                response.raise_for_status()
                return response
            delay = int(response.headers.get("Retry-After", 4))
        except (requests.Timeout, requests.ConnectionError):
            delay = 2
        time.sleep(delay * (attempt + 1))
    raise RuntimeError(f"Service unavailable: {urlsplit(url).hostname}")


def batches(items, size):
    for start in range(0, len(items), size):
        yield items[start:start+size]


def claims(entity, prop):
    for claim in entity.get("claims", {}).get(prop, []):
        if claim["rank"] != "deprecated" and "datavalue" in claim["mainsnak"]:
            yield claim["mainsnak"]["datavalue"]["value"]


def collect():
    cache.mkdir(exist_ok=True)
    photos.mkdir(exist_ok=True)
    rows = sources()
    ids = sorted({r[4] for r in rows if r[4] and not r[5]})
    print(len(rows), "linked sites,", len(ids), "Wikidata items", flush=True)
    for group in batches([q for q in ids if not (cache / q).exists()], 45):
        result = request("https://www.wikidata.org/w/api.php", action="wbgetentities",
                         ids="|".join(group), props="claims", format="json").json()
        for qid in group:
            entity = result["entities"][qid]
            record = [next(claims(entity, "P18"), ""), next(claims(entity, "P625"), None)]
            (cache / qid).write_text(json.dumps(record), encoding="utf8")
        time.sleep(.35)
    records = []
    for x, z, name, kind, qid, title in rows:
        if not title:
            title, point = json.loads((cache / qid).read_text(encoding="utf8"))
            if not point:
                continue
            lat, lon = point["latitude"], point["longitude"]
            if hypot(x-(lon-76)*111330*cos(radians(lat)), z-(10-lat)*110610) > 450:
                continue
        if re.fullmatch(r"[^|\n]+\.jpe?g", title, re.I):
            records.append([x, z, name, kind, title.replace("_", " ")])
    # Supplement missing Wikidata links with geotagged Commons files
    # reviewed against the nearby institution's name and location.
    sites = json.loads(gzip.decompress((public / "landmarks.gz").read_bytes()))
    reviewed = json.loads(Path(__file__).with_name("photographed_sites.json").read_text(encoding="utf8"))
    available = {tuple(s[:3]+[s[4]]) for s in sites}
    overrides = {(x,z):[x,z,name,kind,title] for x,z,name,kind,title in reviewed
                 if (x,z,name,kind) in available}
    for x, z, title in [(74647.3, 32418.4, "St. Thomas Cathedral, Pala.jpg"),
                        (33753.5, -3010.6, "Lulu Mall view from Edapally Metro station.jpg"),
                        (104829.6, 167214.9, "KSRTC Bus terminal in Thiruvananthapuram.jpg"),
                        (104817.0, 167227.1, "KSRTC Bus terminal in Thiruvananthapuram.jpg")]:
        site = next(t for t in sites if t[:2] == [x, z])
        overrides[x,z] = [x,z,site[2],site[4],title]
    records = list(overrides.values()) + [r for r in records if tuple(r[:2]) not in overrides]
    (cache / "candidates.json").write_text(json.dumps(records), encoding="utf8")
    print(len(records), "photo matches", Counter(row[3] for row in records), flush=True)
    return records


def download(item):
    pageid, title, thumb, artist, license_name, license_url = item
    path = photos / f"{pageid}.jpg"
    if not path.exists():
        if urlsplit(thumb).hostname not in ("thumb.wikimedia.org", "upload.wikimedia.org"):
            return
        try:
            response = request(thumb)
        except (requests.RequestException, RuntimeError) as e:
            print(title, e, flush=True)
            return
        if not response.content.startswith(b"\xff\xd8") or len(response.content) > 300_000:
            return
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(response.content)
        tmp.replace(path)
        time.sleep(.45)
    return [pageid, title, artist, license_name, license_url]


def publish(records):
    extra = data / "directory" / "photos.json"
    if extra.exists():
        sites = json.loads(gzip.decompress((public / "landmarks.gz").read_bytes()))
        available = {tuple(s[:3]+[s[4]]) for s in sites if len(s)>7}
        additional = [r for r in json.loads(extra.read_bytes()) if tuple(r[:4]) in available]
        # Deliberately put OSM and the manually reviewed overrides last.
        records = additional + records
    metadata = cache / "metadata.json"
    saved = json.loads(metadata.read_text()) if metadata.exists() else {}
    pending = list(dict.fromkeys(row[-1] for row in records if row[-1] not in saved))
    for group in batches(pending, 20):
        result = request("https://commons.wikimedia.org/w/api.php", action="query",
                         titles="|".join("File:" + title for title in group), prop="imageinfo",
                         iiprop="url|extmetadata", iiurlwidth=330, format="json").json()["query"]
        normalized = {n["to"]: n["from"] for n in result.get("normalized", [])}
        for page in result["pages"].values():
            if not page.get("imageinfo"):
                continue
            info = page["imageinfo"][0]
            title = normalized.get(page["title"], page["title"])[5:]
            def field(key):
                value = info["extmetadata"].get(key, {}).get("value", "")
                return " ".join(html.unescape(re.sub(r"<[^>]*>", " ", value)).split())
            license_name = field("LicenseShortName")
            artist = field("Attribution") or field("Artist")
            url = field("LicenseUrl").replace("http://", "https://")
            if not (re.fullmatch(r"CC BY(-SA)? [1-4]\.0", license_name)
                    and url.startswith("https://creativecommons.org/licenses/") and artist
                    and len(artist) <= 160 and not field("Restrictions") and info.get("thumburl")):
                continue
            saved[title] = [page["pageid"], title, info["thumburl"], artist, license_name, url]
        metadata.write_text(json.dumps(saved), encoding="utf8")
        time.sleep(.45)
    print(len(saved), "attributed files", flush=True)
    current = {r[-1] for r in records}
    files = {v[0]: v for k, v in saved.items() if k in current}
    images = {}
    with ThreadPoolExecutor(3) as pool:
        for i, item in enumerate(pool.map(download, files.values()), 1):
            if item:
                images[item[0]] = item
            if i % 100 == 0:
                print("Checked", i, "of", len(files), flush=True)
    index = {}
    for x, z, name, kind, title in records:
        if title in saved and saved[title][0] in images:
            index[f"{x:.1f},{z:.1f}"] = images[saved[title][0]]
    print(len(index), "site photos", len(images), "unique images")
    if index:
        (photos / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf8")


if __name__ == "__main__":
    publish(collect())
