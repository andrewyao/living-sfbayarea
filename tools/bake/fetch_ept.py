"""Roofs, canopy and ground from USGS 3DEP point clouds (AWS open data, public domain), in 1 m cells, a file per 1 km tile.
bake.json: "lidar": {"surveys": [{"name": "CA_SanFrancisco_1_B23", "depth": 7}, ...]}, best first.

  fetch_ept.py OUT_DIR TILES [--redo]     write OUT_DIR/{x}_{y}.npz for each tile of the JSON list TILES, skipping those there

A survey is an octree of small LAZ files, each level twice as fine; "depth" is the finest level read. The points are
hundreds of gigabytes, so they are gridded as they arrive and never kept. Each tile comes from one survey: the first
listed that covers it.

roof     u2  elevation of the highest point that looks like a hard surface (decimetres + 1000, 0 for none)
canopy   u2  the same for points that look like leaves
n, leaf  u1  points above ground in the cell, and how many of them look like leaves
ground   u2  elevation of the ground in 4 m cells, carried in under buildings
survey       which survey

Santa Clara's survey labels buildings and plants. The others label only ground and noise, so there a pulse that came back
as one echo counts as hard and one that came back as several counts as leaves. Roof edges and wires also split a pulse."""
import collections, concurrent.futures as cf, io, json, os, sys, time
import numpy as np
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from geo import CITY_DIR, TILE, fwd

BASE = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public'
R = 6378137.0
RES, GRES = 1, 4                    # metres: surface cells, ground cells
TOP_OFFSET = 1000
BLOCK, PAD = 4, 64                  # tiles fetched together, and the metres of ground read around them
GROUND, NOISE, PLANT, BUILDING = (2, 9, 11), (7, 18), (3, 4, 5), 6


def local(mx, my):
    """Web Mercator metres to the bake frame."""
    return fwd(np.degrees(np.asarray(mx) / R), np.degrees(2 * np.arctan(np.exp(np.asarray(my) / R)) - np.pi / 2))


class Grid:
    """What the points of one window (x0, n1 = west and north edges) say about each cell."""
    def __init__(s, x0, n1, w, h):
        s.x0, s.n1, s.w, s.h = x0, n1, w, h; N = w * h // RES ** 2; G = w * h // GRES ** 2
        s.roof, s.canopy = np.full(N, -np.inf, 'f4'), np.full(N, -np.inf, 'f4'); s.n, s.leaf = np.zeros(N, 'u4'), np.zeros(N, 'u4')
        s.total, s.count = np.zeros(G), np.zeros(G, 'u4')

    def add(s, x, n, z, cls, returns):
        ok = (x >= s.x0) & (x < s.x0 + s.w) & (n > s.n1 - s.h) & (n <= s.n1) & ~np.isin(cls, NOISE)
        x, n, z, cls, returns = x[ok], n[ok], z[ok], cls[ok], returns[ok]
        def cell(res, m): return ((s.n1 - n[m]) // res).astype('i8') * (s.w // res) + ((x[m] - s.x0) // res).astype('i8')
        g = np.isin(cls, GROUND); up = ~g; leaf = up & (np.isin(cls, PLANT) | ((cls != BUILDING) & (returns > 1))); hard = up & ~leaf
        c = cell(GRES, g); np.add.at(s.total, c, z[g]); np.add.at(s.count, c, 1)       # only the cells a file touches: there are many small files
        np.maximum.at(s.roof, cell(RES, hard), z[hard].astype('f4')); c = cell(RES, leaf); np.maximum.at(s.canopy, c, z[leaf].astype('f4'))
        np.add.at(s.leaf, c, 1); np.add.at(s.n, cell(RES, up), 1)

    def layers(s):
        """The arrays of a tile file over the whole window, or None when the survey has no ground here."""
        k = s.h // GRES, s.w // GRES; count = s.count.reshape(k)
        if count.max() == 0: return None
        ground = fill(s.total.reshape(k), count); under = np.repeat(np.repeat(ground, GRES // RES, 0), GRES // RES, 1)
        def pack(top):
            top = top.reshape(s.h // RES, s.w // RES)
            with np.errstate(invalid='ignore'): ok = np.isfinite(top) & (top - under > -3) & (top - under < 400)
            return np.where(ok, np.round(np.where(ok, top, 0) * 10) + TOP_OFFSET, 0).clip(0, 65535).astype('u2')
        small = lambda a: np.minimum(a, 255).astype('u1').reshape(s.h // RES, s.w // RES)
        return dict(roof=pack(s.roof), canopy=pack(s.canopy), n=small(s.n), leaf=small(s.leaf), ground=np.where(np.isfinite(ground), np.round(np.nan_to_num(ground) * 10) + TOP_OFFSET, 0).clip(0, 65535).astype('u2'))


def fill(total, count):
    """Ground under buildings, from the ground around them: the finest blur that reaches each empty cell."""
    from scipy.ndimage import gaussian_filter
    mean = np.where(count > 0, total / np.maximum(count, 1), 0).astype('f4'); out = np.where(count > 0, mean, np.nan); on = (count > 0).astype('f4')
    for s in (1, 2, 4, 8, 16, 32):
        gap = np.isnan(out)
        if not gap.any(): break
        w = gaussian_filter(on, s, truncate=3); v = gaussian_filter(mean, s, truncate=3)
        use = gap & (w > .02); out[use] = v[use] / w[use]
    return out


class Index:
    """Which files of a survey hold points for a window, read from its hierarchy pages as they are needed."""
    def __init__(s, name, depth, get):
        s.name, s.depth, s.get = name, depth, get; s.b = get(f'{BASE}/{name}/ept.json').json()['bounds']; s.pages = {}
    def box(s, k):
        d, i, j, _ = map(int, k.split('-')); q = (s.b[3] - s.b[0]) / 2 ** d
        return *map(float, local(s.b[0] + i * q, s.b[1] + j * q)), *map(float, local(s.b[0] + (i + 1) * q, s.b[1] + (j + 1) * q))
    def page(s, k):
        if k not in s.pages: s.pages[k] = s.get(f'{BASE}/{s.name}/ept-hierarchy/{k}.json').json()
        return s.pages[k]
    def files(s, x0, n0, x1, n1, net):
        """[(key, points, box)] down to the survey's depth."""
        found, todo, seen = [], ['0-0-0-0'], {'0-0-0-0'}
        while todo:
            more = []
            for p in net.map(s.page, todo):
                for k, c in p.items():
                    if c == 0 or int(k.split('-')[0]) > s.depth: continue
                    b = s.box(k)
                    if not (b[0] < x1 and b[2] > x0 and b[1] < n1 and b[3] > n0): continue
                    if c > 0: found.append((k, c, b))
                    elif k not in seen: seen.add(k); more.append(k)
            todo = more
        return found


def covered(files, tx, ty, depth):
    """How much of a tile a survey reaches, from its files at the finest levels (0 to 1)."""
    on = np.zeros((20, 20), bool); c = (np.arange(20) + .5) * TILE / 20
    for k, _, b in files:
        if int(k.split('-')[0]) < depth - 1: continue
        X, N = tx * TILE + c, ty * TILE + c; on |= ((N >= b[1]) & (N < b[3]))[:, None] & ((X >= b[0]) & (X < b[2]))[None]
    return float(on.mean())


def session():
    import requests
    from requests.adapters import HTTPAdapter, Retry
    s = requests.Session(); s.mount('https://', HTTPAdapter(pool_maxsize=32, max_retries=Retry(5, backoff_factor=1, status_forcelist=(500, 502, 503, 504))))
    def get(u):
        for k in range(6):
            try: r = s.get(u, timeout=90); break
            except requests.RequestException:       # a connection lost partway through a file is not retried by Retry
                if k == 5: raise
                time.sleep(2 ** k)
        r.raise_for_status(); return r
    return get


_state = {}
def block(job):
    """Fetch and grid the wanted tiles of one block. Returns [(tile, survey, bytes)]."""
    import laspy
    tiles, surveys, out = job
    if not _state: _state['get'] = session(); _state['index'] = {}
    get, index = _state['get'], _state['index']; done = []
    def none(t): np.savez(f'{out}/{t[0]}_{t[1]}.npz', survey=''); done.append((t, None, 0))       # so a later run does not ask again
    with cf.ThreadPoolExecutor(16) as net:
        a, b = min(t[0] for t in tiles) * TILE, min(t[1] for t in tiles) * TILE; c, d = (max(t[0] for t in tiles) + 1) * TILE, (max(t[1] for t in tiles) + 1) * TILE
        share, files = {}, {}
        for s in surveys:
            key = s['name'], s['depth']; i = index.get(key) or index.setdefault(key, Index(*key, get))
            files[s['name']] = i.files(a - PAD, b - PAD, c + PAD, d + PAD, net)
            for t in tiles: share[t, s['name']] = covered(files[s['name']], *t, s['depth'])
        chosen = collections.defaultdict(list)
        for t in tiles:
            best = max(share[t, s['name']] for s in surveys)
            if best > 0: chosen[next(s['name'] for s in surveys if share[t, s['name']] >= .9 * best)].append(t)
            else: none(t)
        for name, ts in chosen.items():
            x0, n0 = min(t[0] for t in ts) * TILE - PAD, min(t[1] for t in ts) * TILE - PAD; x1, n1 = (max(t[0] for t in ts) + 1) * TILE + PAD, (max(t[1] for t in ts) + 1) * TILE + PAD
            near = [k for k, _, q in files[name] if any(q[0] < (t[0] + 1) * TILE + PAD and q[2] > t[0] * TILE - PAD and q[1] < (t[1] + 1) * TILE + PAD and q[3] > t[1] * TILE - PAD for t in ts)]
            g = Grid(x0, n1, x1 - x0, n1 - n0); size = 0
            def points(k): r = get(f'{BASE}/{name}/ept-data/{k}.laz').content; p = laspy.read(io.BytesIO(r)); return len(r), (*local(p.x, p.y), np.asarray(p.z), np.asarray(p.classification), np.asarray(p.number_of_returns))
            for i in range(0, len(near), 48):       # a few at a time, so points do not pile up faster than they are gridded
                for got, p in net.map(points, near[i:i + 48]): size += got; g.add(*p)
            L = g.layers()
            for t in ts:
                if L is None: none(t); continue
                def cut(v, res): r, k, m = (n1 - (t[1] + 1) * TILE) // res, (t[0] * TILE - x0) // res, TILE // res; return v[r:r + m, k:k + m]
                part = f'{out}/{t[0]}_{t[1]}.part.npz'
                np.savez_compressed(part, survey=name, **{k: cut(v, GRES if k == 'ground' else RES) for k, v in L.items()}); os.replace(part, f'{out}/{t[0]}_{t[1]}.npz')
                done.append((t, name, size // len(ts)))
    return done


def main(out, tiles, redo=False):
    surveys = json.load(open(os.path.join(CITY_DIR, 'bake.json'), encoding='utf8'))['lidar']['surveys']; os.makedirs(out, exist_ok=True); t0 = time.time()
    blocks = collections.defaultdict(list)
    for x, y in tiles:
        if redo or not os.path.exists(f'{out}/{x}_{y}.npz'): blocks[x // BLOCK, y // BLOCK].append((x, y))
    print(sum(map(len, blocks.values())), 'tiles in', len(blocks), 'blocks', flush=True); by, size = collections.Counter(), 0
    with cf.ProcessPoolExecutor(min(8, max(2, (os.cpu_count() or 4) - 4))) as ex:
        for k, r in enumerate(cf.as_completed([ex.submit(block, (ts, surveys, out)) for ts in blocks.values()]), 1):
            r = r.result(); by.update(n or 'none' for _, n, _ in r); size += sum(z for *_, z in r)
            if k % 10 == 0 or k == len(blocks): print(f'[{time.time() - t0:5.0f}] {k}/{len(blocks)} blocks, {size / 1e9:.1f} GB read', dict(by), flush=True)


if __name__ == '__main__': main(sys.argv[1], [tuple(t) for t in json.load(open(sys.argv[2]))], '--redo' in sys.argv)
