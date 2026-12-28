"""What people have found out about single projects (cities/sfbayarea/planned/projects.json, begun by barrybecker4):
heights from the city's documents, every lot of a site, a source to link, and outlines drawn from approved plans.
future.py prefers it to what it reads from the pipeline."""
import json
from pathlib import Path
from shapely.geometry import shape

PLANNED = Path(__file__).parents[1] / 'planned'
FT, STOREY = 0.3048, 3.2


def load(rel): return json.loads((PLANNED / rel).read_text(encoding='utf8'))


def by_lot():
    """Each researched project under each of its lots."""
    return {lot: p for p in load('projects.json')['projects'] for lot in p['parcels']}


def height(p):
    """The height in metres, or None. A zoning height district is never a height."""
    if p.get('heightFrom') == 'published' and p.get('heightFt'): return float(p['heightFt']) * FT
    if p.get('stories') and p.get('heightFrom') in ('stories', 'published'): return int(p['stories']) * STOREY + 1.5
    return None


def tiers(p, load_geometry=load):
    """[(outline in degrees, bottom, top in metres)] from a project's plans or model, or None when it has neither."""
    if p.get('shapeFrom') not in ('plans', 'model'): return None
    g = p.get('geometry')
    if not g: raise SystemExit(f"{p['id']}: shapeFrom {p['shapeFrom']} needs a geometry file")
    out = []
    for f in load_geometry(g)['features']:
        a, b, poly = float(f['properties']['bottomFt']) * FT, float(f['properties']['topFt']) * FT, shape(f['geometry'])
        if not poly.is_valid or poly.is_empty: raise SystemExit(f"{p['id']}: an invalid outline in {g}")
        if b <= a: raise SystemExit(f"{p['id']}: a tier in {g} has its top below its bottom")
        out.append((poly, a, b))
    return out


def link(p): return p['link'] if str(p.get('link') or '').startswith('https://') else None


def note(p, guess=False, spread=False):
    """How the shape and height on the map are known, for the card."""
    if p.get('shapeFrom') in ('plans', 'model'): s = f"Shape from the plans ({p.get('revision') or 'revision not recorded'})."
    else: s = 'A plain block, not the design' + ('; footprint estimated.' if spread else '.')
    if p.get('heightFrom') == 'published': s += f" Height {round(p['heightFt'])} ft from the city's records."
    elif height(p): s += f" Height estimated from {p['stories']} stories."
    elif guess: s += ' Height estimated.'
    if p.get('note'): s += ' ' + p['note']
    return s + (f" Checked {p['checked']}." if p.get('checked') else ' Not yet checked by a person.')
