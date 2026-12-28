"""San Francisco's planned transit and street works, as overlay lines and a list for the Time panel.
  CITY=sfbayarea python cities/sfbayarea/bake/planned.py <OUT> [--all]
Reads cities/sfbayarea/planned/works.json and writes, beside the tiles in <OUT>, o/<id>.json.gz (one overlay for each state)
and o/meta.json, which also carries the list (web/src/live/overlays.ts). Only works a person has checked are baked; --all
bakes the unchecked ones too, for a preview that is not to be published.
The planned buildings are drawn by future.py, which takes heights, sources and outlines from planned/projects.json through
the functions here."""
import gzip, hashlib, json, os, sys, time
import numpy as np, shapely
from shapely.geometry import shape

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, '..', '..', '..', 'tools', 'bake')]

PLANNED = os.path.join(os.path.dirname(HERE), 'planned')
FT = 0.3048
GROUP = 'The city to come'
# Overlay layers: one per state, with upgrades to existing lines apart from new ones, since a layer has one color and note.
LAYERS = [('construction', 'Transit & streets being built', '#f0a43a'), ('planned-new', 'Planned transit lines & stations', '#5b9bff'),
          ('planned-upgrade', 'Planned upgrades to existing lines', '#4fc3b0'), ('planned-street', 'Planned street & bridge work', '#a8b8d8'),
          ('study', 'Transit being studied', '#c3a6e8')]


def chosen(entries, everything=False):
    """The entries to bake: only those a person has checked, unless a preview asks for all."""
    return [e for e in entries if everything or e.get('checked')]


def layer_of(w):
    if w['state'] == 'construction': return 'construction'
    if w['state'] == 'study': return 'study'
    if w['kind'] == 'existing-line-upgrade': return 'planned-upgrade'
    if w['kind'] in ('extension', 'station', 'service'): return 'planned-new'
    return 'planned-street'


def lines_of(g, to_local):
    """GeoJSON lines and points in degrees -> ([[x, n, ...]], [x, n, ...]) in metres."""
    L, P = [], []
    for f in g['features']:
        geom = to_local(shape(f['geometry']))
        for part in shapely.get_parts(geom):
            if part.geom_type == 'Point': P += [round(part.x, 1), round(part.y, 1)]
            elif part.geom_type == 'LineString' and len(part.coords) > 1: L.append([round(float(v), 1) for v in np.asarray(part.coords)[:, :2].ravel()])
    return L, P


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]; everything = '--all' in sys.argv
    if not args: raise SystemExit(__doc__)
    from geo import to_local
    OUT = args[0]; load = lambda rel: json.load(open(os.path.join(PLANNED, rel), encoding='utf8'))
    os.makedirs(f'{OUT}/o', exist_ok=True); layers = {k: ([], []) for k, *_ in LAYERS}; precision = {k: set() for k, *_ in LAYERS}; items = []
    for w in chosen(load('works.json')['works'], everything):
        it = {k: w.get(k) for k in ('id', 'name', 'state', 'summary', 'timing', 'link', 'checked')} | {'routes': w.get('routes') or [], 'layer': None, 'precision': None}
        if w.get('geometry'):
            lid = layer_of(w); g = load(w['geometry']); L, P = lines_of(g, to_local); layers[lid][0].extend(L); layers[lid][1].extend(P)
            ps = sorted({f['properties'].get('precision') for f in g['features']} - {None}); precision[lid].update(ps)
            allpts = np.array([v for l in L for v in l] + P).reshape(-1, 2); lo, hi = allpts.min(0), allpts.max(0); c = (lo + hi) / 2
            it.update(layer=lid, precision=next((k for k in ('schematic', 'approximate') if k in ps), 'design'), x=round(float(c[0]), 1), z=round(float(-c[1]), 1), span=round(float((hi - lo).max()), 1))
        items.append(it)
    listed, H = [], hashlib.sha256()
    for lid, name, color in LAYERS:
        L, P = layers[lid]
        if not L and not P: continue
        body = gzip.compress(json.dumps({'lines': L, 'points': P}, separators=(',', ':')).encode(), 9, mtime=0); open(f'{OUT}/o/{lid}.json.gz', 'wb').write(body); H.update(body)
        ps = precision[lid]; note = 'sketch' if 'schematic' in ps else 'approximate' if 'approximate' in ps else ''
        listed.append({'id': lid, 'name': name, 'color': color, 'group': GROUP, 'note': note})
    # written even when empty, so that a preview's list never outlives the preview
    json.dump({'v': H.hexdigest()[:10], 'built': time.strftime('%Y-%m-%d'), 'overlays': listed, 'works': items}, open(f'{OUT}/o/meta.json', 'w', encoding='utf8'), separators=(',', ':'), ensure_ascii=False)
    print(len(items), 'works,', len(listed), 'overlays', [l['id'] for l in listed], '(preview: unchecked works included)' if everything else '')


if __name__ == '__main__':
    main()
