"""Aerial photographs to lay over the ground (the Photo switch): the cached NAIP tiles joined into larger images.
bake.json "photo": the tiles to cover, [west, south, east, north], both ends included; or true for all of them.

  photo.py PHOTO_DIR OUT     write OUT/photo/near/{x}_{y}.webp (4 km square, 2 m a pixel), OUT/photo/far/{x}_{y}.webp
                             (16 km, 8 m a pixel), OUT/photo/all.webp (the whole map, 32 m)
                             and OUT/photo/meta.json, which lists them. No photograph is transparent."""
import concurrent.futures as cf, hashlib, io, json, os, re, shutil, sys
import numpy as np
from PIL import Image
sys.path.insert(0, __file__.rsplit('/', 1)[0])

NEAR, FAR, PX = 4, 16, 500       # tiles along a side; pixels along a tile


def join(read, X, Y):
    """The near square (X, Y) as rgba, north at the top. `read(x, y)` gives a tile's rgbn, or None."""
    a = np.zeros((NEAR * PX, NEAR * PX, 4), 'u1')
    for j in range(NEAR):
        for i in range(NEAR):
            q = read(X * NEAR + i, Y * NEAR + j)
            if q is None: continue
            r = (NEAR - 1 - j) * PX; c = i * PX; rgb = q[..., :3]
            a[r:r + PX, c:c + PX, :3] = rgb; a[r:r + PX, c:c + PX, 3] = rgb.any(2) * 255
    return a


def quarter(a):
    """A square at a quarter of the detail, averaging only the pixels that have a photograph."""
    n = a.shape[0] // 4; b = a.reshape(n, 4, n, 4, 4).astype('f4'); w = b[..., 3:] / 255; k = w.sum((1, 3))
    rgb = (b[..., :3] * w).sum((1, 3)) / np.maximum(k, 1)
    return np.concatenate([rgb.round(), (k >= 8) * 255.], 2).astype('u1')


def webp(a, quality):
    f = io.BytesIO(); Image.fromarray(a, 'RGBA').save(f, 'WEBP', quality=quality, method=5); return f.getvalue()


def near(job):
    src, out, X, Y, want = job
    def read(x, y):
        p = f'{src}/{x}_{y}.npz'
        return np.load(p)['rgbn'] if (x, y) in want and os.path.exists(p) else None
    a = join(read, X, Y)
    if not a[..., 3].any(): return X, Y, None, ''
    b = webp(a, 80); open(f'{out}/near/{X}_{Y}.webp', 'wb').write(b)
    return X, Y, quarter(a), hashlib.sha1(b).hexdigest()


def main(src, out):
    from geo import CITY_DIR
    box = json.load(open(f'{CITY_DIR}/bake.json', encoding='utf8')).get('photo'); out += '/photo'
    shutil.rmtree(out, ignore_errors=True)
    if not box: return print('photo: not asked for')
    have = {tuple(map(int, m.groups())) for m in (re.fullmatch(r'(-?\d+)_(-?\d+)\.npz', f) for f in os.listdir(src)) if m}
    if box is not True: have = {(x, y) for x, y in have if box[0] <= x <= box[2] and box[1] <= y <= box[3]}
    for k in ('near', 'far'): os.makedirs(f'{out}/{k}')
    jobs = sorted({(x // NEAR, y // NEAR) for x, y in have}); names, seen, far = [], hashlib.sha1(), {}
    with cf.ProcessPoolExecutor(min(6, os.cpu_count() or 2)) as ex:
        for X, Y, small, h in ex.map(near, [(src, out, X, Y, {t for t in have if (t[0] // NEAR, t[1] // NEAR) == (X, Y)}) for X, Y in jobs]):
            if small is None: continue
            names.append([X, Y]); seen.update(h.encode()); n = small.shape[0]; q = FAR // NEAR
            big = far.setdefault((X // q, Y // q), np.zeros((q * n, q * n, 4), 'u1')); r, c = (q - 1 - Y % q) * n, X % q * n; big[r:r + n, c:c + n] = small
    for (X, Y), a in far.items(): open(f'{out}/far/{X}_{Y}.webp', 'wb').write(webp(a, 80))
    x0, y0 = (min(k[i] for k in far) for i in (0, 1)); side = max(max(k[i] for k in far) - o for i, o in ((0, x0), (1, y0))) + 1; n = FAR * PX // 16
    whole = np.zeros((side * n, side * n, 4), 'u1')
    for (X, Y), a in far.items(): r, c = (side - 1 - Y + y0) * n, (X - x0) * n; whole[r:r + n, c:c + n] = quarter(a)
    open(f'{out}/all.webp', 'wb').write(webp(whole, 80))
    json.dump(dict(v=seen.hexdigest()[:10], near=names, far=[list(k) for k in far], all=[x0 * FAR, y0 * FAR, side * FAR]), open(f'{out}/meta.json', 'w'), separators=(',', ':'))
    size = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(out) for f in fs)
    print(f'photo: {len(names)} near and {len(far)} far images, {size / 1e6:.0f} MB')


if __name__ == '__main__': main(*sys.argv[1:3])
