"""Simple massing for planned buildings, in the engine's LBF2 format (see web/src/live/future.ts).
A tier is (polygon in local metres [x east, n north], bottom, top), with heights in metres above the project's ground.
Status: 0 approved, 1 under construction, 2 proposed."""
import gzip, hashlib, json, os, struct
import numpy as np, shapely, mapbox_earcut as earcut


def prism(poly, y0, y1):
    """Walls and roof of one extruded polygon: vertices as (x, n, up), and triangles."""
    poly = shapely.geometry.polygon.orient(poly)
    rings = [np.asarray(r.coords)[:-1, :2] for r in (poly.exterior, *poly.interiors)]
    V, F, k = [], [], 0
    for r in rings:
        m = len(r); a = np.arange(m); b = (a + 1) % m
        V += [np.column_stack([r, np.full(m, y0)]), np.column_stack([r, np.full(m, y1)])]
        F += [np.column_stack([k + a, k + b, k + m + b]), np.column_stack([k + a, k + m + b, k + m + a])]
        k += 2 * m
    top = np.concatenate(rings); ends = np.cumsum([len(r) for r in rings]).astype('u4')
    V.append(np.column_stack([top, np.full(len(top), y1)]))
    F.append(earcut.triangulate_float64(top, ends).reshape(-1, 3).astype('i8') + k)
    return np.concatenate(V), np.concatenate(F)


def build(projects):
    """projects: dicts with name, status, ground, tiers, record, and optional note and link -> (mesh bytes, models)."""
    P, I, S, models, nv, ni = [], [], [], [], 0, 0
    for p in projects:
        vs, fs, k = [], [], 0
        for poly, a, b in p['tiers']:
            if b <= a: raise ValueError(f"{p['name']}: a tier's top is not above its bottom")
            for part in shapely.get_parts(poly):
                if part.is_empty or not part.is_valid: raise ValueError(f"{p['name']}: an invalid outline")
                v, f = prism(part, p['ground'] + a, p['ground'] + b)
                vs.append(v); fs.append(f + k); k += len(v)
        v, f = np.concatenate(vs), np.concatenate(fs)
        (x0, n0, y0), (x1, n1, y1) = v.min(0), v.max(0)
        m = {'n': p['name'], 's': p['status'], 'b': [round(float(t), 1) for t in (x0, -n1, x1, -n0, y0, y1)], 'i': [ni, int(f.size)], 'p': p['record']}
        if p.get('note'): m['note'] = p['note']
        if p.get('link'): m['g'] = p['link']
        if p.get('id'): m['id'] = p['id']
        models.append(m)
        P.append(np.column_stack([v[:, 0], v[:, 2], -v[:, 1]]).astype('<f4')); I.append((f.ravel() + nv).astype('<u4'))
        S.append(np.full(len(v), p['status'], '<f4')); nv += len(v); ni += f.size
    raw = struct.pack('<4sII', b'LBF2', nv, ni) + b''.join(np.concatenate(a).tobytes() for a in (P, I, S))
    return gzip.compress(raw, 9, mtime=0), models


def write(out, projects, credit, built):
    body, models = build(projects)
    os.makedirs(f'{out}/future', exist_ok=True)
    open(f'{out}/future/mesh.bin.gz', 'wb').write(body)
    meta = {'v': hashlib.sha256(body + json.dumps(models).encode()).hexdigest()[:10], 'built': built, 'credit': credit, 'models': models}
    json.dump(meta, open(f'{out}/future/meta.json', 'w'), separators=(',', ':'), ensure_ascii=False)
    return meta
