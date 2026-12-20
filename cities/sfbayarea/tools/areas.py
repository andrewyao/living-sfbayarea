"""Write cities/sfbayarea/areas.geojson: San Francisco's neighborhoods and the other cities, clipped to the map.

  CITY=sfbayarea PYTHONPATH=tools/bake .geo/venv-world/bin/python cities/sfbayarea/tools/areas.py

Sources: DataSF Analysis Neighborhoods (PDDL) and Census TIGERweb places (public domain)."""
import json, os, requests, shapely
from shapely.geometry import box, mapping, shape
from geo import CITY_DIR, CITY_ID, E, N, S, W

assert CITY_ID == 'sfbayarea', 'set CITY=sfbayarea'
HOODS = 'https://data.sf.gov/resource/j2bu-swwd.geojson?$limit=100'
PLACES = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Places_CouSub_ConCity_SubMCD/MapServer/4/query'


def fetch(url, **params):
    r = requests.get(url, params=params, timeout=90)
    r.raise_for_status()
    feats = r.json().get('features') or []
    assert feats, f'no features from {url}'
    return feats


hoods = [(f['properties']['nhood'], f) for f in fetch(HOODS)]
places = [(f['properties']['BASENAME'], f) for f in fetch(
    PLACES, where="STATE='06'", geometry=f'{W},{S},{E},{N}', geometryType='esriGeometryEnvelope', inSR=4326,
    outSR=4326, outFields='BASENAME', geometryPrecision=5, f='geojson')]
frame, out = box(W, S, E, N), []
for name, f in hoods + [p for p in places if p[0] != 'San Francisco']:
    g = shapely.make_valid(shape(f['geometry'])).intersection(frame).simplify(0.0001)
    polys = [p for p in shapely.get_parts(g) if p.geom_type == 'Polygon' and p.area > 1e-5]
    if polys:
        g = shapely.set_precision(shapely.MultiPolygon(polys), 0.00001)
        out.append({'type': 'Feature', 'properties': {'name': name}, 'geometry': mapping(g)})
with open(os.path.join(CITY_DIR, 'areas.geojson'), 'w', encoding='utf8') as fh:
    json.dump({'type': 'FeatureCollection', 'features': out}, fh, separators=(',', ':'))
print(len(out), 'areas:', ', '.join(f['properties']['name'] for f in out))
