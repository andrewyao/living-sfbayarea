"""Mapped curbs (bake.json "curbs"): along the streets that have them the road runs from curb to curb and the sidewalk
from the curb in, instead of a strip of set width beside each road. Everything here is in metres east and north."""
import json, os
import numpy as np, shapely
from shapely.ops import substring

REACH, SIDEWALK, ACROSS, BLANK = 40, 4.5, 26, 45   # how far from a street; sidewalk depth; widest half road; longest stretch without a curb that a crossing explains
CORNER, EDGING, DEPTH = 5, 0.5, 2.6   # of the curbs in drawn(): how round a corner is; the curb where no sidewalk is; a sidewalk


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


def drawn(walk, start, end, half, roads, paths):
    """Curbs worked out for a stretch of a walk where the city has mapped none: half is how far they stand from the middle of
    its road. roads: (line, width, class) near it; paths: footpaths. A sidewalk goes where a mapped path runs beside the road,
    and elsewhere the ground comes up to the curb. Gives the area it covers, the road and the sidewalk."""
    line = substring(walk, start, end); area = line.buffer(REACH); far = area.buffer(REACH)
    # a side street keeps the same shoulder; a drive has none, and only needs its mouth left open
    streets = [g.buffer(half if g.distance(line) < 0.1 and g.intersection(line.buffer(0.5)).length > 5 else w / 2 + 0.6) for g, w, c in roads if c <= 5 and g.intersects(far)]
    road = shapely.union_all(streets).buffer(CORNER).buffer(-CORNER); mouths = shapely.union_all([g.buffer(w / 2) for g, w, c in roads if c == 6 and g.intersects(far)]).intersection(road.buffer(SIDEWALK)); road = road.union(mouths).simplify(0.12)      # a tile keeps 1/16 m, too coarse for the short sides of a smooth bend
    beside = road.buffer(SIDEWALK).difference(road); strips = [road.buffer(EDGING).difference(road)]
    for g in paths:
        for p in shapely.get_parts(g.intersection(beside)):
            # a path that only crosses the road is no sidewalk
            if p.length > 12: strips.append(p.buffer(SIDEWALK, cap_style='flat').intersection(road.buffer(DEPTH))); strips.append(p.buffer(1))
    walk = shapely.union_all(strips).buffer(0.5).buffer(-0.5).simplify(0.06).difference(road)
    return area, road.intersection(area), walk.intersection(area)


def shape(ring): return ring if isinstance(ring, shapely.Geometry) else shapely.make_valid(shapely.Polygon(ring))


LAYERS = 'zone', 'road', 'walk', 'islands', 'drawn'


class Curbs:
    """zone: where the curbs hold good; road, walk and islands: what to draw there; drawn: where they are worked out and not mapped."""
    squares = ()      # the same in parts, where there is a city of it
    def __init__(s, blocks, islands, walks, roads, own=()):
        blocks = [shape(b) for b in blocks]; tree = shapely.STRtree(blocks); zone = shapely.union_all([shapely.LineString(w).buffer(REACH) for w in walks])
        near = [g for g in roads if g.intersects(zone)]; lines = shapely.STRtree(near); stale = []
        for g in near:
            hit = [blocks[k] for k in tree.query(g, predicate='intersects')]
            # the street has been rebuilt since the curbs were drawn
            inside = g.intersection(shapely.union_all(hit)) if hit else None
            if inside is not None: stale += [p.buffer(ACROSS) for p in (inside.intersection(q) for q in shapely.get_parts(inside.buffer(12))) if p.length > 20]
            stale += [without(p, lines) for p in bare(g, tree, lines)]
        s.zone = zone.difference(shapely.union_all(stale)) if stale else zone
        land = shapely.union_all(blocks); s.road = s.zone.intersection(shapely.union_all([g.buffer(ACROSS) for g in near])).difference(land)
        seen, hidden = sight(near, tree, blocks); s.road = shapely.union_all([s.road.difference(hidden), s.road.intersection(seen)])
        s.road = shapely.union_all([p for p in shapely.get_parts(s.road) if p.area > 1 and len(lines.query(p, predicate='intersects'))])
        s.walk = shapely.union_all([b.difference(b.buffer(-SIDEWALK)) for b in blocks]).intersection(s.zone).intersection(s.road.buffer(1.5 * SIDEWALK))
        # an island in the middle of a lane is one that has gone
        s.islands = shapely.union_all([i for i in map(shape, islands) if sum(g.intersection(i).length for g in near) < 3]).intersection(s.zone)
        s.drawn = shapely.Polygon()
        for area, road, walk in own:
            # what the city has mapped comes first
            whole = area; area = area.difference(land); road = road.difference(land); walk = walk.difference(shapely.union_all([land, s.road, s.walk]))
            s.drawn = s.drawn.union(area.difference(s.zone)); apart = lambda g: [[p for p in shapely.get_parts(g) if p.geom_type == 'Polygon' and p.intersects(whole) == here] for here in (False, True)]
            # the other walks keep their very corners, so that a tile far from here bakes as it did
            (roads_, r), (walks_, w), (zones_, z) = apart(s.road), apart(s.walk), apart(s.zone); both = shapely.union_all([*r, road])
            both = shapely.union_all([both, *(p for p in shapely.get_parts(both.buffer(CORNER).buffer(-CORNER).intersection(area).difference(land).difference(both)) if p.area > 1)])
            # scraps of what was mapped, left on the grass with no road through them
            middle = shapely.union_all(near); r = [p for p in shapely.get_parts(both) if p.geom_type == 'Polygon' and (not p.intersects(area) or p.intersects(middle))]; road = shapely.union_all(r)
            w = [p for p in shapely.get_parts(shapely.union_all([*w, walk]).difference(road)) if p.geom_type == 'Polygon' and (not p.intersects(area) or p.dwithin(road, 0.1))]; z = shapely.get_parts(shapely.union_all([*z, area]))
            s.road, s.walk, s.zone = (shapely.MultiPolygon([*a, *b]) for a, b in ((roads_, r), (walks_, w), (zones_, z)))
        for q in (s.zone, s.road, s.walk, s.islands, s.drawn): shapely.prepare(q)

    def near(s, area):
        """The part that lies in an area, for work that would be slow against all of it."""
        c, from_ = object.__new__(Curbs), [q for b, q in s.squares if b.intersects(area)] if s.squares else [s]
        for k in LAYERS:
            g = [shapely.intersection(getattr(q, k), area) for q in from_]; g = g[0] if len(g) == 1 else shapely.union_all(g, grid_size=0.01); shapely.prepare(g); setattr(c, k, g)
        return c

    def plant(s, at, reach=4.5, inside=0.6):
        """Where the trunks stand of trees (n, 2) known by the tops of their crowns: a crown leans out over the road, its trunk is behind the curb."""
        at = np.array(at, 'f8').reshape(-1, 2); p = shapely.points(at)
        for i in np.flatnonzero(shapely.contains(s.road, p) & ~shapely.contains(s.islands, p)):
            q = shapely.get_coordinates(shapely.shortest_line(p[i], s.walk)); d = q[1] - q[0]; far = np.hypot(*d)
            if 1e-6 < far <= reach: at[i] = q[1] + d / far * inside
        return at

    @classmethod
    def whole(cls, blocks, islands, streets, own=(), pool=map, size=1000, margin=150):
        """The curbs along every street that has any (each in one piece, not as the map cuts it), worked out square by square: all at once they would be one shape with a city of holes."""
        blocks, islands = [shape(b) for b in blocks], [shape(i) for i in islands]
        trees = blocks_, islands_ = shapely.STRtree(blocks), shapely.STRtree(islands); streets = [streets[k] for k in sorted(set(blocks_.query(streets, predicate='dwithin', distance=ACROSS)[0].tolist()))]; lines = shapely.STRtree(streets)
        at = np.concatenate([shapely.get_coordinates(shapely.segmentize(g, REACH)) for g in streets]); cells = sorted({(int(i), int(j)) for dx in (-REACH, REACH) for dy in (-REACH, REACH) for i, j in np.unique((at + [dx, dy]) // size, axis=0)})
        box = lambda cell: shapely.box(*(v * size for v in cell), *((v + 1) * size for v in cell))
        def square(cell):
            b = box(cell); wide = b.buffer(margin, join_style='mitre')
            near = [p for k in sorted(lines.query(wide, predicate='intersects')) for p in shapely.get_parts(streets[k].intersection(wide)) if p.geom_type == 'LineString']
            return cls(*([all_[k] for k in sorted(tree.query(wide, predicate='intersects'))] for all_, tree in zip((blocks, islands), trees)), near, near, [o for o in own if o[0].intersects(wide)]).near(b)
        c, found = object.__new__(cls), list(pool(square, cells))
        for k in LAYERS: g = shapely.union_all([getattr(q, k) for q in found], grid_size=0.01); shapely.prepare(g); setattr(c, k, g)
        c.squares = list(zip(map(box, cells), found)); return c

    @classmethod
    def open(cls, city, path, roads, uncurbed=(), near=(), paths=(), pool=map):
        """path: blocks and islands. uncurbed (bake.json): stretches of a walk with no mapped curb to draw one for, near and paths as in drawn()."""
        c = json.load(open(path, encoding='utf8')); walks = json.load(open(os.path.join(city, 'walks.json'), encoding='utf8')) if uncurbed else []
        lines = {w['id']: shapely.LineString([(x, -z) for x, z in w['line']]) for w in walks}
        own = [drawn(lines[u['walk']], u['from'], u['to'], u['half'], [r for r in near if r[0].dwithin(lines[u['walk']], 2 * REACH)], [p for p in paths if p.dwithin(lines[u['walk']], 2 * REACH)]) for u in uncurbed]
        return cls.whole(c['blocks'], c['islands'], roads, own, pool)


def bare(g, tree, streets, step=8):
    """Stretches of a road with no curb on one side, longer than a crossing would leave. streets: the others, whose mouths do not count."""
    n = max(2, int(g.length / step) + 1); at = np.linspace(0, g.length, n); c = shapely.get_coordinates(shapely.line_interpolate_point(g, at)); d = np.gradient(c, axis=0); d /= np.maximum(np.hypot(*d.T), 1e-6)[:, None]; out = []
    for side in (1, -1):
        across = np.column_stack([-d[:, 1], d[:, 0]]) * side; has = np.zeros(n, bool); has[tree.query(shapely.linestrings(np.stack([c, c + across * ACROSS], 1)), predicate='intersects')[0]] = True
        mouth = mouths(streets, c + across * 8)
        out += [c[i:j] for i, j in gaps(has) if j - i > 1 and at[j - 1] - at[i] - mouth[i:j].sum() * step > BLANK]
    return out


def without(c, streets):
    """The ground a stretch with no curb takes with it: all round, but short of a street that it meets, which may have its own."""
    line = shapely.LineString(c); meets = [len(streets.query(shapely.Point(c[e]), predicate='dwithin', distance=8)) > 1 for e in (0, -1)]
    return shapely.union_all([substring(line, 12 * meets[0], line.length - 12 * meets[1]).buffer(ACROSS, cap_style='flat'), *(shapely.Point(c[e]).buffer(ACROSS) for e in (0, -1) if not meets[e])])


def mouths(streets, beside):
    """Which points beside a street another one leaves it by."""
    at = np.zeros(len(beside), bool); at[streets.query(shapely.points(beside), predicate='dwithin', distance=6)[0]] = True; return at


def gaps(has):
    """Where each run of nothing starts and stops."""
    e = np.flatnonzero(np.diff(np.concatenate([[True], has, [True]]).astype(int))); return list(zip(e[::2].tolist(), e[1::2].tolist()))


def sight(streets, tree, blocks, step=4, open_=10):
    """What is seen from the middle of the streets, as far as the first curb, and what that curb hides: the edge of a park is mapped as a
    strip, and the ground behind it is no road. Nor is the ground past the end of a street, unless a curb runs round it."""
    seen, hidden, ends = [], [], shapely.STRtree(streets)
    def look(c, across):
        """How far the first curb is from each point."""
        far = np.full(len(c), np.inf); ray, k = tree.query(shapely.linestrings(np.stack([c, c + across * ACROSS], 1)), predicate='intersects')
        if len(ray): np.minimum.at(far, ray, shapely.distance(shapely.points(c[ray]), shapely.intersection(shapely.linestrings(np.stack([c[ray], c[ray] + across[ray] * ACROSS], 1)), np.array(blocks, object)[k])))
        return far
    def fill(c, across, far):
        hit = np.isfinite(far)
        # a little past the curb, so as not to cut it up
        near = np.where(hit, far + 0.5, open_)[:, None]; a, b = c + across * near, c + across * (ACROSS + 1); both = hit[1:] & hit[:-1]
        seen.append(shapely.make_valid(shapely.polygons(np.stack([c[:-1], c[1:], a[1:], a[:-1]], 1)))); hidden.append(shapely.make_valid(shapely.polygons(np.stack([a[:-1], a[1:], b[1:], b[:-1]], 1)[both])))
    for g in streets:
        n = max(2, int(g.length / step) + 1); c = shapely.get_coordinates(shapely.line_interpolate_point(g, np.linspace(0, g.length, n))); d = np.gradient(c, axis=0); d /= np.maximum(np.hypot(*d.T), 1e-6)[:, None]
        for side in (1, -1):
            across = np.column_stack([-d[:, 1], d[:, 0]]) * side; far = look(c, across); known = np.flatnonzero(np.isfinite(far))
            # a gap in the curb that no street leaves by is closed straight over
            shut = ~np.isfinite(far) & ~mouths(ends, c + across * 8)
            if len(known): far[shut] = np.interp(np.flatnonzero(shut), known, far[known])
            fill(c, across, far)
        for e, way in ((0, -d[0]), (-1, d[-1])):
            if g.is_closed or len(ends.query(shapely.Point(c[e]), predicate='dwithin', distance=1)) > 1: continue
            th = np.linspace(-np.pi / 2, np.pi / 2, 13); across = np.column_stack([way[0] * np.cos(th) - way[1] * np.sin(th), way[1] * np.cos(th) + way[0] * np.sin(th)]); c_ = np.repeat(c[[e]], len(th), 0); far = look(c_, across)
            if np.isfinite(far).mean() > 0.6: fill(c_, across, far)
            else: hidden.append([shapely.Polygon(np.vstack([c[e], c[e] + across * (ACROSS + 1)]))])
    return tuple(shapely.union_all(np.concatenate(q)) if q else shapely.Polygon() for q in (seen, hidden))
