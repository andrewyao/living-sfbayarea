"""San Francisco to come: a plain block for each large project in the city's Development Pipeline, on its own lot.
  CITY=sfbayarea python cities/sfbayarea/bake/future.py <G> <OUT>
downloads the pipeline and the lots it needs into <G>/future, writes <OUT>/future/meta.json and mesh.bin.gz. The city must
be baked already: blocks stand on its height.bin.gz. Delete <G>/future to read a new quarter.

The mesh is Boston's "LBF2" (see cities/boston/bake/future.py), its last value a model's state: 0 approved, 1 under
construction, 2 proposed. meta.json adds the estimated year of each model (y), 1 where its height (h) or its outline (f) is an estimate too,
the
master plans that have homes to come but no buildings to draw (plans), and a note where a person has researched the
project (research.py): its height, lots, source and plans then replace what the pipeline says."""
import gzip, hashlib, json, os, re, sys, time
from collections import Counter
from pathlib import Path
import numpy as np, requests, shapely, shapely.affinity
from shapely.geometry import shape
sys.path[:0] = [str(Path(__file__).parent), str(Path(__file__).parents[3] / 'tools' / 'bake')]
import pipeline as pl, research
from codec import height_grid
from future_mesh import build
from geo import CITY_ID, fwd, to_local

if CITY_ID != 'sfbayarea': sys.exit('set CITY=sfbayarea')
SPREAD = 2                        # a building that needs this many times its lot must stand on more lots than the one named
G, OUT = sys.argv[1], sys.argv[2]; SRC = f'{G}/future'; os.makedirs(SRC, exist_ok=True); os.makedirs(f'{OUT}/future', exist_ok=True)
API = 'https://data.sf.gov'
# the file also names each project's planner, sponsor and contact, with a phone number: they are never asked for
FIELDS = ('blklot,nameaddr,current_status,current_status_date,approved_date_planning,new_pipeline_units,non_residential_net_gsf,non_residential_total_gsf,'
          'bpa_form_no,adu,legalization,da,height_district,description_planning,description_dbi,longitude,latitude')


def get(name, path, **q):
    p = f'{SRC}/{name}.json'
    if not os.path.exists(p):
        r = requests.get(f'{API}/{path}', params={f'${k}': v for k, v in q.items()}, headers={'User-Agent': 'open-data-client/1.0'}, timeout=90); r.raise_for_status(); r.json()
        open(p + '.part', 'wb').write(r.content); os.replace(p + '.part', p)
    return json.load(open(p, encoding='utf8'))


rows = get('pipeline', 'resource/6jgi-cpb4.json', select=FIELDS, limit=50000, order='blklot,nameaddr,current_status,new_pipeline_units')
about = get('about', 'api/views/6jgi-cpb4.json')
quarter = re.search(r'end of (20\d\d) (Q[1-4])', about.get('description', ''))
if not quarter: sys.exit('the pipeline no longer says which quarter it is')
snapshot = int(quarter[1]); picked = pl.sort(rows, snapshot)

RESEARCH = research.by_lot()
want = sorted({b for r in picked.buildings if (k := r.get('blklot')) for b in [k, *RESEARCH.get(k, {'parcels': []})['parcels']]}); LOTS = {}
key = hashlib.sha256(','.join(want).encode()).hexdigest()[:8]
for i in range(0, len(want), 80):
    for t in get(f'lots-{key}-{i}', 'resource/acdm-wktn.json', select='blklot,active,shape', limit=5000, where='blklot in(' + ','.join(f"'{x}'" for x in want[i:i + 80]) + ')'):
        if t.get('shape') and (t['blklot'] not in LOTS or t.get('active')): LOTS[t['blklot']] = to_local(shape(t['shape'])).buffer(0)

for q in RESEARCH.values():                                        # a site whose lots are all known is all of them
    got = [LOTS[b] for b in q['parcels'] if b in LOTS]
    if len(q['parcels']) > 1 and len(got) == len(q['parcels']): LOTS.update(dict.fromkeys(q['parcels'], shapely.union_all([g.buffer(.05) for g in got]).buffer(-.05)))


def needs(r, lot):
    """(height, whether it is estimated, floor area on the ground in square metres)"""
    h, guess = pl.tall(r, lot.area); q = RESEARCH.get(r['blklot']); known = research.height(q) if q else None
    if known: h, guess = known, False
    return h, guess, max(pl.built_sqft(r) * pl.SQFT / max(1, round(h / pl.STOREY)), 80)


# the whole block, streets left out, for the projects whose lot is too small for them
tight = sorted({k[:4] for r in picked.buildings if (k := r.get('blklot')) in LOTS and needs(r, LOTS[k])[2] > LOTS[k].area * SPREAD}); BLOCKS = {}
key = hashlib.sha256(','.join(tight).encode()).hexdigest()[:8]
for t in get(f'blocks-{key}', 'resource/acdm-wktn.json', select='block_num,shape', limit=50000, where='active=true and block_num in(' + ','.join(f"'{x}'" for x in tight) + ')') if tight else []:
    if t.get('shape'): BLOCKS.setdefault(t['block_num'], []).append(to_local(shape(t['shape'])).buffer(.05))
BLOCKS = {k: shapely.union_all(v) for k, v in BLOCKS.items()}

M = json.load(open(f'{OUT}/meta.json', encoding='utf8')); HG = height_grid(gzip.open(f'{OUT}/height.bin.gz').read(), M['gw'], M['gh']) / 16
def ground(xy):
    fx, fn = (xy[:, 0] - M['gx0']) / M['cell'], (xy[:, 1] - M['gn0']) / M['cell']; i, j = fx.astype(int), fn.astype(int); a, b = fx - i, fn - j
    return (HG[j, i] * (1 - a) + HG[j, i + 1] * a) * (1 - b) + (HG[j + 1, i] * (1 - a) + HG[j + 1, i + 1] * a) * b


def largest(g): return max(shapely.get_parts(g), key=lambda p: p.area, default=None) if g.geom_type != 'Polygon' else g


def footprint(lot, want_m2, block):
    """The lot less a small margin, or a smaller block in its middle when the building needs far less than the lot. The
    pipeline names one lot of a project that has several: when the building cannot fit on it, it spreads over its block."""
    if want_m2 > lot.area * SPREAD and block is not None:
        lo, hi = 0, 120
        for _ in range(12):
            d = (lo + hi) / 2; lo, hi = (lo, d) if largest(lot.buffer(d, join_style='mitre').intersection(block)).area > want_m2 else (d, hi)
        lot = largest(lot.buffer(hi, join_style='mitre').intersection(block).convex_hull.intersection(block))
    lot = largest(lot); p = largest(lot.buffer(-min(.6, lot.area ** .5 * .02)))
    if p is None or p.area < 20: return lot
    if p.area > want_m2 * 1.6:
        c = shapely.maximum_inscribed_circle(p, 1).coords[0]; k = (want_m2 / p.area) ** .5
        q = largest(shapely.affinity.scale(p, k, k, origin=c).intersection(p)) if want_m2 > 0 else None
        if q is not None and q.geom_type == 'Polygon' and q.area >= 60: p = q
    return shapely.geometry.polygon.orient(p.simplify(.3))


shapes, extra, count = [], [], Counter(picked.skipped)
for r in picked.buildings:
    lot = LOTS.get(r.get('blklot')); q = RESEARCH.get(r.get('blklot'))
    if lot is None or lot.is_empty: count['no lot'] += 1; continue
    h, guess, want_m2 = needs(r, lot); drawn = research.tiers(q) if q else None; spread = not drawn and want_m2 > lot.area * SPREAD
    p = largest(to_local(drawn[0][0])) if drawn else footprint(lot, want_m2, BLOCKS.get(r['blklot'][:4])); g = ground(np.asarray(p.exterior.coords)[:, :2]); base, rise = float(g.min()), float(g.mean() - g.min())
    tiers = [(to_local(o), a + rise, b + rise) for o, a, b in drawn] if drawn else [(p, 0, rise + h)]
    tiers[0] = (tiers[0][0], -2, tiers[0][2])                       # into the ground, so that no slope shows under it
    st = pl.state(r); stage = pl.stage(r); ok = r.get('approved_date_planning')
    shapes.append({'name': pl.name(r), 'status': st, 'ground': base, 'tiers': tiers, 'note': research.note(q, guess, spread) if q else None,
                   'record': [pl.name(r), pl.STAGES[stage][0], research.link(q) if q else None, pl.homes(r) or None, None if pl.homes(r) else int(max(pl.num(r, 'non_residential_total_gsf'), pl.num(r, 'non_residential_net_gsf'))) or None, int(ok[:4]) if ok else None]})
    extra.append((base, {'y': pl.estimate_year(stage, pl.homes(r), r.get('current_status_date'), snapshot), **({'h': 1} if guess else {}), **({'f': 1} if spread else {})}))
    count['spread over its block'] += spread; count['height estimated' if guess else 'height stated'] += 1; count['researched'] += bool(q); count['drawn from plans'] += bool(drawn)

plans = []
for q in picked.plans: x, n = fwd(q['lon'], q['lat']); plans.append({'n': q['n'], 'homes': q['homes'], 'x': round(float(x)), 'z': round(-float(n))})
body, models = build(shapes); open(f'{OUT}/future/mesh.bin.gz', 'wb').write(body)
for m, (base, more) in zip(models, extra): m['b'][4] = round(base, 1); m.update(more)
meta = {'v': hashlib.sha256(body).hexdigest()[:10], 'built': time.strftime('%Y-%m-%d'), 'credit': f'San Francisco Planning, Development Pipeline, {quarter[1]} {quarter[2]}', 'from': snapshot, 'models': models, 'plans': plans}
json.dump(meta, open(f'{OUT}/future/meta.json', 'w', encoding='utf8'), separators=(',', ':'), ensure_ascii=False)
print(len(models), 'buildings,', sum(m['p'][3] or 0 for m in models), 'homes |', len(LOTS), 'of', len(want), 'lots |', len(plans), 'plans,', sum(q['homes'] for q in plans), 'homes |', dict(count))
print('years', sorted(Counter(m['y'] for m in models).items()), '| states', sorted(Counter(m['s'] for m in models).items()), '|', len(body) >> 10, 'kB | version', meta['v'])
