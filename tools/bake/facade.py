"""What a house shows the street: which wall is its front, and the small shapes that stand out from the plain box.

The front and every wall's width are worked out from the map. The shapes are invented, not measured, and a city turns them
on in bake.json:
  "facade": {"eaves": 0.4, "parapets": 0.35, "chimneys": 0.35, "bays": ["Mission", ...]}
eaves: metres a pitched roof overhangs; parapets: metres of rim round a small flat roof; chimneys: the share of pitched
houses with one; bays: the neighborhoods whose narrow houses carry a bay window. Leave one out for none."""
from dataclasses import dataclass
import numpy as np, shapely

FRONT, LONG = 128, 127      # a wall's code: FRONT + its width in half metres; LONG is 63 m or more
GABLE, ATTIC = 1, 129       # the end of a pitched roof, and one with room for a window


@dataclass(frozen=True)
class Shapes:
    eaves: float = 0.0
    parapets: float = 0.0
    chimneys: float = 0.0
    bays: frozenset = frozenset()
    @classmethod
    def read(cls, cfg):
        cfg = cfg or {}
        for k, most in (('eaves', 1.0), ('parapets', 1.2), ('chimneys', 1.0)):
            if not isinstance(cfg.get(k, 0), (int, float)) or not 0 <= cfg.get(k, 0) <= most: raise SystemExit(f'bake.json "facade.{k}" is between 0 and {most:g}')
        if set(cfg) - set(cls.__dataclass_fields__) or not isinstance(cfg.get('bays', []), list): raise SystemExit('bake.json "facade" takes eaves, parapets, chimneys and bays (a list of area names)')
        return cls(**{**cfg, 'bays': frozenset(cfg.get('bays', []))})


def walls(v, idx, front=None):
    """Mark each upright four-sided wall for the building shader: (triangle indices, a code per vertex). Both triangles of a wall end
    on its upper corner, and that corner carries the code, which web/src/engine/walls.ts reads as the tile loads. A wall
    starts there, so the shader knows how far along it a point is. front: the two ends of the wall that faces the street.
    The upright triangle at the end of a pitched roof is marked at its peak."""
    T = np.asarray(idx, 'i8').reshape(-1, 3).copy(); code = np.zeros(len(v), 'u1')
    if not len(T): return T.reshape(-1), code
    A = v[T]; n = np.cross(A[:, 1] - A[:, 0], A[:, 2] - A[:, 0]); size = np.linalg.norm(n, axis=1); up = (np.abs(n[:, 2]) < .02 * size) & (size > 1e-6)
    start = up & ~np.r_[False, up[:-1]]; at = np.arange(len(T)); run = np.maximum.accumulate(np.where(start, at, 0))
    first = np.flatnonzero(up & ((at - run) % 2 == 0) & np.r_[up[1:], False])
    if len(first):
        P, Q = T[first], T[first + 1]; same = P[:, :, None] == Q[:, None, :]; z = v[:, 2]
        for i, p, q, m in zip(first, P, Q, same):
            if m.sum() != 2: continue
            up[i] = up[i + 1] = False; both = p[m.any(1)]; top = both[np.argmax(z[both])]; low = both[np.argmin(z[both])]; others = [p[~m.any(1)][0], q[~m.any(0)][0]]; other = max(others, key=lambda k: z[k])
            if z[top] - z[low] < .2 or abs(z[other] - z[top]) > .05 or code[top]: continue
            for t in (i, i + 1): T[t] = np.roll(T[t], 2 - int(np.flatnonzero(T[t] == top)[0]))
            w = float(np.hypot(*(v[other, :2] - v[top, :2]))); c = min(LONG, max(2, round(w * 2)))
            if front is not None and np.hypot(*((v[top, :2] + v[other, :2]) / 2 - (front[0] + front[1]) / 2)) < .3 and abs(w - np.hypot(*(front[1] - front[0]))) < .5: c += FRONT
            code[top] = c
    for i in np.flatnonzero(up):
        z = v[T[i], 2]
        if z[2] > z[0] + .2 and abs(z[0] - z[1]) < .05 and not code[T[i, 2]]: code[T[i, 2]] = ATTIC if z[2] - z[0] > 1.7 else GABLE
    return T.reshape(-1), code


class Street:
    """Finds the wall of a footprint that faces the nearest street."""
    def __init__(s, roads):
        s.roads = np.array(roads, dtype=object); s.tree = shapely.STRtree(roads) if len(roads) else None
    def front(s, ring, others=None, reach=70):
        """(start, end, outward normal) of the wall of a counterclockwise ring that faces the street, or None. others: a tree
        of the footprints round about; a wall that stands against one of them is not a front."""
        c = np.asarray(ring, 'f8')[:, :2]
        if len(c) > 1 and np.allclose(c[0], c[-1]): c = c[:-1]
        if s.tree is None or len(c) < 3: return None
        mid = shapely.Point(*c.mean(0)); k = s.tree.query_nearest(mid, max_distance=reach, all_matches=False)
        if not len(k): return None
        road = s.roads[int(k[0])]; a, b = c, np.roll(c, -1, axis=0); d = b - a; w = np.hypot(*d.T); n = np.column_stack([d[:, 1], -d[:, 0]]) / np.maximum(w, 1e-6)[:, None]; m = (a + b) / 2
        near = shapely.get_coordinates(shapely.shortest_line(shapely.points(m), road)).reshape(-1, 2, 2); way = near[:, 1] - near[:, 0]; far = np.hypot(*way.T)
        facing = (n * way).sum(1) / np.maximum(far, 1e-6); score = np.where((w > 2.4) & (facing > .7), facing * np.minimum(w, 12) - .4 * (far - far.min()), -np.inf)
        for i in np.argsort(-score):
            if not np.isfinite(score[i]): return None
            if others is None or not len(others.query(shapely.Point(*(m[i] + n[i] * .8)), predicate='within')): return a[i], b[i], n[i]
        return None


def gable(c, z0, eave, ridge, hip, over, below=4.0):
    """A pitched house whose roof overhangs its walls. c: corners, the ridge running from side 3 to side 1; hip: how far in the ridge
    ends, as a share of its length; over: metres of overhang on each of the four sides."""
    c = np.asarray(c, 'f8'); u, w = c[1] - c[0], c[2] - c[1]; b = np.hypot(*w); u, w = u / max(np.hypot(*u), 1e-6), w / max(b, 1e-6); fall = (ridge - eave) / max(b / 2, 1e-6)
    m1, m2 = (c[1] + c[2]) / 2, (c[3] + c[0]) / 2; d = m2 - m1; m1, m2 = m1 + d * hip, m2 - d * hip; lift = .03
    rim = [c[0] - w * over[0] - u * over[3], c[1] - w * over[0] + u * over[1], c[2] + w * over[2] + u * over[1], c[3] + w * over[2] - u * over[3]]
    r1, r2 = (m1, m2) if hip else (m1 + u * over[1], m2 - u * over[3])
    V = [[*q, z0 - below] for q in c] + [[*q, eave] for q in c] + [[*q, eave - fall * over[k] + lift] for q, k in zip(rim, (0, 0, 2, 2))] + [[*r1, ridge + lift], [*r2, ridge + lift]]; I = []
    for k in range(4): j = (k + 1) % 4; I += [k, j, 4 + k, j, 4 + j, 4 + k]
    I += [8, 9, 12, 8, 12, 13, 10, 11, 13, 10, 13, 12]
    if hip: I += [9, 10, 12, 11, 8, 13]
    else: V += [[*m1, ridge], [*m2, ridge]]; I += [5, 6, 14, 7, 4, 15]
    return np.array(V), np.array(I)


def rimmed(ring, z0, top, rim, inset=.3, below=4.0):
    """A flat-roofed box with a low parapet, or None where the outline is too tight for one."""
    c = np.asarray(ring, 'f8')[:, :2]
    if np.allclose(c[0], c[-1]): c = c[:-1]
    k = len(c); e = np.roll(c, -1, axis=0) - c; L = np.hypot(*e.T)
    if k < 3 or L.min() < 2 * inset: return None
    n = np.column_stack([-e[:, 1], e[:, 0]]) / L[:, None]; p = np.roll(n, 1, axis=0); q = 1 + (n * p).sum(1)
    if q.min() < .25: return None
    inner = c + inset * (n + p) / q[:, None]; shape = shapely.Polygon(inner)
    if not shape.is_valid or not shapely.Polygon(c).contains(shape): return None
    import mapbox_earcut as earcut
    t = earcut.triangulate_float64(inner, np.array([k], 'u4')).reshape(-1, 3).astype('i8') + 2 * k; a = np.arange(k); j = (a + 1) % k
    V = np.concatenate([np.column_stack([c, np.full(k, z0 - below)]), np.column_stack([c, np.full(k, top + rim)]), np.column_stack([inner, np.full(k, top)])])
    side = np.column_stack([a, j, k + a, j, k + j, k + a]); lip = np.column_stack([k + j, 2 * k + j, k + a, 2 * k + j, 2 * k + a, k + a])
    return V, np.concatenate([side.reshape(-1), lip.reshape(-1), t.reshape(-1)])


def bay(front, side, low, high):
    """A three-sided bay window over the garage of a narrow house. side: 0 at the wall's start, 1 at its end."""
    a, b, n = front; W = np.hypot(*(b - a)); u = (b - a) / W; m = a + u * (1.95 if side == 0 else W - 1.95)
    P = [m - u * 1.35, m - u * .8 + n * .85, m + u * .8 + n * .85, m + u * 1.35]
    return np.array([[*p, low] for p in P] + [[*p, high] for p in P]), np.array([q for k in range(3) for q in (k, k + 1, 4 + k, k + 1, 5 + k, 4 + k)] + [4, 5, 7, 5, 6, 7])


def storeys(top, each=2.9):
    """How many floors the shader draws on a wall this tall, and the height of one."""
    n = max(1, int((top - .3) / each + .35)); return n, (top - .5) / n


def chimney(c, ridge, hip, r):
    """The corners of a chimney by one end of the ridge."""
    m1, m2 = (c[1] + c[2]) / 2, (c[3] + c[0]) / 2; m = m1 + (m2 - m1) * (max(hip, .14) + .1 * r); u = (c[1] - c[0]) / np.hypot(*(c[1] - c[0])) * .36; w = np.array([-u[1], u[0]]) * 1.3; m = m + w * 1.4
    return [m - u - w, m + u - w, m + u + w, m - u + w]
