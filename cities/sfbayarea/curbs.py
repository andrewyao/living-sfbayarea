"""Fetches the city's curb lines beside the streets in walks.json and closes them into blocks and islands, as curbs.json.
  CITY=sfbayarea PYTHONPATH=tools/bake .geo/venv-world/bin/python cities/sfbayarea/curbs.py
Source: Curbs and Islands, San Francisco Public Works via DataSF (public domain). Some blocks are open where a line is
missing; the gap runs along the straight side of a block, so a straight line closes it."""
import json, os, subprocess, urllib.parse
from concurrent.futures import ThreadPoolExecutor
import numpy as np, shapely
from shapely.geometry import shape
from geo import LAT0, LON0, M_LAT, M_LON

HERE = os.path.dirname(os.path.abspath(__file__))
URL = 'https://data.sf.gov/resource/emxt-b6yg.geojson'


def fetch(walk):
    near = shapely.LineString([(x, -z) for x, z in walk['line']]).simplify(3).buffer(60, quad_segs=1).simplify(4)
    wkt = shapely.to_wkt(shapely.transform(near, lambda a: a / [M_LON, M_LAT] + [LON0, LAT0]), rounding_precision=6)
    q = urllib.parse.urlencode({'$where': f"intersects(the_geom,'{wkt}')", '$limit': 5000})
    return json.loads(subprocess.run(['curl', '-fsSL', '-m', '60', '--compressed', f'{URL}?{q}'], capture_output=True, text=True, check=True).stdout)['features']


def join(lines, reach=1.5):
    """Joins open lines that meet end to end."""
    lines = [np.asarray(l) for l in lines]
    def pair():
        for i in range(len(lines)):
            for j in range(i + 1, len(lines)):
                for a in (lines[i], lines[i][::-1]):
                    for b in (lines[j], lines[j][::-1]):
                        if np.hypot(*(a[-1] - b[0])) < reach: return i, j, np.vstack([a, b])
    while (hit := pair()): i, j, one = hit; lines[i] = one; lines.pop(j)
    return lines


def main():
    walks = json.load(open(f'{HERE}/walks.json')); seen, rings, loose = set(), {'blocks': [], 'islands': []}, []
    with ThreadPoolExecutor(3) as pool: found = [f for fs in pool.map(fetch, walks) for f in fs]
    for f in found:
        if not f['geometry'] or f['properties']['objectid'] in seen: continue
        seen.add(f['properties']['objectid']); kind = 'islands' if f['properties']['layer'] == 'ISLANDS' else 'blocks'
        for l in shapely.get_parts(shapely.transform(shape(f['geometry']), lambda a: (a[:, :2] - [LON0, LAT0]) * [M_LON, M_LAT])):
            c = shapely.get_coordinates(l)
            if l.is_ring: rings[kind].append(c)
            elif kind == 'blocks': loose.append(c)
    rings['blocks'] += [l for l in join(loose) if len(l) > 3]; out = {}
    for kind, rs in rings.items():
        ps = [p for r in rs for p in shapely.get_parts(shapely.make_valid(shapely.Polygon(r)).simplify(0.1)) if p.geom_type == 'Polygon' and p.area > (2 if kind == 'islands' else 60)]
        out[kind] = sorted([[round(x, 1), round(y, 1)] for x, y in p.exterior.coords[:-1]] for p in ps); print(kind, len(ps))
    with open(f'{HERE}/curbs.json', 'w') as f: f.write('{\n' + ',\n'.join(f'"{k}":[\n' + ',\n'.join(json.dumps(r, separators=(',', ':')) for r in v) + '\n]' for k, v in out.items()) + '\n}\n')


if __name__ == '__main__': main()
