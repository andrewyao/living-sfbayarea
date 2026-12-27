"""Roof colours from USDA NAIP aerial photographs (public domain), read from Microsoft Planetary Computer.
bake.json: "roofColour": {"year": 2024, "bounds": [west, south, east, north]}.

  fetch_naip.py RAS_DIR      write RAS_DIR/naip2.npz: rgb uint8 in 2 m cells, and the window's place in the bake frame"""
import concurrent.futures as cf, json, os, sys
import numpy as np, rasterio
from rasterio.enums import Resampling
from rasterio.transform import Affine
from rasterio.vrt import WarpedVRT
sys.path.insert(0, __file__.rsplit('/', 1)[0])
from geo import CITY_DIR, M_LAT, M_LON, fwd, inv
from fetch_hag import search, token

RES = 2


def main(ras):
    cfg = json.load(open(os.path.join(CITY_DIR, 'bake.json'), encoding='utf8'))['roofColour']; b = cfg['bounds']
    items = sorted((f for f in search('naip', b) if f['properties']['datetime'].startswith(str(cfg['year']))), key=lambda f: f['id'])
    if not items: raise SystemExit(f'no NAIP photographs for {cfg}')
    x0, n0 = (float(v) // 100 * 100 for v in fwd(b[0], b[1])); x1, n1 = (float(v) // 100 * 100 + 100 for v in fwd(b[2], b[3]))
    w, h = int((x1 - x0) / RES), int((n1 - n0) / RES); lon, lat = inv(x0, n1); T = Affine(RES / M_LON, 0, float(lon), 0, -RES / M_LAT, float(lat))
    tok = token(items[0]['assets']['image']['href'], 'naip'); rgb = np.zeros((h, w, 3), 'u1')
    def read(f):
        """One photograph in the window's cells, from its half-size copy (1.2 m), which is as fine as 2 m cells need."""
        lo, la, hi, lb = f['bbox']; (p, q), (r, t) = fwd(lo, la), fwd(hi, lb)
        c0, c1 = max(0, int((p - x0) / RES) - 1), min(w, int((r - x0) / RES) + 2); r0, r1 = max(0, int((n1 - t) / RES) - 1), min(h, int((n1 - q) / RES) + 2)
        if c1 <= c0 or r1 <= r0: return f['id'], None, None
        with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MAX_RETRY=5, GDAL_HTTP_RETRY_DELAY=2, GDAL_HTTP_MULTIPLEX='YES'), \
             rasterio.open(f['assets']['image']['href'] + '?' + tok, overview_level=0) as src, \
             WarpedVRT(src, crs='EPSG:4326', transform=T * Affine.translation(c0, r0), width=c1 - c0, height=r1 - r0, resampling=Resampling.average) as v:
            return f['id'], (slice(r0, r1), slice(c0, c1)), np.moveaxis(v.read((1, 2, 3)), 0, 2)
    with cf.ThreadPoolExecutor(6) as ex:
        for name, at, a in ex.map(read, items):
            if at is None: continue
            rgb[at] = np.where(rgb[at].any(2, keepdims=True), rgb[at], a); print(name, round(float(rgb.any(2).mean()), 3), flush=True)
    np.savez_compressed(ras + '/naip2.part.npz', rgb=rgb, x0=x0, n1=n1); os.replace(ras + '/naip2.part.npz', ras + '/naip2.npz')


if __name__ == '__main__': main(sys.argv[1])
