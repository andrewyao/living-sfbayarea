"""Fetches the city's curb lines and closes them into blocks and islands, for tools/bake/curbs.py.
  CITY=sfbayarea PYTHONPATH=tools/bake .geo/venv-world/bin/python cities/sfbayarea/curbs.py .geo/sfbayarea/misc/curbs.json
Source: Curbs and Islands, San Francisco Public Works via DataSF (public domain), last changed in 2016. Some blocks are open
where a line is missing; the gap runs along the straight side of a block, so a straight line closes it."""
import json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np, shapely
from scipy.spatial import cKDTree
from shapely.geometry import shape
from geo import LAT0, LON0, M_LAT, M_LON

URL, PAGE = 'https://data.sf.gov/resource/emxt-b6yg', 1000


def ask(path): return json.loads(subprocess.run(['curl', '-fsSL', '-m', '90', '--retry', '4', '--retry-all-errors', '--compressed', URL + path], capture_output=True, text=True, check=True).stdout)


def fetch():
    n = int(ask('.json?$select=count(*)')[0]['count'])
    with ThreadPoolExecutor(3) as pool: got = [f for p in pool.map(lambda k: ask(f'.geojson?$order=objectid&$limit={PAGE}&$offset={k}')['features'], range(0, n, PAGE)) for f in p]
    if len(got) != n: raise SystemExit(f'{len(got)} curb lines came of {n}')
    return got


def join(lines, reach=1.5):
    """Joins open lines that meet end to end, each end to the nearest one."""
    lines = [np.asarray(l, float) for l in lines]
    if len(lines) < 2: return lines
    ends = np.array([e for l in lines for e in (l[0], l[-1])]); mate = {}
    # end 2k is where line k starts and 2k + 1 where it stops
    for _, a, b in sorted((float(np.hypot(*(ends[a] - ends[b]))), a, b) for a, b in cKDTree(ends).query_pairs(reach)):
        if a // 2 != b // 2 and a not in mate and b not in mate: mate[a], mate[b] = b, a
    out, used = [], set()
    for start in [*(e for e in range(len(ends)) if e not in mate), *range(0, len(ends), 2)]:      # from a loose end, then what is left runs in rings
        line, e = [], start
        while e is not None and e // 2 not in used: used.add(e // 2); line.append(lines[e // 2][::-1] if e % 2 else lines[e // 2]); e = mate.get(e ^ 1)
        if line: out.append(np.vstack(line))
    return out


def close(features):
    rings, loose = {'blocks': [], 'islands': []}, []
    for f in features:
        if not f['geometry']: continue
        kind = 'islands' if f['properties']['layer'] == 'ISLANDS' else 'blocks'
        for l in shapely.get_parts(shapely.transform(shape(f['geometry']), lambda a: (a[:, :2] - [LON0, LAT0]) * [M_LON, M_LAT])):
            c = shapely.get_coordinates(l)
            if l.is_ring: rings[kind].append(c)
            elif kind == 'blocks': loose.append(c)
    rings['blocks'] += [l for l in join(loose) if len(l) > 3]; out = {}
    for kind, rs in rings.items():
        ps = [p for r in rs for p in shapely.get_parts(shapely.make_valid(shapely.Polygon(r)).simplify(0.1)) if p.geom_type == 'Polygon' and p.area > (2 if kind == 'islands' else 60)]
        out[kind] = sorted([[round(x, 1), round(y, 1)] for x, y in p.exterior.coords[:-1]] for p in ps)
    return out


def main(to):
    out = close(fetch()); print({k: len(v) for k, v in out.items()})
    with open(to, 'w', encoding='utf8') as f: json.dump(out, f, separators=(',', ':'))


if __name__ == '__main__': main(sys.argv[1])
