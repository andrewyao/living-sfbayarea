"""Picks what is painted on the streets out of an OpenStreetMap extract, for markings.py.
  CITY=<id> python tools/bake/osm_paint.py region.osm.pbf paint.json
crossings: where people cross, how it is painted and whether traffic is stopped there, as a `line` or, where only the spot is
mapped, a point `at`; stops: stop signs; bikes: roads with a bike lane, on the left or right of the way the line runs.
Points are [east, north] in metres. A crossing nobody has described is left out. © OpenStreetMap contributors, ODbL."""
import json, sys

STYLE = {'zebra': 'zebra', 'ladder': 'ladder', 'ladder:skewed': 'ladder', 'ladder:paired': 'ladder', 'lines': 'lines', 'yes': 'lines', 'dashes': 'lines', 'surface': 'lines'}


def style(t):
    """How a crossing is painted: False where the map says it is not, None where nobody has said."""
    m, c = t.get('crossing:markings'), t.get('crossing')
    if m: return STYLE.get(m, False if m == 'no' else None)
    return {'zebra': 'zebra', 'marked': 'lines', 'uncontrolled': 'lines', 'unmarked': False, 'no': False}.get(c)


def signals(t): return 'traffic_signals' in (t.get('crossing') or '')


def bikes(t):
    """The sides of a road with a bike lane of its own."""
    has = lambda *ks: any(t.get(k) in ('lane', 'track') for k in ks); both = has('cycleway', 'cycleway:both')
    return ('l' if has('cycleway:left') or both and t.get('oneway') != 'yes' else '') + ('r' if both or has('cycleway:right') else '')


def settle(lines, points):
    """One record for each crossing. lines: (line, ids of its points, style, signals); points: id -> (place, style, signals).
    A line that says nothing of its paint takes what its point says; a point on no line stands for itself."""
    out, seen = [], set()
    for line, ids, paint, lit in lines:
        on = [points[i] for i in ids if i in points]; seen.update(ids)
        if paint is None: paint = next((p for _, p, _ in on if p), None)
        lit = lit or any(s for *_, s in on)
        if paint or lit: out.append({'line': line, 'paint': paint or None, 'signals': lit})
    return out + [{'at': at, 'paint': p, 'signals': lit} for i, (at, p, lit) in points.items() if i not in seen and p]


def main(pbf, to):
    import osmium
    from geo import E, N, S, W, fwd
    inside = lambda q: W < q.lon < E and S < q.lat < N; xy = lambda q: [round(float(v), 1) for v in fwd(q.lon, q.lat)]
    points, lines, stops, lanes = {}, [], [], []
    for o in osmium.FileProcessor(pbf, osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(osmium.filter.KeyFilter('highway')):
        t = o.tags; kind = t.get('highway')
        if o.is_node():
            if kind == 'crossing' and inside(o.location): points[o.id] = xy(o.location), style(t), signals(t)
            elif kind == 'stop' and inside(o.location): stops.append(xy(o.location))
            continue
        walk, side = t.get('footway') == 'crossing', '' if t.get('cycleway') == 'crossing' else bikes(t)
        if not walk and not side: continue
        at = [q for q in o.nodes if q.location.valid()]
        if len(at) < 2 or not any(inside(q.location) for q in at): continue
        line = [xy(q.location) for q in at]
        if walk: lines.append((line, [q.ref for q in at], style(t), signals(t)))
        else: lanes.append({'line': line, 'side': side})
    out = {'crossings': settle(lines, points), 'stops': stops, 'bikes': lanes}
    with open(to, 'w', encoding='utf8') as f: json.dump(out, f, separators=(',', ':'))
    print({k: len(v) for k, v in out.items()}, 'of them only a point', sum('at' in c for c in out['crossings']))


if __name__ == '__main__': main(*sys.argv[1:3])
