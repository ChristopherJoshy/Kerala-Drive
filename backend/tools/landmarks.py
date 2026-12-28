"""Build the searchable and driveable site layer from the same PBF as world.py."""
import gzip
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

import osmium
from shapely import Point, Polygon, STRtree
from world import data, point


def category(t, name):
    amenity, building, shop = (t.get(k, '') for k in ('amenity', 'building', 'shop'))
    if t.get('disused') == 'yes' or building in ('construction', 'ruins', 'demolished'):
        return
    if building in ('church', 'chapel', 'cathedral', 'basilica') or (
        amenity == 'place_of_worship' and (t.get('religion') == 'christian' or
        re.search(r'\b(church|chapel|cathedral|basilica|kurishupally)\b|ചർച്ച്|കുരിശുപള്ളി', name, re.I))) or (
        building and re.search(r'\b(church|chapel|cathedral|basilica)\s*(,|$)', name, re.I)):
        return 'Church'
    if amenity in ('college', 'university') or building in ('college', 'university'):
        return 'College'
    if amenity in ('fuel', 'charging_station'):
        return 'Petrol pump' if amenity == 'fuel' else 'Charging station'
    if shop in ('car_repair', 'motorcycle_repair', 'tyres') or amenity == 'car_repair' or t.get('craft') == 'car_repair':
        return 'Garage'
    if amenity == 'bus_station' or t.get('public_transport') == 'station' and t.get('bus') == 'yes' or (
        'parking' not in name.lower() and re.search(r'k\.?s\.?r\.?t\.?c', name, re.I) and re.search('depot|stand|station|terminal', name, re.I)):
        return 'Bus stand'
    if shop == 'mall' or 'parking' not in name.lower() and re.search(r'\blu\s*lu\s*(mall|international shopping mall|hypermarket)\b', name, re.I):
        return 'Mall'
    if amenity == 'hospital' or building == 'hospital' or t.get('healthcare') == 'hospital':
        return 'Hospital'
    if amenity == 'place_of_worship' or building in ('temple', 'mosque', 'synagogue'):
        return {'hindu': 'Temple', 'muslim': 'Mosque', 'jewish': 'Synagogue'}.get(t.get('religion'), 'Place of worship')
    if amenity in ('school','kindergarten') or building in ('school','kindergarten'):
        return 'School'
    if not name:
        return
    if t.get('railway') == 'station':
        return 'Railway station'
    if t.get('aeroway') == 'aerodrome':
        return 'Airport'
    if amenity in ('school','police','townhall','courthouse','fire_station','library','theatre','cinema','ferry_terminal'):
        return amenity.replace('_', ' ').title()
    if t.get('tourism') in ('attraction','museum','gallery') or t.get('historic') in ('fort','palace','monument','castle','memorial'):
        return 'Landmark'
    if t.get('access') not in ('private','no') and not t.get('indoor') and t.get('level','0') in ('0','0;1','ground'):
        if amenity in ('doctors','clinic','dentist','pharmacy','veterinary') or t.get('healthcare') in ('clinic','dentist','laboratory','pharmacy','doctor','centre'):
            return 'Pharmacy' if 'pharmacy' in (amenity,t.get('healthcare')) else 'Clinic'
        if amenity in ('restaurant','fast_food','cafe','ice_cream','bank','post_office','marketplace','childcare'):
            return {'fast_food':'Restaurant','ice_cream':'Cafe','marketplace':'Market',
                    'childcare':'Childcare'}.get(amenity,amenity.replace('_',' ').title())
        if t.get('office') == 'government':
            return 'Government office'
        if t.get('office') == 'educational_institution':
            return 'Education office'
        if t.get('tourism') == 'hotel' or building == 'hotel':
            return 'Hotel'
        if shop and shop not in ('no','vacant','closed','empty','disused','abandoned','construction'):
            return {'bakery':'Bakery','supermarket':'Supermarket','convenience':'Grocery',
                    'grocery':'Grocery','chemist':'Pharmacy','clothes':'Clothing',
                    'jewelry':'Jewellery','jewellery':'Jewellery','books':'Bookshop',
                    'electronics':'Electronics','mobile_phone':'Mobile shop','hardware':'Hardware',
                    'hairdresser':'Salon','beauty':'Salon','optician':'Optician'}.get(shop,'Shop')
    if building and building not in ('no','house','residential','apartments','hut','shed','garage','garages'):
        return 'Building'


def coordinates(obj):
    if obj.is_node():
        return Point(point(obj))
    if obj.is_way():
        nodes = obj.nodes
    elif obj.is_area() and not obj.from_way():
        nodes = max(obj.outer_rings(), key=len, default=[])
    else:
        return
    pts = [point(n) for n in nodes if n.location.valid()]
    if len(pts) >= 4 and pts[0] == pts[-1]:
        return Polygon(pts).representative_point()
    if pts:
        return Point(pts[len(pts)//2])


def build():
    public = Path('frontend/public')
    overview = json.loads(gzip.decompress((public/'kerala.gz').read_bytes()))
    districts = [(k, Polygon(zip(ring[::2],ring[1::2])).buffer(0))
                 for k, rings in overview['districts'].items() for ring in rings]
    boundary = STRtree([shape for _, shape in districts])
    towns = overview['towns']
    town_tree = STRtree([Point(t[0], t[1]) for t in towns])
    centers = [t for t in towns if t[4]<=2]
    center_tree = STRtree([Point(t[0], t[1]) for t in centers])
    keys = ('building','amenity','shop','craft','public_transport','tourism','historic','aeroway','railway','religion','healthcare','office')
    fp = osmium.FileProcessor(data/'kerala.osm.pbf').with_areas(osmium.filter.KeyFilter(*keys))
    fp.with_filter(osmium.filter.KeyFilter(*keys))
    sites = []
    refs = []
    nearby = defaultdict(list)
    for obj in fp:
        t = obj.tags
        name = t.get('name:en') or t.get('name') or t.get('name:ml') or t.get('brand') or ''
        kind = category(t, name)
        if not kind:
            continue
        pos = coordinates(obj)
        if pos is None or pos.is_empty:
            continue
        district = boundary.query(pos, predicate='intersects')
        if not len(district):
            continue
        x,z = round(pos.x,1),round(pos.y,1)
        ml = t.get('name:ml','')
        aliases = [t.get(k,'') for k in ('name','alt_name','short_name','operator','brand','addr:city')]
        local = towns[town_tree.nearest(pos)]
        aliases += local[2:4]
        center = centers[center_tree.nearest(pos)]
        if pos.distance(Point(*center[:2])) < 5500:
            aliases += center[2:4]
            if center[2]=='Pala':
                aliases.append('Palai')
        if 'KSRTC' in name.upper():
            aliases.append('KSRTC')
        extra = ' '.join(dict.fromkeys(a for a in aliases if a and a not in (name, ml)))
        site = [x,z,name or ml or kind,ml,kind,extra,districts[district[0]][0]]
        # Keep separate chapels sharing a campus. Only collapse identical
        # node/area labels when they represent the same spot.
        i,j = int(x//12), int(z//12)
        if any((site[0]-a)**2+(site[1]-b)**2<144 for u in range(i-1,i+2) for v in range(j-1,j+2)
               for a,b in nearby.get((u,v,kind,site[2]),())):
            continue
        nearby[i,j,kind,site[2]].append((x,z))
        sites.append(site)
        ids = {k: t[k] for k in ('wikidata','school_code','school code','schoolcode','ref') if k in t}
        if ids:
            refs.append([x,z,kind,site[2],ids])
    assert len({s[6] for s in sites}) == 14
    print(Counter(s[4] for s in sites))
    print(Counter(s[6] for s in sites if s[4]=='Church'))
    body = json.dumps(sites, separators=(',',':'), ensure_ascii=False).encode()
    archive = gzip.compress(body,mtime=0)
    directory = data/'directory'
    directory.mkdir(exist_ok=True)
    (directory/'landmarks-osm.gz').write_bytes(archive)
    (directory/'osm-refs.json').write_text(json.dumps(refs),encoding='utf8')
    (public/'landmarks.gz').write_bytes(archive)


if __name__ == '__main__':
    build()
