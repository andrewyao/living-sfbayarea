"""Roof colours and plant cover from USDA NAIP aerial photographs (public domain), read from Microsoft Planetary Computer.
bake.json: "roofColour": {"year": 2024}.

  fetch_naip.py OUT_DIR TILES [--redo]     write OUT_DIR/{x}_{y}.npz for each tile of the JSON list TILES, skipping those
                                           there: rgbn, uint8 red, green, blue and near infrared in 2 m cells"""
import concurrent.futures as cf, json, os, sys, threading, time
import numpy as np, rasterio
from rasterio.enums import Resampling
from rasterio.transform import Affine
from rasterio.vrt import WarpedVRT
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from geo import CITY_DIR, M_LAT, M_LON, TILE, inv
from fetch_hag import search, token

RES, N = 2, TILE // 2


def main(out, tiles, redo=False):
    os.makedirs(out, exist_ok=True); t0 = time.time(); tiles = [t for t in tiles if redo or not os.path.exists(f'{out}/{t[0]}_{t[1]}.npz')]
    if not tiles: return print('photographs: nothing to fetch')
    year = str(json.load(open(os.path.join(CITY_DIR, 'bake.json'), encoding='utf8'))['roofColour']['year'])
    w, s = inv(min(t[0] for t in tiles) * TILE, min(t[1] for t in tiles) * TILE); e, n = inv((max(t[0] for t in tiles) + 1) * TILE, (max(t[1] for t in tiles) + 1) * TILE)
    items = sorted((f for f in search('naip', [float(w), float(s), float(e), float(n)]) if f['properties']['datetime'].startswith(year)), key=lambda f: f['id'])
    if not items: raise SystemExit(f'no NAIP photographs from {year}')
    print(len(tiles), 'tiles from', len(items), 'photographs', flush=True); tok, lock = [token(items[0]['assets']['image']['href'], 'naip'), time.time()], threading.Lock()
    def key():
        with lock:       # a token lasts under an hour
            if time.time() - tok[1] > 1500: tok[:] = [token(items[0]['assets']['image']['href'], 'naip'), time.time()]
            return tok[0]
    def one(t):
        """A tile from the photographs that meet it, each read from its half-size copy (1.2 m), as fine as 2 m cells need."""
        (w, s), (e, n) = (tuple(map(float, inv(t[0] * TILE + d, t[1] * TILE + d))) for d in (0, TILE)); a = np.zeros((N, N, 4), 'u1')
        for f in items:
            b = f['bbox']
            if b[0] >= e or b[2] <= w or b[1] >= n or b[3] <= s: continue
            for k in range(4):
                try:
                    with rasterio.open(f['assets']['image']['href'] + '?' + key(), overview_level=0) as src, \
                         WarpedVRT(src, crs='EPSG:4326', transform=Affine(RES / M_LON, 0, w, 0, -RES / M_LAT, n), width=N, height=N, resampling=Resampling.average) as v:
                        q = np.moveaxis(v.read((1, 2, 3, 4)), 0, 2)
                    break
                except rasterio.errors.RasterioError:
                    if k == 3: raise
                    time.sleep(2 ** k)
            a = np.where(a[..., :3].any(2, keepdims=True), a, q)
            if a[..., :3].any(2).all(): break
        np.savez_compressed(f'{out}/{t[0]}_{t[1]}.part.npz', rgbn=a); os.replace(f'{out}/{t[0]}_{t[1]}.part.npz', f'{out}/{t[0]}_{t[1]}.npz')
        return float(a[..., :3].any(2).mean())
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MAX_RETRY=5, GDAL_HTTP_RETRY_DELAY=2, GDAL_HTTP_MULTIPLEX='YES', VSI_CACHE=True), cf.ThreadPoolExecutor(24) as ex:
        got = []
        for i, c in enumerate(ex.map(one, tiles), 1):
            got.append(c)
            if i % 250 == 0 or i == len(tiles): print(f'[{time.time() - t0:5.0f}] {i}/{len(tiles)} tiles, {np.mean(got):.1%} covered', flush=True)


if __name__ == '__main__': main(sys.argv[1], [tuple(t) for t in json.load(open(sys.argv[2]))], '--redo' in sys.argv)
