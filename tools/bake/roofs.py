"""The shape of a roof, read from a LiDAR survey: flat, gabled, or a podium with towers on it.

Shape is judged on absolute elevation (top2.npy). Height above ground alone would make every flat roof on a hill look
tilted, because the ground under it is."""
import os
from dataclasses import dataclass
from functools import lru_cache
import numpy as np, shapely
from rasterio.features import rasterize, shapes
from rasterio.transform import Affine
from scipy import ndimage
from blend import roof_height

RES = 1                              # metres: the survey's cells
TILE, TOP_OFFSET = 1000, 1000        # as fetch_ept.py writes them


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
    m = inside & np.isfinite(z); small = foot.area < 500 and axes is not None
    if small: clean, falls = surface(np.where(m, z, np.nan)); smooth = m & clean; m = m if smooth.sum() < max(6, .2 * inside.sum()) else smooth | (m & (z < np.percentile(z[smooth], 98)))       # not the tree over it
    v = z[m]; h = roof_height(v, foot.area)
    if h is None or len(v) < 6 or len(v) < .2 * inside.sum(): return None if h is None else Flat(h)
    if small and falls is not None: return ridge(v, np.column_stack(xy(*np.nonzero(m))), axes, falls) or Flat(h)
    if foot.area >= 250:
        s = steps(np.where(m, z, np.nan), foot, xy)
        if s: return s
    # rooftop plant and a parapet lift the upper percentiles; a flat roof is where most of it lies
    return Flat(float(np.percentile(v, 65)) if np.percentile(v, 65) > 2.6 else h)


_AT = np.array([[k, r, 1] for r in (-1, 0, 1) for k in (-1, 0, 1)], 'f8')
def built_since(mapped, measured, year):
    """Did a tower go up after the survey flew? The map lists one and an older survey saw something low there. A map height
    3.3 times too great is not that: it is feet entered as metres, which is common."""
    return bool(mapped and year < 2023 and mapped >= 35 and measured < .27 * mapped)


def surface(z, share=.45):
    """(Which cells lie on a clean surface, as roofs do and leaves do not; how the roof falls if most of it is sloping:
    (n, 2) rise over run to the east and north at each sloping cell, else None). Fits a plane to every cell and its neighbours and counts the clean, tilted ones,
    so an L-shaped or cross-gabled house counts as much as a plain one. The share was set on San Francisco's and Santa
    Clara's mapped roof shapes; docs/BUILDINGS.md has the scores there and on the surveys it was not set on."""
    z = np.pad(z, 1, constant_values=np.nan); mid = np.nanmedian(z)
    with np.errstate(invalid='ignore'): z = np.where((z < mid - 4) | (z > mid + 5), np.nan, z)
    near = np.stack([np.roll(z, (-int(r), -int(k)), (0, 1)) for k, r, _ in _AT]); ok = np.isfinite(near); use = np.isfinite(z) & (ok.sum(0) >= 6)
    if use.sum() < 4: return np.zeros(np.subtract(z.shape, 2), bool), None
    q, w = np.nan_to_num(near[:, use]), ok[:, use].astype('f8')
    fit = np.linalg.solve(np.einsum('qi,qj,qc->cij', _AT, _AT, w) + np.eye(3) * 1e-6, np.einsum('qi,qc->ci', _AT, q * w)[..., None])[..., 0]
    off = np.sqrt((((q - _AT @ fit.T) ** 2) * w).sum(0) / w.sum(0)); slope = np.hypot(fit[:, 0], fit[:, 1])
    on = (off < .3) & (slope > .18) & (slope < 1.5)
    clean = np.zeros(z.shape, bool); clean[use] = (off < .3) & (slope < 1.5)
    return clean[1:-1, 1:-1], np.column_stack([fit[on, 0], -fit[on, 1]]) if on.mean() > share else None


def ridge(v, pts, axes, falls):
    """The ridge roof nearest to a pitched one. The ridge runs across the way most of the roof falls, and the rise comes from
    its slope, not from the lowest cells, which may be a porch or a garage."""
    c, u, a, b = axes; w = np.array([-u[1], u[0]]); lo, hi = (float(q) for q in np.percentile(v, [6, 97]))
    long, short = np.abs(falls @ u), np.abs(falls @ w); across = bool((long > short).mean() > .5); ends = (short > long) if across else (long > short)
    along, off, A, B = ((pts - c) @ w, np.abs((pts - c) @ u), b, a) if across else ((pts - c) @ u, np.abs((pts - c) @ w), a, b)
    # hipped: the ridge drops toward its ends, and part of the roof falls that way
    top = off < max(1, .15 * B); end, core = top & (np.abs(along) > A / 2 - max(2, .22 * B)), top & (np.abs(along) < A / 4)
    drop = np.median(v[core]) - np.median(v[end]) if end.sum() > 1 and core.sum() > 1 else 0
    rise = min(float(np.median(np.hypot(*falls[~ends].T))) * B / 2, hi - lo + .5, hi - 2.2)
    return Gable(hi, rise, across, bool(drop > .2 * max(hi - lo, .3) and ends.mean() > .1)) if rise > .4 else None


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


PLANT = (1.2, 14.0)      # metres above its roof: a parapet or a duct is lower, a neighbour's wall or a mast is higher
def plant(d, u, xy, most=14):
    """What stands on a flat roof (stair heads, lift rooms, air handlers) as [(rectangle, height)], biggest first.
    d: heights above that roof, NaN off it and where unmeasured; u: the way the building faces; xy: as in shape_of."""
    ok = np.isfinite(d)
    if ok.sum() < 40: return []
    far, (r, c) = ndimage.distance_transform_edt(~ok, return_indices=True); near = ndimage.binary_closing(ok, np.ones((5, 5))) | ok
    d = np.where(near & (far < 2.3), d[r, c], 0.0)       # the survey misses a cell here and there
    on = ndimage.binary_opening((d > PLANT[0]) & (d < PLANT[1]), np.ones((2, 2))); lab, n = ndimage.label(on); out = []; w = np.array([-u[1], u[0]])
    def cover(p, v, cuts):
        """Rectangles over the cells p, cut where that wraps them closer."""
        for _ in range(12):        # draw in a side that only a few stray cells reach
            lo, hi = p.min(0), p.max(0); cut = None
            for k in (0, 1):
                for edge in (p[:, k] < lo[k] + RES, p[:, k] > hi[k] - RES):
                    if edge.sum() * RES < .5 * (hi - lo)[1 - k] and edge.sum() < len(p) / 4: cut = edge; break
                if cut is not None: break
            if cut is None: break
            p, v = p[~cut], v[~cut]
        lo, hi = p.min(0) - RES / 2, p.max(0) + RES / 2; size = hi - lo; full = len(p) * RES ** 2 / size.prod()
        if full < .68 and cuts and len(p) >= 16:
            best = None
            for k in (0, 1):
                for t in np.arange(lo[k] + 2, hi[k] - 1.5):
                    a = p[:, k] < t
                    if a.sum() < 6 or (~a).sum() < 6: continue
                    s = sum((np.ptp(q, 0) + RES).prod() for q in (p[a], p[~a]))
                    if best is None or s < best[0]: best = s, a
            if best and best[0] < .85 * size.prod(): cover(p[best[1]], v[best[1]], cuts - 1); cover(p[~best[1]], v[~best[1]], cuts - 1); return
        if full < .6 or size.min() < 2.4 or len(p) < 7: return       # a parapet, or a scatter of points
        q = [a * u + b * w for a, b in ((lo[0], lo[1]), (hi[0], lo[1]), (hi[0], hi[1]), (lo[0], hi[1]))]; out.append((shapely.Polygon(q), float(np.median(v))))
    for k, at in enumerate(ndimage.find_objects(lab), 1):
        rr, cc = np.nonzero(lab[at] == k)
        if len(rr) < 7: continue
        rr, cc = rr + at[0].start, cc + at[1].start; p = np.column_stack(xy(rr, cc)); cover(np.column_stack([p @ u, p @ w]), d[rr, cc], 3)
    return sorted(out, key=lambda b: -b[0].area * b[1])[:most]


class Tiles:
    """A folder of {x}_{y}.npz files, one per 1 km tile, read a window at a time. Rows run south from the north edge."""
    CELLS = {}           # layer: (cell size in metres, trailing shape)
    def __init__(s, path): s.path = path; s.tile = lru_cache(maxsize=12)(s._tile)
    @classmethod
    def open(cls, path): return cls(path) if os.path.isdir(path) else None
    def _tile(s, tx, ty):
        p = f'{s.path}/{tx}_{ty}.npz'
        if not os.path.exists(p): return None
        with np.load(p) as d: return {k: d[k] for k in s.CELLS} if all(k in d for k in s.CELLS) else None
    def raw(s, a, b, c, d):
        """Layers over a box snapped out to whole 4 m cells, zero where there is no tile, with its west and north edges."""
        x0, x1, n0, n1 = int(a // 4) * 4, int(-(-c // 4)) * 4, int(b // 4) * 4, int(-(-d // 4)) * 4
        out = {k: np.zeros(((n1 - n0) // r, (x1 - x0) // r, *more), 'u2') for k, (r, more) in s.CELLS.items()}
        for tx in range(x0 // TILE, (x1 - 1) // TILE + 1):
            for ty in range(n0 // TILE, (n1 - 1) // TILE + 1):
                t = s.tile(tx, ty)
                if t is None: continue
                p, q = max(x0, tx * TILE), min(x1, (tx + 1) * TILE); u, v = max(n0, ty * TILE), min(n1, (ty + 1) * TILE); north = (ty + 1) * TILE
                for k, o in out.items():
                    r = s.CELLS[k][0]
                    o[(n1 - v) // r:(n1 - u) // r, (p - x0) // r:(q - x0) // r] = t[k][(north - v) // r:(north - u) // r, (p - tx * TILE) // r:(q - tx * TILE) // r]
        return out, float(x0), float(n1)


class Survey(Tiles):
    """The LiDAR tiles of fetch_ept.py."""
    CELLS = {'roof': (1, ()), 'canopy': (1, ()), 'n': (1, ()), 'leaf': (1, ()), 'ground': (4, ())}
    def window(s, a, b, c, d):
        """The same with elevations in metres, NaN where unmeasured, and the ground in 1 m cells like the rest."""
        out, x0, n1 = s.raw(a, b, c, d)
        for k in ('roof', 'canopy', 'ground'): out[k] = np.where(out[k] > 0, (out[k].astype('f4') - TOP_OFFSET) / 10, np.nan)
        out['ground'] = np.repeat(np.repeat(out['ground'], 4, 0), 4, 1)
        return out, x0, n1
    def name(s, x, n):
        """The survey a place was measured by."""
        p = f'{s.path}/{int(x // TILE)}_{int(n // TILE)}.npz'
        if not os.path.exists(p): return ''
        with np.load(p) as d: return str(d['survey'])
    def _look(s, g, leaves):
        """Heights over a footprint above the mean ground under it, NaN under leaves; its cells; and their places. None when unseen."""
        w, x0, n1 = s.window(*g.bounds); z = w['roof'].astype('f8')
        if not np.isfinite(z).any(): return None
        if leaves is not None:
            on, wx, nn = leaves; r, c = int(nn - n1), int(x0 - wx); rr, cc = slice(max(r, 0), min(r + z.shape[0], on.shape[0])), slice(max(c, 0), min(c + z.shape[1], on.shape[1]))
            if rr.stop > rr.start and cc.stop > cc.start: at = slice(rr.start - r, rr.stop - r), slice(cc.start - c, cc.stop - c); z[at] = np.where(on[rr, cc], np.nan, z[at])
        with np.errstate(invalid='ignore'): z = np.where(w['canopy'] > z + 1, np.nan, z)       # branches hang over it
        inside = cells_of(g, .7, z.shape, x0, n1, 1)
        if (inside & np.isfinite(z)).sum() < .25 * inside.sum() or not np.isfinite(w['ground'][inside]).any(): return None
        return z - float(np.nanmean(w['ground'][inside])), inside, lambda r, k: (x0 + (np.asarray(k) + .5) * RES, n1 - (np.asarray(r) + .5) * RES), x0, n1
    def roof(s, g, axes, leaves=None):
        """The form of a footprint's roof, or None when the survey does not see it. leaves: (cells of canopy, west edge,
        north edge) from trees.canopy; a house mostly under trees is left to the map."""
        got = s._look(g, leaves)
        return shape_of(*got[:3], g, axes) if got else None
    def plant(s, g, levels, u, leaves=None):
        """What stands on each flat roof of a building: [(level, rectangle, height above that roof)]. levels: [(polygon, roof
        height)], where a higher one stands on a lower. A roof the survey saw at another height is left alone."""
        got = s._look(g, leaves); out = []
        if not got: return out
        z, inside, xy, x0, n1 = got
        for k, (p, h) in enumerate(levels):
            if p.area < 150: continue
            on = inside & cells_of(p, 1.0, z.shape, x0, n1, 1)
            for q, t in levels:
                if t > h + .5 and q.intersects(p): on &= ~cells_of(q, -1.0, z.shape, x0, n1, 1)
            v = z[on & np.isfinite(z)]
            if len(v) < 40: continue
            low = v[v < np.percentile(v, 75)]; base = float(np.median(low))
            if abs(base - h) > max(3, .1 * h): continue
            for box, up in plant(np.where(on, z - base, np.nan), u, xy):
                up -= float(np.clip(h - base, -1.5, 1.5))       # the roof is drawn at h: keep the top where it was measured
                if up < 1: continue
                box = box.intersection(p)
                if box.geom_type == 'Polygon' and box.area > 5: out.append((k, box, up))
        return out


def cells_of(g, inset, shape, x0, n1, res):
    """The cells whose middle is inside a footprint, a little in from its walls."""
    inner = g.buffer(-inset)
    return rasterize([(g if inner.is_empty else inner, 1)], out_shape=shape, transform=Affine(res, 0, x0, 0, -res, n1), dtype='u1').astype(bool)


class Colours(Tiles):
    """Roof colours from the photographs of fetch_naip.py, as the byte per channel the shader reads for albedo. (0, 0, 0) is no sample."""
    CELLS = {'rgbn': (2, (4,))}
    MAX_H = 60.0         # the photographs lean: a taller roof is not over its own footprint
    NONE = (0, 0, 0)
    mid = .3             # what a middling roof reflects in the photographs; see calibrate
    def calibrate(s, survey, tiles):
        """Judge brightness against other roofs, not against the bay and the parks, from a sample of built-up tiles."""
        got = []
        for tx, ty in tiles:
            a, t = s._tile(tx, ty), survey._tile(tx, ty)
            if a is None or t is None: continue
            ground = np.repeat(np.repeat(t['ground'], 2, 0), 2, 1).astype(int); up = t['roof'][::2, ::2].astype(int) - ground; hard = (up > 30) & (up < 600) & (t['leaf'][::2, ::2] == 0)
            got.append(a['rgbn'][hard & a['rgbn'][..., :3].any(2)][::7, :3])
        if got: s.mid = float(np.median(linear(np.concatenate(got)).mean(1)))
    def of(s, g, h):
        if h > s.MAX_H: return s.NONE
        w, x0, n1 = s.raw(*g.bounds); px = w['rgbn'][..., :3]; red, near = (w['rgbn'][..., k].astype(float) for k in (0, 3))
        plants = near - red > .15 * (near + red)       # branches over the roof; green paint reflects little infrared
        return albedo(px[cells_of(g, 1.0, px.shape[:2], x0, n1, 2) & px.any(2) & ~plants], s.mid)


def linear(v): return (np.asarray(v, 'f8') / 255) ** 2.2


def albedo(px, mid, target=.36):
    """The colour of the sunlit part of a roof, its brightness drawn in toward the middle of the drawn palette."""
    if len(px) < 3: return Colours.NONE
    v = linear(px); lum = v.mean(1); c = np.median(v[lum >= np.percentile(lum, 40)], axis=0); l = c.mean()
    c = c / max(l, 1e-4) * np.clip(target * (l / mid) ** .8, .1, .75)
    return tuple(int(q) for q in np.clip(np.round(c * 255), 1, 235))
