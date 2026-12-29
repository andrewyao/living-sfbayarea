"""Picks what is painted on the streets in walks.json out of the OpenStreetMap extract, as markings.json.
  CITY=sfbayarea PYTHONPATH=tools/bake .geo/venv-world/bin/python cities/sfbayarea/markings.py .geo/sfbayarea/osm/region.osm.pbf
crossings: where people cross, how it is painted and whether traffic is stopped there; stops: stop signs; bikes: roads with a
bike lane, on the left or right of the way the line runs. Points are [east, north] in metres. © OpenStreetMap contributors, ODbL."""
import json, os, sys
import osmium, shapely
from geo import fwd, inv

HERE = os.path.dirname(os.path.abspath(__file__))
STYLE = {'zebra': 'zebra', 'ladder': 'ladder', 'ladder:skewed': 'ladder', 'ladder:paired': 'ladder', 'lines': 'lines', 'yes': 'lines', 'dashes': 'lines', 'surface': 'lines'}


def style(t):
    """How a crossing is painted, or None for one that is not or that nobody has described."""
    m = t.get('crossing:markings')
    if m: return STYLE.get(m)
    return 'zebra' if t.get('crossing') == 'zebra' else 'lines' if t.get('crossing') in ('marked', 'uncontrolled') else None


def bikes(t):
    """The sides of a road with a bike lane of its own."""
    has = lambda *ks: any(t.get(k) in ('lane', 'track') for k in ks); both = has('cycleway', 'cycleway:both')
    return ('l' if has('cycleway:left') or both and t.get('oneway') != 'yes' else '') + ('r' if both or has('cycleway:right') else '')


def main(pbf):
    walks = json.load(open(f'{HERE}/walks.json')); near = shapely.union_all([shapely.LineString([(x, -z) for x, z in w['line']]).buffer(45) for w in walks]); shapely.prepare(near)
    x0, n0, x1, n1 = near.bounds; (w, e), (s, n) = inv([x0, x1], [n0, n1]); out = {'crossings': [], 'stops': [], 'bikes': []}
    xy = lambda lon, lat: [round(float(v), 1) for v in fwd(lon, lat)]
    for o in osmium.FileProcessor(pbf, osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(osmium.filter.KeyFilter('highway')):
        t = o.tags
        if o.is_node():
            if t.get('highway') == 'stop' and w < o.location.lon < e and s < o.location.lat < n and near.contains(shapely.Point(p := xy(o.location.lon, o.location.lat))): out['stops'].append(p)
            continue
        cross = t.get('footway') == 'crossing' or t.get('cycleway') == 'crossing'; side = '' if cross else bikes(t)
        if not cross and not side: continue
        c = [(q.location.lon, q.location.lat) for q in o.nodes if q.location.valid()]
        if len(c) < 2 or not any(w < a < e and s < b < n for a, b in c): continue
        line = [xy(*q) for q in c]
        if not near.intersects(shapely.LineString(line)): continue
        if cross and t.get('footway') == 'crossing': out['crossings'].append({'line': line, 'paint': style(t), 'signals': 'traffic_signals' in (t.get('crossing') or '')})
        elif side: out['bikes'].append({'line': line, 'side': side})
    with open(f'{HERE}/markings.json', 'w') as f: f.write('{\n' + ',\n'.join(f'"{k}":[\n' + ',\n'.join(sorted(json.dumps(r, separators=(',', ':')) for r in v)) + '\n]' for k, v in out.items()) + '\n}\n')
    print({k: len(v) for k, v in out.items()})


if __name__ == '__main__': main(sys.argv[1])
