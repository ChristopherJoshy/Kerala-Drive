"""Enrich the OSM site layer using Kerala's school and health directories.

Run landmarks.py, fetch_institutions.py, this file, then site_photos.py.
Source pins have no authority to add guessed structures to the world.
"""
from collections import Counter, defaultdict
from difflib import SequenceMatcher
import gzip
import html
import json
from math import cos, hypot, radians
from pathlib import Path
import re
from urllib.parse import unquote
import xml.etree.ElementTree as ET

from shapely import Point, Polygon, STRtree

root = Path("backend/data/directory")
public = Path("frontend/public")
classes = {
    "College": "Q1663017 Q4671277 Q189004 Q3918 Q845392 Q2385804 Q7603893 Q17072837",
    "Hospital": "Q16917",
    "Clinic": "Q7257872 Q7243073 Q569500",
    "Church": "Q16970 Q56242215 Q2977",
    "Temple": "Q842402 Q44539",
    "Mosque": "Q32815",
    "Railway station": "Q55488 Q22808404 Q928830",
    "Landmark": "Q33506 Q12323 Q12280",
    "Police": "Q861951",
}
types = {q: kind for kind, ids in classes.items() for q in ids.split()}


def xy(lon, lat):
    return round((lon - 76) * 111330 * cos(radians(lat)), 1), round((10 - lat) * 110610, 1)


def clean(s):
    return " ".join(html.unescape(s).split())


def bindings(file):
    for row in json.loads((root / file).read_bytes())["results"]["bindings"]:
        r = defaultdict(str, {k: v["value"] for k, v in row.items()})
        r["id"] = r["s"].split("/")[-1]
        r["img"] = unquote(r["img"].split("/")[-1]).replace("_", " ")
        if not re.fullmatch(r"[^|\n]+\.jpe?g", r["img"], re.I):
            r["img"] = ""
        if r["coord"].startswith("Point("):
            r["point"] = xy(*map(float, r["coord"][6:-1].split()))
        yield r


def schools():
    registry = {}
    for number in range(1, 15):
        page = (root / f"school-{number}").read_text(encoding="utf8")
        district = clean(re.search(r'Revenue District\s*:\s*([^<>]+)', page)[1])
        for code, name in re.findall(r'<a href="https://sametham\.kite\.kerala\.gov\.in/(\d+)">([^<>]+)</a>', page):
            registry[code] = (clean(name), district)
    mapped = {}
    for f in json.loads((root / "schools.geojson").read_bytes())["features"]:
        code = f["properties"]["school_code"]
        if f.get("geometry") and code in registry:
            mapped[code] = xy(*f["geometry"]["coordinates"])
    if len(mapped) < 12000 or len({d for _, d in registry.values()}) != 14:
        raise ValueError("Incomplete Kerala school directory")
    identifiers = defaultdict(dict)
    for row in bindings("schools-wd.json"):
        identifiers[row["code"]][row["id"]] = row
    for code, (name, district) in registry.items():
        rows = identifiers[code]
        wd = next(iter(rows.values())) if len(rows) == 1 else defaultdict(str)
        yield code, name, district, mapped.get(code), wd


def hospitals():
    for sector in ("public", "private"):
        for place in ET.parse(root / f"{sector}sha.kml").findall(".//{*}Placemark"):
            fields = {d.get("name"): d.findtext("{*}value") for d in place.findall(".//{*}Data")}
            try:
                pos = xy(float(fields["Hospital Longitude"]), float(fields["Hospital Latitude"]))
            except (ValueError, TypeError, KeyError):
                pos = None
            yield "sha-" + sector, clean(place.findtext("{*}name")), fields["District"], pos


def spelling(s):
    s = s.casefold().replace("saint ", "st ").replace("govt", "government")
    s = re.sub(r"\b(?:metro |railway )station\b", "", s)
    s = re.sub(r"[\W_]", "", s)
    for long, short in (("government", "g"), ("vocational", "v"), ("highersecondaryschool", "hss"),
                        ("highschool", "hs"), ("lowerprimaryschool", "lps"), ("upperprimaryschool", "ups"),
                        ("englishmedium", "em"), ("centre", "center"), ("talukheadquartershospital", "thqh"),
                        ("communityhealthcenter", "chc"), ("primaryhealthcenter", "phc")):
        s = s.replace(long, short)
    return s


def similar(a, b):
    if not a or not b:
        return 0
    if a == b:
        return 1
    # Different school stages often share a name, grounds and management.
    for pattern in (r"lps|ups|hss?", r"boys|girls"):
        x, y = re.search(pattern, a), re.search(pattern, b)
        if x and y and x[0] != y[0] and {x[0], y[0]} != {"hs", "hss"}:
            return 0
    # e.g. "AKM HS Kudavoor" and "AKM High School". Exclude a
    # bare stage abbreviation when there is no distinguishing name.
    if min(len(a), len(b)) >= 5 and (a.startswith(b) or b.startswith(a)) and re.search(r"(lps|ups|hss?)$", min(a,b,key=len)):
        return .83
    score = SequenceMatcher(None, a, b).ratio()
    if min(len(a), len(b)) >= 8 and (a in b or b in a):
        return max(.88, score)
    return score


class Directory:
    def __init__(self):
        overview = json.load(gzip.open(public / "kerala.gz"))
        self.districts = [(k, Polygon(zip(ring[::2], ring[1::2])).buffer(0))
                          for k, rings in overview["districts"].items() for ring in rings]
        self.boundary = STRtree([p for _, p in self.districts])
        self.sites = json.load(gzip.open(root / "landmarks-osm.gz"))
        self.refs = {(x,z,kind): t for x,z,kind,_,t in json.loads((root / "osm-refs.json").read_bytes())}
        self.photos = {}
        self.stats = defaultdict(Counter)
        self.district_counts = defaultdict(Counter)
        self.unresolved = []
        self.index()

    def index(self):
        self.points = [s for s in self.sites if s[4] in classes or s[4] == "School"]
        self.tree = STRtree([Point(*s[:2]) for s in self.points])
        self.by_name = defaultdict(list)
        self.by_id = defaultdict(list)
        for s in self.points:
            x,z,name,_,kind,_,district = s[:7]
            self.by_name[district,kind,spelling(name)].append(s)
            tags = self.refs.get((x,z,kind), {})
            for key in ("wikidata", "ref", "schoolcode", "school_code", "school code"):
                if key in tags:
                    self.by_id[district,kind,tags[key]].append(s)

    def region(self, p):
        if p and (len(ids := self.boundary.query(Point(*p), predicate="intersects"))):
            return self.districts[ids[0]][0]

    def match(self, p, district, kind, names, identifiers):
        for ref in identifiers:
            matches = self.by_id.get((district,kind,ref), [])
            if ref and len(matches) == 1:
                s = matches[0]
                if not p or hypot(s[0]-p[0], s[1]-p[1]) < 500:
                    return s, "id"
        options = {spelling(n) for n in names if n}
        if not p:
            key = spelling(names[0])
            exact = self.by_name.get((district,kind,key), [])
            if len(key) >= 13 and len(exact) == 1:
                return exact[0], "district and name"
            return None, ""
        hits = []
        unnamed = []
        other_name = False
        for i in self.tree.query(Point(*p), predicate="dwithin", distance=200):
            s = self.points[i]
            if s[4] != kind or s[6] != district:
                continue
            gap = hypot(s[0]-p[0], s[1]-p[1])
            refs = self.refs.get((s[0],s[1],kind), {})
            if refs.get("wikidata") and any(q.startswith("Q") for q in identifiers) and refs["wikidata"] not in identifiers:
                continue
            if s[2] == kind:
                if gap < 13 and kind == "School" and not refs.get("wikidata"):
                    unnamed.append(s)
                continue
            if gap < 35:
                other_name = True
            score = max((similar(a, spelling(s[2])) for a in options), default=0)
            if score >= (.68 if gap < 25 else .79 if gap < 65 else .9):
                hits.append((score - gap*.0018, int(i), s))
        if hits:
            return max(hits)[2], "name and position"
        if len(unnamed) == 1 and not other_name:
            return unnamed[0], "school wing"
        return None, ""

    def add(self, kind, name, ml, district, p, source, wd, *, require_match=False):
        aliases = [name, wd["name"], wd["udise"] if re.fullmatch(r"\d{11}", wd["udise"]) else ""]
        site, method = self.match(p, district, kind, aliases, (source, wd["id"]))
        if site and len(site) > 7 and kind == "School":
            site = None  # Separate codes can share a campus.
        if not site:
            if not p or require_match or not name:
                self.unresolved.append([source, name, district])
                self.stats[kind]["unresolved"] += 1
                return
            site = [*p, name, ml, kind, "", district, source, True]
            self.sites.append(site)
            method = "directory pin"
        else:
            if len(site) == 7:
                site.append(source)
            if site[2] == kind and name:
                site[2] = name
            if not site[3]:
                site[3] = ml
        self.stats[kind][method] += 1
        self.district_counts[district][kind] += 1
        site[5] = " ".join(dict.fromkeys(a for a in [site[5], *aliases] if a and a not in site[2:4]))
        if wd["img"] and (not wd["point"] or hypot(site[0]-wd["point"][0], site[1]-wd["point"][1]) < 450):
            self.photos.setdefault(tuple(site[:2]), [*site[:3],kind,wd["img"]])

    def build(self):
        for code, name, district, p, wd in schools():
            valid = self.region(p) == district
            if not valid:
                p = wd["point"] if self.region(wd["point"]) == district else None
            self.add("School", name, wd["ml"], district, p, code, wd, require_match=not valid)
        for source, name, district, p in hospitals():
            if self.region(p) != district:
                p = None
            self.add("Hospital", name, "", district, p, source, defaultdict(str))
        self.index()  # Also match a Wikidata hospital against a newly found SHA pin.
        items = {}
        for lat in range(8, 13):
            for row in bindings(f"wd-{lat}.json"):
                kind = types.get(row["type"].split("/")[-1])
                if not kind or not row["point"] or not row["en"]:
                    continue
                if not (district := self.region(row["point"])):
                    continue
                items.setdefault(row["id"], (kind, district, row))
        for qid, (kind, district, row) in items.items():
            self.add(kind, row["en"], row["ml"], district, row["point"], qid, row)
        # Coordinates are the photo key. Do not assign an ambiguous image
        # to several different schools sharing a single campus pin.
        shared = Counter(tuple(s[:2]) for s in self.sites)
        self.photos = {k: v for k,v in self.photos.items() if shared[k] == 1}
        print("Sites", len(self.sites), "Image candidates", len(self.photos))
        for kind, counts in self.stats.items():
            print(kind, dict(counts))
        report = dict(counts=self.stats, districts=self.district_counts, unresolved=self.unresolved)
        (root / "coverage.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf8")
        (root / "photos.json").write_text(json.dumps(list(self.photos.values())), encoding="utf8")
        data = json.dumps(self.sites, ensure_ascii=False, separators=(",", ":")).encode()
        tmp = public / "landmarks.tmp"
        tmp.write_bytes(gzip.compress(data, mtime=0))
        tmp.replace(public / "landmarks.gz")


if __name__ == "__main__":
    Directory().build()
