"""Height above ground from USGS 3DEP point clouds (AWS open data, public domain), for places with no ready-made raster.
Which surveys comes from bake.json: "lidar": {"ept": ["CA_SanFrancisco_1_B23"], "depth": 7}.

  fetch_ept.py CACHE_DIR RAS_DIR     keep the point files in CACHE_DIR and write, in 2 m cells over the bake frame,
    RAS_DIR/hag2.npy     height above ground, in the format of rasters.py
    RAS_DIR/top2.npy     the elevation of the same surface: uint16 decimetres + 1000, 0 where nothing was measured

A survey is an octree of small LAZ files, each level twice as fine. Level 7 of the San Francisco one is a point every
1.3 m. Files already in CACHE_DIR are not fetched again.

The survey labels ground and noise but not roofs or trees. A roof sends back a single echo and a tree usually several,
so heights come from single echoes only: most cells under trees stay empty instead of passing for a roof."""
import json, os, sys, time, concurrent.futures as cf
import numpy as np
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from geo import CITY_DIR, TILE, TX0, TY0, TX1, TY1, GX0, GN0, fwd, inv

BASE = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public'
R = 6378137.0
RES, GRES = 2, 4                    # metres: roof cells, ground cells
EMPTY = 65535
TOP_OFFSET = 1000
X_END, N_END = (TX1 + 1) * TILE, (TY1 + 1) * TILE


def local(mx, my):
    """Web Mercator metres to the bake frame."""
    return fwd(np.degrees(np.asarray(mx) / R), np.degrees(2 * np.arctan(np.exp(np.asarray(my) / R)) - np.pi / 2))


def grid(x, n, z, cls, returns, win):
    """One file's share of the window (x0, n1, width m, height m): sparse (cell, highest roof) and (cell, sum, count) of ground."""
    x0, n1, w, h = win
    ok = (x >= x0) & (x < x0 + w) & (n > n1 - h) & (n <= n1) & (cls != 7) & (cls != 18)
    x, n, z, cls, returns = x[ok], n[ok], z[ok], cls[ok], returns[ok]
    def cell(res, m): return ((n1 - n[m]) // res).astype('i8') * int(w // res) + ((x[m] - x0) // res).astype('i8')
    g = cls == 2; r = (returns == 1) & ~g
    cg, ig = np.unique(cell(GRES, g), return_inverse=True); cr, ir = np.unique(cell(RES, r), return_inverse=True)
    top = np.full(len(cr), -np.inf); np.maximum.at(top, ir, z[r])
    return cr, top, cg, np.bincount(ig, z[g], len(cg)), np.bincount(ig, minlength=len(cg))


def read(path, win):
    import laspy
    p = laspy.read(path); x, n = local(p.x, p.y)
    return grid(x, n, np.asarray(p.z), np.asarray(p.classification), np.asarray(p.number_of_returns), win)


def fill(total, count):
    """Ground under buildings, from the ground around them: the finest blur that reaches each empty cell."""
    from scipy.ndimage import gaussian_filter
    out = np.where(count > 0, total / np.maximum(count, 1), np.nan)
    for s in (1, 2, 4, 8, 16, 32):
        gap = np.isnan(out)
        if not gap.any(): break
        w = gaussian_filter((count > 0).astype('f4'), s, truncate=3); v = gaussian_filter(np.where(count > 0, total / np.maximum(count, 1), 0).astype('f4'), s, truncate=3)
        use = gap & (w > .02); out[use] = v[use] / w[use]
    return out


def above_ground(top, total, count):
    """(hag2, top2) for a window. A cell with ground and nothing on it is 0 above ground; one with neither is empty."""
    ground = np.kron(fill(total, count), np.ones((GRES // RES,) * 2)); bare = np.kron(count > 0, np.ones((GRES // RES,) * 2, bool))
    h = np.where(np.isfinite(top), top - ground, np.where(bare, 0, np.nan))
    ok = np.isfinite(h) & (h > -3) & (h < 400)
    h = np.where(ok, np.clip(h, 0, 400), 0)
    return np.where(ok, np.round(h * 10), EMPTY).astype('u2'), np.where(ok, np.round((np.where(ok, ground, 0) + h) * 10) + TOP_OFFSET, 0).astype('u2')


def nodes(survey, depth, get):
    """Every file of the survey down to a level that touches the bake frame, and the window they cover."""
    e = get(f'{BASE}/{survey}/ept.json').json(); b = e['bounds']; c = e['boundsConforming']
    lo, hi = local(c[0], c[1]), local(c[3], c[4])
    x0, x1 = max(GX0, np.floor(lo[0] / 100) * 100), min(X_END, np.ceil(hi[0] / 100) * 100)
    n0, n1 = max(GN0, np.floor(lo[1] / 100) * 100), min(N_END, np.ceil(hi[1] / 100) * 100)
    def touches(k):
        d, i, j, _ = map(int, k.split('-')); s = (b[3] - b[0]) / 2 ** d
        p, q = local(b[0] + i * s, b[1] + j * s), local(b[0] + (i + 1) * s, b[1] + (j + 1) * s)
        return p[0] < x1 and q[0] > x0 and p[1] < n1 and q[1] > n0
    found, todo, seen = set(), ['0-0-0-0'], {'0-0-0-0'}
    with cf.ThreadPoolExecutor(24) as ex:
        while todo:
            more = []
            for page in ex.map(lambda k: get(f'{BASE}/{survey}/ept-hierarchy/{k}.json').json(), todo):
                for k, n in page.items():
                    if int(k.split('-')[0]) > depth or not touches(k): continue
                    if n == -1 and k not in seen: seen.add(k); more.append(k)
                    elif n > 0: found.add(k)
            todo = more
    return sorted(found), (float(x0), float(n1), float(x1 - x0), float(n1 - n0))


def main(cache, ras):
    import requests
    from requests.adapters import HTTPAdapter, Retry
    cfg = json.load(open(os.path.join(CITY_DIR, 'bake.json'), encoding='utf8'))['lidar']; depth = int(cfg.get('depth', 7))
    s = requests.Session(); s.mount('https://', HTTPAdapter(pool_maxsize=32, max_retries=Retry(5, backoff_factor=1, status_forcelist=(500, 502, 503, 504))))
    def get(u):
        for k in range(6):
            try: r = s.get(u, timeout=90); break
            except requests.RequestException:       # a connection lost partway through a file is not retried by Retry
                if k == 5: raise
                time.sleep(2 ** k)
        r.raise_for_status(); return r
    os.makedirs(ras, exist_ok=True); t = time.time()
    shape = int((N_END - GN0) / RES), int((X_END - GX0) / RES)
    hag, tops = (np.lib.format.open_memmap(f'{ras}/{n}.part.npy', mode='w+', dtype='u2', shape=shape) for n in ('hag2', 'top2')); hag[:] = EMPTY
    for survey in cfg['ept']:
        keys, win = nodes(survey, depth, get); d = os.path.join(cache, survey); os.makedirs(d, exist_ok=True)
        print(survey, len(keys), 'files, window', win, flush=True)
        def fetch(k):
            p = f'{d}/{k}.laz'
            if not os.path.exists(p):
                body = get(f'{BASE}/{survey}/ept-data/{k}.laz').content
                with open(p + '.part', 'wb') as f: f.write(body)
                os.replace(p + '.part', p)
            return p
        w, h = int(win[2]), int(win[3])
        top = np.full((h // RES) * (w // RES), -np.inf); total = np.zeros((h // GRES) * (w // GRES)); count = np.zeros(len(total), 'i8')
        with cf.ThreadPoolExecutor(24) as net:
            paths = []
            for i, p in enumerate(net.map(fetch, keys)):
                paths.append(p)
                if i % 1000 == 0: print(f'[{time.time() - t:5.0f}] fetched {i}', flush=True)
        with cf.ProcessPoolExecutor(max(2, (os.cpu_count() or 4) // 2)) as cpu:
            for i, (cr, hi, cg, sm, ct) in enumerate(cpu.map(read, paths, [win] * len(paths), chunksize=32)):
                top[cr] = np.maximum(top[cr], hi); total[cg] += sm; count[cg] += ct
                if i % 1000 == 0: print(f'[{time.time() - t:5.0f}] read {i}', flush=True)
        a, e = above_ground(top.reshape(h // RES, w // RES), total.reshape(h // GRES, w // GRES), count.reshape(h // GRES, w // GRES))
        r0, c0 = int((N_END - win[1]) / RES), int((win[0] - GX0) / RES); at = slice(r0, r0 + a.shape[0]), slice(c0, c0 + a.shape[1])
        free = hag[at] == EMPTY      # the first survey listed wins
        hag[at] = np.where(free, a, hag[at]); tops[at] = np.where(free, e, tops[at])
        print(survey, 'covers', round(float((a != EMPTY).mean()), 3), 'of its window', flush=True)
    hag.flush(); tops.flush()
    for n in ('top2', 'hag2'): os.replace(f'{ras}/{n}.part.npy', f'{ras}/{n}.npy')


if __name__ == '__main__': main(sys.argv[1], sys.argv[2])
