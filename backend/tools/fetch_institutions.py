"""Cache public source snapshots for institutions.py. Run from the project root."""
import re
import time
from pathlib import Path

import requests

root = Path("backend/data/directory")
root.mkdir(parents=True, exist_ok=True)
session = requests.Session()
session.headers.update({"User-Agent": "KeralaDrive/0.1 (local Kerala geographic reference research)"})


def fetch(name, url, **params):
    path = root / name
    if not path.exists():
        result = session.get(url, params=params or None, timeout=100)
        result.raise_for_status()
        if name.endswith("json"):
            result.json()
        path.write_bytes(result.content)
        time.sleep(2 if params else .5)


def download():
    fetch("schools.geojson", "https://maps.kite.kerala.gov.in/ui/map_data/v2/20261215-874ffc/schools.geojson")
    for district in range(1, 15):
        fetch(f"school-{district}", f"https://sametham.kite.kerala.gov.in/search/districtWiseSchools/{district}")
    for key, page in [("publicsha", 1507), ("privatesha", 1509)]:
        fetch(key, f"https://sha.kerala.gov.in/?page_id={page}")
        html = (root / key).read_text(encoding="utf8")
        mid = re.search(r'maps/d/embed[?]mid=([\w-]+)', html)[1]
        fetch(key + ".kml", f"https://www.google.com/maps/d/kml?mid={mid}&forcekml=1")

    endpoint = "https://query.wikidata.org/sparql"
    fetch("schools-wd.json", endpoint, format="json", query="""SELECT ?s ?code ?udise ?coord ?name ?ml ?img WHERE {
      ?s wdt:P7065 ?code.
      OPTIONAL {?s wdt:P6391 ?udise}
      OPTIONAL {?s wdt:P625 ?coord}
      OPTIONAL {?s rdfs:label ?name FILTER(lang(?name)="en")}
      OPTIONAL {?s rdfs:label ?ml FILTER(lang(?ml)="ml")}
      OPTIONAL {?s wdt:P18 ?img}
    }""")
    for lat in range(8, 13):
        fetch(f"wd-{lat}.json", endpoint, format="json", query=f"""SELECT ?s ?coord ?type ?img ?en ?ml WHERE {{
          SERVICE wikibase:box {{
            ?s wdt:P625 ?coord.
            bd:serviceParam wikibase:cornerSouthWest "Point(74.8 {lat})"^^geo:wktLiteral .
            bd:serviceParam wikibase:cornerNorthEast "Point(77.6 {lat+1})"^^geo:wktLiteral .
          }}
          ?s wdt:P31 ?type.
          OPTIONAL {{ ?s wdt:P18 ?img. }}
          OPTIONAL {{ ?s rdfs:label ?en FILTER(lang(?en)="en") }}
          OPTIONAL {{ ?s rdfs:label ?ml FILTER(lang(?ml)="ml") }}
        }}""")


if __name__ == "__main__":
    download()
