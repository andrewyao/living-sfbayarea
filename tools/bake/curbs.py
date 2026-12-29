"""Mapped curbs (bake.json "curbs"): along the streets in walks.json the road runs from curb to curb and the sidewalk
from the curb in, instead of a strip of set width beside each road. Everything here is in metres east and north."""
import json, os
import numpy as np, shapely

REACH, SIDEWALK, ACROSS, BLANK = 40, 4.5, 26, 45   # how far from a walk; sidewalk depth; widest half road; longest stretch without a curb that a crossing explains


def split(cells):
    """Each terrain cell as the two triangles it is drawn with (bake.py drape: corners 0,1,2 and 0,2,3)."""
    c = shapely.get_coordinates(cells).reshape(-1, 5, 2)
    return shapely.polygons(np.stack([c[:, [0, 1, 2, 0]], c[:, [0, 2, 3, 0]]], 1).reshape(-1, 4, 2))


def surface(HG, gx0, gn0, cell, over=0.0):
    """The height of the ground as drawn: flat across each triangle of a cell, where interpolating the four corners would curve.
    over: how far above it to lie; a tile rounds heights to 1/16 m, which could put a road just under the ground."""
    def z(x, n):
        fx = np.clip((np.asarray(x, float) - gx0) / cell, 0, HG.shape[1] - 1.001); fn = np.clip((np.asarray(n, float) - gn0) / cell, 0, HG.shape[0] - 1.001)
        i, j = fx.astype(int), fn.astype(int); a, b = fx - i, fn - j; sw, se, nw, ne = HG[j, i], HG[j, i + 1], HG[j + 1, i], HG[j + 1, i + 1]
        return over + np.where(a + b > 1, ne + (nw - ne) * (1 - a) + (se - ne) * (1 - b), sw + (se - sw) * a + (nw - sw) * b)
    return z


def seat(l, r, z):
    """Heights for the two edges of a road so that no fold in the ground between them, or before the next pair, shows through."""
    t = np.linspace(0, 1, 5)[:, None]; zl, zr = z(l[:, 0], l[:, 1]), z(r[:, 0], r[:, 1])
    def over(a, b, za, zb): p = a[None] * (1 - t[..., None]) + b[None] * t[..., None]; return np.maximum(0, (z(p[..., 0], p[..., 1]) - (za * (1 - t) + zb * t)).max(0))
    up = over(l, r, zl, zr)
    if len(l) > 1:
        mid = over((l[1:] + l[:-1]) / 2, (r[1:] + r[:-1]) / 2, (zl[1:] + zl[:-1]) / 2, (zr[1:] + zr[:-1]) / 2)
        up[1:] = np.maximum(up[1:], mid); up[:-1] = np.maximum(up[:-1], mid)
    return zl + up, zr + up


class Curbs:
    """zone: where the curbs hold good; road, walk and islands: what to draw there."""
    def __init__(s, blocks, islands, walks, roads):
        blocks = [shapely.make_valid(shapely.Polygon(b)) for b in blocks]; tree = shapely.STRtree(blocks); zone = shapely.union_all([shapely.LineString(w).buffer(REACH) for w in walks])
        near = [g for g in roads if g.intersects(zone)]; stale = []
        for g in near:
            hit = [blocks[k] for k in tree.query(g, predicate='intersects')]
            # the street has been rebuilt since the curbs were drawn
            inside = g.intersection(shapely.union_all(hit)) if hit else None
            if inside is not None and inside.length > 10: stale.append(inside.buffer(ACROSS))
            stale += [shapely.LineString(p).buffer(ACROSS) for p in bare(g, tree, blocks)]
        s.zone = zone.difference(shapely.union_all(stale)) if stale else zone
        land = shapely.union_all(blocks); s.road = s.zone.intersection(shapely.union_all([g.buffer(ACROSS) for g in near])).difference(land)
        s.walk = shapely.union_all([b.difference(b.buffer(-SIDEWALK)) for b in blocks]).intersection(s.zone)
        # an island in the middle of a lane is one that has gone
        s.islands = shapely.union_all([i for i in (shapely.make_valid(shapely.Polygon(i)) for i in islands) if sum(g.intersection(i).length for g in near) < 3]).intersection(s.zone)
        for q in (s.zone, s.road, s.walk, s.islands): shapely.prepare(q)

    def plant(s, at, reach=4.5, inside=0.6):
        """Where the trunks stand of trees (n, 2) known by the tops of their crowns: a crown leans out over the road, its trunk is behind the curb."""
        at = np.array(at, 'f8').reshape(-1, 2); p = shapely.points(at)
        for i in np.flatnonzero(shapely.contains(s.road, p) & ~shapely.contains(s.islands, p)):
            q = shapely.get_coordinates(shapely.shortest_line(p[i], s.walk)); d = q[1] - q[0]; far = np.hypot(*d)
            if 1e-6 < far <= reach: at[i] = q[1] + d / far * inside
        return at

    @classmethod
    def open(cls, city, name, roads):
        c = json.load(open(os.path.join(city, name), encoding='utf8')); walks = json.load(open(os.path.join(city, 'walks.json'), encoding='utf8'))
        return cls(c['blocks'], c['islands'], [[(x, -z) for x, z in w['line']] for w in walks], roads)


def bare(g, tree, blocks, step=8):
    """Stretches of a road with no curb on one side, longer than a crossing would leave."""
    n = max(2, int(g.length / step) + 1); at = np.linspace(0, g.length, n); c = shapely.get_coordinates(shapely.line_interpolate_point(g, at)); d = np.gradient(c, axis=0); d /= np.maximum(np.hypot(*d.T), 1e-6)[:, None]; out = []
    for side in (1, -1):
        rays = shapely.linestrings(np.stack([c, c + np.column_stack([-d[:, 1], d[:, 0]]) * side * ACROSS], 1)); has = np.zeros(n, bool); has[tree.query(rays, predicate='intersects')[0]] = True
        i = 0
        while i < n:
            j = i
            while j < n and not has[j]: j += 1
            if j - i > 1 and at[j - 1] - at[i] > BLANK: out.append(c[i:j])
            i = max(j, i + 1)
    return out
