"""The shape of a roof, read from a LiDAR survey: flat, gabled, or a podium with towers on it.

Shape is judged on absolute elevation (top2.npy). Height above ground alone would make every flat roof on a hill look
tilted, because the ground under it is."""
import os
from dataclasses import dataclass
import numpy as np, shapely
from rasterio.features import rasterize, shapes
from rasterio.transform import Affine
from scipy import ndimage
from blend import roof_height

RES = 2
EMPTY_HAG, EMPTY_TOP, TOP_OFFSET = 65535, 0, 1000      # top2: decimetres + 1000, 0 where nothing was measured


@dataclass(frozen=True)
class Flat:
    h: float


@dataclass(frozen=True)
class Gable:
    h: float             # to the ridge
    rise: float          # ridge above eaves
    across: bool         # the ridge runs along the short side
    hip: bool            # the ends slope too


@dataclass(frozen=True)
class Steps:
    h: float             # of the lowest roof
    blocks: tuple        # ((polygon, bottom, top), ...) standing on it


def shape_of(z, inside, xy, foot, axes):
    """The roof form for a building, or None when the survey does not see one.
    z: heights over the building's own mean ground (NaN where unmeasured); inside: cells of the footprint;
    xy: function from (row, column) arrays to local metres; axes: (centre, long unit vector, long side, short side)."""
    m = inside & np.isfinite(z); v = z[m]
    h = roof_height(v, foot.area)
    if h is None or len(v) < 6 or len(v) < .4 * inside.sum(): return None if h is None else Flat(h)
    if foot.area < 500 and axes is not None:
        g = gable_fit(v, np.column_stack(xy(*np.nonzero(m))), axes, foot)
        if g: return g
    if foot.area >= 250:
        s = steps(np.where(m, z, np.nan), foot, xy)
        if s: return s
    # rooftop plant and a parapet lift the upper percentiles; a flat roof is where most of it lies
    return Flat(float(np.percentile(v, 65)) if np.percentile(v, 65) > 2.6 else h)


def gable_fit(v, pts, axes, foot):
    """A pitched roof: height falls evenly away from a ridge (tried along both axes), or rises inward from every wall.

    The limits come from the San Francisco roofs whose shape is in OpenStreetMap: they find about 6 in 10 of the pitched
    ones and misread about 1 flat roof in 20. In 2 m cells a row house is only three or four cells wide."""
    c, u, a, b = axes; w = np.array([-u[1], u[0]]); best = None
    if len(v) < 8: return None
    lo, hi = np.percentile(v, [4, 96]); q = np.clip(v, lo, hi); var = q.var()
    if hi - lo < .8: return None
    inward = shapely.distance(shapely.points(pts), foot.exterior)
    for d, half, across, hip in ((np.abs((pts - c) @ w), b / 2, False, False), (np.abs((pts - c) @ u), a / 2, True, False), (-inward, b / 2, False, True)):
        s, k = np.polyfit(d, q, 1); r2 = 1 - ((q - (s * d + k)) ** 2).mean() / var; ridge = k - s * half if hip else k; rise = min(-s * half, ridge - 2.2)
        if r2 > .3 and .12 < -s < 1.6 and rise > .5 and (best is None or r2 > best[0] + (.05 if hip else 0)): best = r2, Gable(float(ridge), float(rise), across, hip)
    return best[1] if best else None


def steps(z, foot, xy):
    """Split a roof into at most four levels where its heights fall into clearly separate groups."""
    ok = np.isfinite(z); f = np.where(ok, z, np.nanmedian(z)); f = np.where(ok, ndimage.median_filter(f, 3), np.nan)
    need = max(60, .08 * foot.area) / RES ** 2
    def cut(v):
        """The threshold that best separates v in two, or None."""
        s = np.sort(v); n = len(s); i = np.arange(1, n); c = np.cumsum(s)[:-1]; lo = c / i; hi = (s.sum() - c) / (n - i)
        good = (i >= need) & (n - i >= need) & (s[1:] > s[:-1])      # between two different heights, so no level is empty
        if not good.any(): return None
        score = np.where(good, i * (n - i) * (hi - lo) ** 2, -1); k = int(score.argmax())
        gap = hi[k] - lo[k]
        if gap < max(3.0, .1 * hi[k]) or score[k] / n ** 2 < .6 * s.var(): return None
        return (s[k] + s[k + 1]) / 2
    v = f[ok]; t = cut(v)
    if t is None: return None
    cuts = [t] + [c for c in (cut(v[v < t]), cut(v[v >= t])) if c is not None]; cuts = sorted(cuts)[:3]
    edges = [-np.inf, *cuts, np.inf]; level = [float(np.median(v[(v >= a) & (v < b)])) for a, b in zip(edges, edges[1:])]
    if level[0] < 2.6: level[0] = 2.6
    x0, n0 = xy(0, 0); T = Affine(RES, 0, x0 - RES / 2, 0, -RES, n0 + RES / 2); blocks = []; filled = np.where(ok, f, -np.inf)
    for i, c in enumerate(cuts):
        on = ndimage.binary_opening(ndimage.binary_closing(filled >= c), np.ones((2, 2)))
        for geo, val in shapes(on.astype('u1'), mask=on, transform=T):
            p = shapely.geometry.shape(geo)
            if p.area < need * RES ** 2: continue
            p = p.buffer(1.0, join_style='mitre').simplify(2.2).intersection(foot)       # cells near the wall were left out
            for q in shapely.get_parts(p):
                if q.geom_type == 'Polygon' and q.area >= need * RES ** 2: blocks.append((q, level[i], level[i + 1]))
    return Steps(level[0], tuple(blocks)) if blocks else None


class Survey:
    """The rasters of fetch_ept.py, read a building at a time."""
    def __init__(s, ras, gx0, n_end):
        s.hag = np.load(ras + '/hag2.npy', mmap_mode='r'); s.top = np.load(ras + '/top2.npy', mmap_mode='r'); s.gx0, s.n_end = gx0, n_end
    @staticmethod
    def open(ras, gx0, n_end): return Survey(ras, gx0, n_end) if os.path.exists(ras + '/top2.npy') else None
    def roof(s, g, axes):
        a, b, c, d = g.bounds; c0, r0 = max(0, int((a - s.gx0) // RES)), max(0, int((s.n_end - d) // RES))
        win = slice(r0, int((s.n_end - b) // RES) + 1), slice(c0, int((c - s.gx0) // RES) + 1)
        hag, top = s.hag[win], s.top[win]; seen = (hag != EMPTY_HAG) & (top != EMPTY_TOP)
        if not seen.any(): return None
        x0, n1 = s.gx0 + c0 * RES, s.n_end - r0 * RES; inner = g.buffer(-1.0)
        inside = rasterize([(g if inner.is_empty else inner, 1)], out_shape=hag.shape, transform=Affine(RES, 0, x0, 0, -RES, n1), dtype='u1').astype(bool)
        m = inside & seen
        if not m.any(): return None
        elev = (top.astype('f8') - TOP_OFFSET) / 10; ground = np.mean(elev[m] - hag[m] / 10.0)
        return shape_of(np.where(seen, elev - ground, np.nan), inside, lambda r, k: (x0 + (np.asarray(k) + .5) * RES, n1 - (np.asarray(r) + .5) * RES), g, axes)


class Colours:
    """Roof colours from fetch_naip.py, as the byte per channel the shader reads for albedo. (0, 0, 0) is no sample."""
    MAX_H = 60.0      # the photographs lean: a taller roof is not over its own footprint
    NONE = (0, 0, 0)
    def __init__(s, path, survey=None):
        d = np.load(path); s.rgb, s.x0, s.n1 = d['rgb'], float(d['x0']), float(d['n1'])
        px = s.rgb[::5, ::5]; on = px.any(2)
        if survey:       # judge brightness against other roofs, not against the bay and the parks
            r0, c0 = int((survey.n_end - s.n1) / RES), int((s.x0 - survey.gx0) / RES); up = survey.hag[r0:r0 + s.rgb.shape[0], c0:c0 + s.rgb.shape[1]][::5, ::5]; on &= (up > 30) & (up < 600)
        s.mid = float(np.median(linear(px[on]).mean(1)))
    @staticmethod
    def open(ras, survey=None): return Colours(ras + '/naip2.npz', survey) if os.path.exists(ras + '/naip2.npz') else None
    def of(s, g, h):
        a, b, c, d = g.bounds; H, W = s.rgb.shape[:2]
        if h > s.MAX_H or a < s.x0 or d > s.n1 or c >= s.x0 + W * RES or b <= s.n1 - H * RES: return s.NONE
        c0, r0 = int((a - s.x0) // RES), int((s.n1 - d) // RES); win = s.rgb[r0:int((s.n1 - b) // RES) + 1, c0:int((c - s.x0) // RES) + 1]; inner = g.buffer(-1.0)
        m = rasterize([(g if inner.is_empty else inner, 1)], out_shape=win.shape[:2], transform=Affine(RES, 0, s.x0 + c0 * RES, 0, -RES, s.n1 - r0 * RES), dtype='u1').astype(bool) & win.any(2)
        return albedo(win[m], s.mid)


def linear(v): return (np.asarray(v, 'f8') / 255) ** 2.2


def albedo(px, mid, target=.36):
    """The colour of the sunlit part of a roof, its brightness drawn in toward the middle of the drawn palette."""
    if len(px) < 3: return Colours.NONE
    v = linear(px); lum = v.mean(1); c = np.median(v[lum >= np.percentile(lum, 40)], axis=0); l = c.mean()
    c = c / max(l, 1e-4) * np.clip(target * (l / mid) ** .8, .1, .75)
    return tuple(int(q) for q in np.clip(np.round(c * 255), 1, 235))
