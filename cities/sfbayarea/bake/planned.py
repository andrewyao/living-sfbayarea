"""The city to come for San Francisco: planned buildings as simple shapes, planned works as lines, and a list of both.
  CITY=sfbayarea PYTHONPATH=tools/bake python cities/sfbayarea/bake/planned.py <OUT> [--all]
Reads cities/sfbayarea/planned/projects.json and works.json. Only entries a person has checked are baked; --all bakes
the unchecked ones too, for a preview that is not to be published. Writes, beside the tiles in <OUT>:
  future/meta.json, future/mesh.bin.gz   the buildings (web/src/live/future.ts)
  o/meta.json, o/<id>.json.gz             the works, one overlay per state (web/src/live/overlays.ts)
  future/projects.json                    the list in the Time panel
Parcel outlines are downloaded once into <G>/planned/parcels.json (G is $G, or .geo/sfbayarea). Run it again after any
full bake: it reads the ground from <OUT>/height.bin.gz."""
import gzip, hashlib, json, os, sys, time
import numpy as np, shapely, shapely.affinity
from shapely.geometry import shape

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from future_mesh import write  # noqa: E402

PLANNED = os.path.join(os.path.dirname(HERE), 'planned')
FT = 0.3048
STATE = {'approved': 0, 'construction': 1, 'proposed': 2}
WORDS = {'approved': 'Approved, not yet built', 'construction': 'Under construction', 'proposed': 'Proposed'}
BASE_FT, LOW_FT, FLOOR_FT = 65, 85, 11000           # a tower's base; a block no taller than this is one mass; a tower floor
CREDIT = 'Simple shapes from San Francisco Planning records, drawn by this project'
GROUP = 'The city to come'
# Overlay layers: one per state, with upgrades to existing lines apart from new ones, since a layer has one color and note.
LAYERS = [('construction', 'Transit & streets being built', '#f0a43a'), ('planned-new', 'Planned transit lines & stations', '#5b9bff'),
          ('planned-upgrade', 'Planned upgrades to existing lines', '#4fc3b0'), ('planned-street', 'Planned street & bridge work', '#a8b8d8'),
          ('study', 'Transit being studied', '#c3a6e8')]


def chosen(entries, everything=False):
    """The entries to bake: only those a person has checked, unless a preview asks for all."""
    return [e for e in entries if everything or e.get('checked')]


def stories_ft(n):
    """A height from a number of stories: 15 ft for the ground floor and 10.5 ft for each above."""
    return 15 + 10.5 * (n - 1)


def height(p):
    """(feet, how it is known) for an entry, or (None, 'none'). A zoning height district is never a height."""
    if p.get('heightFrom') == 'published' and p.get('heightFt'): return float(p['heightFt']), 'published'
    if p.get('stories') and p.get('heightFrom') in ('stories', 'published'): return stories_ft(int(p['stories'])), 'stories'
    return None, 'none'


def layer_of(w):
    if w['state'] == 'construction': return 'construction'
    if w['state'] == 'study': return 'study'
    if w['kind'] == 'existing-line-upgrade': return 'planned-upgrade'
    if w['kind'] in ('extension', 'station', 'service'): return 'planned-new'
    return 'planned-street'


def largest(g):
    parts = [p for p in shapely.get_parts(g) if not p.is_empty and p.area > 0]
    return max(parts, key=lambda p: p.area) if parts else None


def tower(site):
    """A tower set in from the edges of its site, no larger than about FLOOR_FT square feet a floor."""
    inset = largest(site.buffer(-3, join_style='mitre')) or site; limit = FLOOR_FT * FT * FT
    if inset.area <= limit: return inset
    c = inset.centroid; k = (limit / inset.area) ** 0.5
    return largest(shapely.intersection(shapely.affinity.scale(inset, k, k, origin=c), inset)) or inset


def tiers_for(p, site, load_geometry):
    """(tiers in metres above the ground, the shape's basis). Best available first: drawn tiers, simple massing, the site."""
    if p.get('shapeFrom') in ('plans', 'model'):
        g = p.get('geometry')
        if not g: raise SystemExit(f"{p['id']}: shapeFrom {p['shapeFrom']} needs a geometry file")
        tiers = []
        for f in load_geometry(g)['features']:
            a, b = float(f['properties']['bottomFt']) * FT, float(f['properties']['topFt']) * FT
            poly = shape(f['geometry'])
            if not poly.is_valid or poly.is_empty: raise SystemExit(f"{p['id']}: an invalid outline in {g}")
            if b <= a: raise SystemExit(f"{p['id']}: a tier in {g} has its top below its bottom")
            tiers.append((poly, a, b))
        return tiers, p['shapeFrom']
    ft, how = height(p)
    if p.get('shapeFrom') == 'parcel' and ft:
        h = ft * FT; block = largest(site.buffer(-0.6, join_style='mitre')) or site
        if ft <= LOW_FT: return [(block, 0, h)], 'parcel'
        return [(block, 0, BASE_FT * FT), (tower(site), BASE_FT * FT, h)], 'parcel'
    return [(largest(site.buffer(-0.5, join_style='mitre')) or site, 0, 1.0)], 'site'


def note_of(p, basis, how, ft):
    s = {'plans': f"Shape from the plans ({p.get('revision') or 'revision not recorded'}).", 'model': 'Shape from the project\'s own 3D model.',
         'parcel': 'Simple shape on the lot, not the design.', 'site': 'Site only: the layout or height is not settled.'}[basis]
    if basis != 'site': s += {'published': f' Height {round(ft)} ft from the city\'s records.', 'stories': f" Height estimated from {p.get('stories')} stories.", 'none': ''}[how]
    s += f" Checked {p['checked']}." if p.get('checked') else ' Not yet checked by a person.'
    return (s + (' ' + p['note'] if p.get('note') else '')).strip()


def record(p):
    year = int(p['statusDate'][:4]) if p.get('status') == 'approved' and p.get('statusDate') else None
    link = p.get('link') if str(p.get('link') or '').startswith('https://') else None
    return [p['name'], WORDS[p['status']], link, p.get('homes'), p.get('sqft'), year]


def parcels(ids, cache):
    """Parcel outlines by block and lot, downloaded once."""
    have = json.load(open(cache)) if os.path.exists(cache) else {}
    need = sorted(set(ids) - set(have))
    if need:
        import requests
        q = ','.join(f"'{b}'" for b in need)
        rows = requests.get('https://data.sf.gov/resource/acdm-wktn.json', params={'$select': 'blklot,active,shape', '$where': f'blklot in ({q})', '$limit': 1000},
                            timeout=90, headers={'User-Agent': 'open-data-client/1.0'}).json()
        for r in sorted(rows, key=lambda r: not r.get('active')):          # an active outline wins over a retired one
            if r.get('shape'): have.setdefault(r['blklot'], r['shape'])
        json.dump(have, open(cache, 'w'))
    missing = [b for b in ids if b not in have]
    if missing: print('no outline for parcels', missing)
    return have


def ground_of(out):
    """The lowest terrain under a shape, from the baked height grid."""
    from geo import GX0, GN0, CELL, GW, GH
    from codec import height_grid
    HG = height_grid(gzip.open(f'{out}/height.bin.gz').read(), GW, GH) / 16.0
    def h(x, n):
        fx = np.clip((np.asarray(x) - GX0) / CELL, 0, GW - 1.001); fn = np.clip((np.asarray(n) - GN0) / CELL, 0, GH - 1.001)
        i, j = fx.astype(int), fn.astype(int); a, b = fx - i, fn - j
        return (HG[j, i] * (1 - a) + HG[j, i + 1] * a) * (1 - b) + (HG[j + 1, i] * (1 - a) + HG[j + 1, i + 1] * a) * b
    def low(g):
        pts = [np.asarray(g.exterior.coords) if g.geom_type == 'Polygon' else np.concatenate([np.asarray(q.exterior.coords) for q in g.geoms])]
        x0, n0, x1, n1 = g.bounds; gx, gn = np.meshgrid(np.arange(x0, x1, CELL / 2), np.arange(n0, n1, CELL / 2))
        inside = shapely.contains_xy(g, gx.ravel(), gn.ravel()); pts.append(np.column_stack([gx.ravel()[inside], gn.ravel()[inside]]))
        p = np.concatenate(pts); return float(h(p[:, 0], p[:, 1]).min())
    return low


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
    from geo import to_local, ROOT
    OUT = args[0]; G = os.environ.get('G') or os.path.join(ROOT, '.geo', 'sfbayarea'); os.makedirs(f'{G}/planned', exist_ok=True)
    load = lambda rel: json.load(open(os.path.join(PLANNED, rel)))
    projects, works = chosen(load('projects.json')['projects'], everything), chosen(load('works.json')['works'], everything)
    built = time.strftime('%Y-%m-%d')

    outlines = parcels([b for p in projects for b in p['parcels']], f'{G}/planned/parcels.json')
    low = ground_of(OUT); shapes, items = [], []
    for p in projects:
        polys = [to_local(shape(outlines[b])) for b in p['parcels'] if b in outlines]
        if not polys: print('skipped, no outline:', p['id']); continue
        site = largest(shapely.union_all([q.buffer(0.05) for q in polys]).buffer(-0.05))
        tiers, basis = tiers_for(p, site, load)
        if basis in ('plans', 'model'): tiers = [(to_local(poly), a, b) for poly, a, b in tiers]
        ft, how = height(p)
        shapes.append({'id': p['id'], 'name': p['name'], 'status': STATE[p['status']], 'ground': low(shapely.union_all([t[0] for t in tiers])), 'tiers': tiers,
                       'record': record(p), 'note': note_of(p, basis, how, ft), 'link': p.get('geometrySource')})
        c = site.centroid
        items.append({'id': p['id'], 't': 'building', 'name': p['name'], 'state': p['status'], 'height': round(ft) if ft and basis != 'site' else None,
                      'heightFrom': how if basis != 'site' else 'none', 'shape': basis, 'link': record(p)[2], 'x': round(c.x, 1), 'z': round(-c.y, 1), 'checked': p.get('checked')})

    if shapes:
        meta = write(OUT, shapes, CREDIT, built)
        print(len(shapes), 'buildings:', {k: sum(1 for s in shapes if s['status'] == v) for k, v in STATE.items()}, '| version', meta['v'])

    os.makedirs(f'{OUT}/o', exist_ok=True); layers = {k: ([], []) for k, *_ in LAYERS}; precision = {k: set() for k, *_ in LAYERS}
    for w in works:
        lid = layer_of(w); it = {'id': w['id'], 't': 'work', 'name': w['name'], 'state': w['state'], 'kind': w['kind'], 'summary': w['summary'], 'routes': w.get('routes') or [],
                                 'timing': w.get('timing'), 'opens': w.get('opens'), 'link': w.get('link'), 'layer': None, 'precision': None, 'checked': w.get('checked')}
        if w.get('geometry'):
            g = load(w['geometry']); L, P = lines_of(g, to_local); layers[lid][0].extend(L); layers[lid][1].extend(P)
            ps = sorted({f['properties'].get('precision') for f in g['features']} - {None}); precision[lid].update(ps)
            allpts = np.array([v for l in L for v in l] + P).reshape(-1, 2)
            it.update(layer=lid, precision=ps[0] if len(ps) == 1 else ', '.join(ps), x=round(float(allpts[:, 0].mean()), 1), z=round(float(-allpts[:, 1].mean()), 1),
                      span=round(float(np.ptp(allpts, axis=0).max()), 1))
        items.append(it)
    listed, H = [], hashlib.sha256()
    for lid, name, color in LAYERS:
        L, P = layers[lid]
        if not L and not P: continue
        body = gzip.compress(json.dumps({'lines': L, 'points': P}, separators=(',', ':')).encode(), 9, mtime=0); open(f'{OUT}/o/{lid}.json.gz', 'wb').write(body); H.update(body)
        ps = precision[lid]; note = 'sketch' if 'schematic' in ps else 'approximate' if 'approximate' in ps else ''
        listed.append({'id': lid, 'name': name, 'color': color, 'group': GROUP, 'note': note})
    if listed:
        json.dump({'v': H.hexdigest()[:10], 'built': built, 'overlays': listed}, open(f'{OUT}/o/meta.json', 'w'), separators=(',', ':'))
        print(len(listed), 'overlays:', [l['id'] for l in listed])

    checked = sorted(i['checked'] for i in items if i.get('checked'))
    os.makedirs(f'{OUT}/future', exist_ok=True)
    json.dump({'built': built, 'checked': checked[-1] if checked else None, 'preview': everything, 'items': items}, open(f'{OUT}/future/projects.json', 'w'), separators=(',', ':'), ensure_ascii=False)
    print(len(items), 'entries in the list', '(preview: unchecked entries included)' if everything else '')


if __name__ == '__main__':
    main()
