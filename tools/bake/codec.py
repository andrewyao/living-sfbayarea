"""Tile codec LBT2: per-component delta + zigzag + byte planes, then gzip. Same section sizes as raw, decoded in place by the client.
Run directly to convert a city baked with the old raw format:  codec.py web/public/city"""
import struct, json, gzip, zlib, numpy as np
def enc(a):
    if a.dtype.kind == 'i' and a.dtype.itemsize == 2:
        a = a.reshape(len(a), -1) if a.ndim > 1 else a.reshape(-1, 1); out = []
        for j in range(a.shape[1]):
            d = np.diff(a[:, j].astype('i4'), prepend=0).astype('i2').astype('i4'); z = (((d << 1) ^ (d >> 31)) & 0xffff).astype('<u2'); out += [(z & 255).astype('u1').tobytes(), (z >> 8).astype('u1').tobytes()]
        return b''.join(out)
    if a.dtype == np.uint8:
        a = a.reshape(len(a), -1); return np.diff(a.astype('i2'), axis=0, prepend=np.zeros((1, a.shape[1]), 'i2')).astype('u1').T.tobytes()
    w = a.dtype.itemsize; d = np.diff(a.reshape(-1).astype('i8'), prepend=0)
    if w == 2: d = ((d + 32768) % 65536) - 32768
    z = ((d << 1) ^ (d >> 63)).astype('u8') & ((1 << (8 * w)) - 1); return b''.join(((z >> (8 * k)) & 255).astype('u1').tobytes() for k in range(w))
def write(path, head, secs):
    body = b''; tab = {}
    for k, a in secs.items():
        if a is None: continue
        b = enc(np.ascontiguousarray(a)); tab[k] = [len(body), int(a.size), a.dtype.str[1:], int(a.shape[-1]) if a.ndim > 1 else 1]; body += b + b'\0' * (-len(b) % 4)
    h = json.dumps({**head, 's': tab}, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4)
    with open(path + '.gz', 'wb') as f: f.write(gzip.compress(struct.pack('<4sI', b'LBT2', len(h)) + h + body, 9, mtime=0))
def height(path, a): open(path, 'wb').write(gzip.compress(b'LBH2' + b''.join(enc(np.diff(a.astype('i4'), axis=1, prepend=0).astype('i2').reshape(-1, 1)) for _ in (0,)), 9, mtime=0))
def height_grid(raw, w, h):
    """height.bin as 1/16 m integers, from the bake's plain int16 or the packed form above"""
    if raw[:4] != b'LBH2': return np.frombuffer(raw, '<i2').reshape(h, w)
    n = w * h; b = np.frombuffer(raw, 'u1', 2 * n, 4).astype('i4'); z = b[:n] | (b[n:] << 8)
    d = np.cumsum((z >> 1) ^ -(z & 1), dtype='i4').astype('i2').reshape(h, w); return np.cumsum(d, axis=1, dtype='i4').astype('i2')
COARSE_STEP = 4  # 0.25 m, in the grid's 1/16 m
def height_coarse(path, a):
    """Every other row and column, for a first view. Each value is kept as its difference from the plane through its neighbours."""
    q = np.round(a[::2, ::2].astype('i4') / COARSE_STEP).astype('i4'); d = np.diff(np.diff(q, axis=0, prepend=0), axis=1, prepend=0).astype('i2').astype('i4')
    z = (((d << 1) ^ (d >> 31)) & 0xffff).ravel()
    open(path, 'wb').write(gzip.compress(struct.pack('<4sHH', b'LBH3', COARSE_STEP, 0) + (z & 255).astype('u1').tobytes() + (z >> 8).astype('u1').tobytes(), 9, mtime=0))
def convert(f):
    b = gzip.open(f).read()
    if b[:4] == b'LBT2': return 0
    n = struct.unpack_from('<I', b, 4)[0]; h = json.loads(b[8:8 + n]); s = {}
    for k, (o, c, t, w) in h.pop('s').items(): a = np.frombuffer(b, '<' + t, c, 8 + n + o); s[k] = a.reshape(-1, w) if w > 1 else a
    write(f[:-3], h, s); return 1
if __name__ == '__main__':
    import sys, glob, os, hashlib; from multiprocessing import Pool
    from geo import CITY_DIR
    C = sys.argv[1]; fs = [f for k in 'gfbmlt' for f in glob.glob(f'{C}/{k}/*.gz')]
    with Pool() as p: print('converted', sum(p.imap_unordered(convert, fs, 32)), 'of', len(fs))
    m = json.load(open(C + '/meta.json')); raw = gzip.open(C + '/height.bin.gz').read()
    grid = height_grid(raw, m['gw'], m['gh'])
    if raw[:4] != b'LBH2': height(C + '/height.bin.gz', grid)
    extra = []; m.pop('coarse', None); conf = os.path.join(CITY_DIR, 'bake.json')
    # only for a city that asks: one that seats landmarks on the terrain as tiles load (DC) needs the full grid first
    if os.path.exists(conf) and json.load(open(conf, encoding='utf8')).get('coarseTerrain'):
        extra = [C + '/height-coarse.bin.gz']; height_coarse(extra[0], grid); m['coarse'] = {'gw': m['gw'] // 2 + 1, 'gh': m['gh'] // 2 + 1, 'cell': m['cell'] * 2}
    H = hashlib.sha256()
    for f in sorted(fs) + [C + '/height.bin.gz', *extra, C + '/shore.bin.gz', C + '/shapes.json', C + '/places.json']: H.update(open(f, 'rb').read())
    m['v'] = H.hexdigest()[:10]; json.dump(m, open(C + '/meta.json', 'w'), separators=(',', ':'))
    for f in ('meta.json', 'places.json', 'shapes.json'): open(f'{C}/{f}.gz', 'wb').write(gzip.compress(open(f'{C}/{f}', 'rb').read(), 9, mtime=0))
    print('city version', m['v'])
