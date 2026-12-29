"""Traces the streets the map can walk along into walks.json, from the OpenStreetMap extract the bake already downloaded.
  CITY=sfbayarea PYTHONPATH=tools/bake:cities/sfbayarea/planned .geo/venv-world/bin/python cities/sfbayarea/walks.py [G]     G defaults to .geo/sfbayarea
Each walk is the shortest way along one street between two fixed ends. Without fixed ends a street with two carriageways
(Market) would run up one side and back down the other."""
import collections, heapq, json, os, pickle, sys
import numpy as np, shapely
from trace_works import box, corner

HERE = os.path.dirname(os.path.abspath(__file__))
SF = box(-122.52, 37.70, -122.37, 37.82)


def route(roads, name, a, b):
    """The shortest way along a street's roadway, from the node nearest a to the node nearest b."""
    near = collections.defaultdict(list)
    for r in roads:
        if r[6] != name or r[1] > 5 or r[2] or r[12] == 'busway': continue
        c = [tuple(float(v) for v in np.round(p, 1)) for p in r[0].coords]
        for p, q in zip(c, c[1:]):
            d = float(np.hypot(p[0] - q[0], p[1] - q[1])); near[p].append((d, q)); near[q].append((d, p))
    start, end = (min(near, key=lambda p: np.hypot(p[0] - q[0], p[1] - q[1])) for q in (a, b))
    dist, back, todo = {start: 0}, {}, [(0, start)]
    while todo:
        d, p = heapq.heappop(todo)
        if d > dist[p]: continue
        for w, q in near[p]:
            if d + w < dist.get(q, float('inf')): dist[q] = d + w; back[q] = p; heapq.heappush(todo, (d + w, q))
    if end not in dist: raise SystemExit(f'{name}: no way from {start} to {end}')
    way = [end]
    while way[-1] != start: way.append(back[way[-1]])
    return shapely.LineString(way[::-1])


def main():
    G = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.dirname(HERE)), '.geo', 'sfbayarea')
    roads = [r for r in pickle.load(open(f'{G}/osm/layers.pkl', 'rb'))['road'] if r[6] and r[0].intersects(SF)]
    castro = corner(roads, 'Market Street', 'Castro Street')
    walks = [('market', 'Market Street', 'the Ferry Building', 'Castro Street', (-3949, 493), (castro.x, castro.y)),
             ('valencia', 'Valencia Street', 'Market Street', 'Mission Street', (-6400, -1931), (-6156, -4928)),
             ('lombard', 'Lombard Street', 'the Presidio', 'Telegraph Hill', (-8920, 845), (-4986, 1516))]
    out = []
    for id, name, start, end, a, b in walks:
        line = route(roads, name, a, b).simplify(0.5)
        # the page's frame has z pointing south
        out.append({'id': id, 'name': name, 'from': start, 'to': end, 'line': [[round(x, 1), round(-y, 1)] for x, y in line.coords]})
        print(name, round(line.length), 'm', len(line.coords), 'points')
    with open(f'{HERE}/walks.json', 'w') as f: f.write('[\n' + ',\n'.join(json.dumps(w, separators=(',', ':')) for w in out) + '\n]\n')


if __name__ == '__main__': main()
