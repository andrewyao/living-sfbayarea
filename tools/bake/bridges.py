"""Raised bridges from bake.json "bridges": decks at a given height, the towers, columns and cables that hold them.

Every road piece of a bridge takes its height from its place along one shared line, so pieces that meet always agree.
The line is [lon, lat, height, lower height]: metres above the water, null for the ground there, or no height where it
only bends. Roads that run the way the line does use the lower height, if there is one: that is how a double-decked
bridge is stacked. Ramps hang between the decks they meet and the ground. Without the list nothing here is used."""
import collections, re
from dataclasses import dataclass, field
import numpy as np, shapely
from shapely.geometry import LineString, Point, Polygon
from scipy.interpolate import PchipInterpolator

REACH = 40.0       # metres from the line within which roads and supports belong to a bridge
RAMP_REACH = 400.0 # metres from the line within which other elevated roads may hang from it
FLOOR = -6.0       # supports start below the water

@dataclass
class Road:
    line: LineString; name: str; is_bridge: bool; drivable: bool
@dataclass
class Deck:
    """One road piece. z is the roadway's height at distance s along it."""
    line: LineString; s: np.ndarray; z: np.ndarray; depth: float; paint: str
@dataclass
class Support:
    foot: Polygon; low: float; top: float; paint: str
@dataclass
class Beam:
    """A cable, strut or truss web: a thin bar along a line, at height z at distance s."""
    line: LineString; s: np.ndarray; z: np.ndarray; radius: float; paint: str; fine: bool = False  # fine: drawn only up close
@dataclass
class Axis:
    line: LineString; upper: PchipInterpolator; lower: PchipInterpolator
    def at(a, p): return shapely.line_locate_point(a.line, shapely.points(p))
    def frame(a, s):
        """Points at distances s, and the unit vectors across the bridge there."""
        s = np.atleast_1d(np.asarray(s, float)); get = lambda d: shapely.get_coordinates(shapely.line_interpolate_point(a.line, np.clip(d, 0, a.line.length)))
        d = get(s + 2) - get(s - 2); d /= np.hypot(*d.T)[:, None]; return get(s), np.column_stack([-d[:, 1], d[:, 0]])

def number(v):
    try: return float(v)
    except (TypeError, ValueError): return None
def run(c): return np.concatenate([[0], np.cumsum(np.hypot(*np.diff(c, axis=0).T))])
def rect(p, across, w, d):
    a, l = across * w / 2, np.array([across[1], -across[0]]) * d / 2; return Polygon([p + a + l, p - a + l, p - a - l, p + a - l])

class Bridges:
    def __init__(b, specs, layers, roads, fwd, height):
        b.decks, b.supports, b.beams, b.hangers, b.towers = {}, [], [], [], []
        b.roads, b.fwd, b.height = roads, lambda p: np.array(fwd(p[0], p[1]), float), height
        for spec in specs: b._add(spec, layers)
        b.order = list(b.decks.values()); b.tree = shapely.STRtree([d.line.buffer(12) for d in b.order])

    def _add(b, spec, layers):
        pts = np.array([b.fwd(p) for p in spec['deck']]); line = LineString(pts); known = [i for i, p in enumerate(spec['deck']) if len(p) > 2]
        ground = b.height(pts[:, 0], pts[:, 1]); s = shapely.line_locate_point(line, shapely.points(pts[known])); z = lambda k: [ground[i] if (p := spec['deck'][i])[min(k, len(p) - 1)] is None else p[min(k, len(p) - 1)] for i in known]
        ax = Axis(line, PchipInterpolator(s, z(2)), PchipInterpolator(s, z(3))); paint, depth = spec['paint'], spec['depth']
        near = line.buffer(spec.get('reach', REACH)); shapely.prepare(near); rx = re.compile(spec['roads']); mine = []
        for i, r in enumerate(b.roads):
            if not rx.search(r.name): continue
            # a stretch on an anchorage is not mapped as a bridge, yet the deck runs on over it
            if not near.contains(r.line):
                if r.is_bridge and near.intersects(r.line): print(f'{spec["name"]}: road {i}, {r.line.length:.0f} m, strays {shapely.distance(line, shapely.points(shapely.get_coordinates(r.line))).max():.0f} m from the line and is left as it was', flush=True)
                continue
            s, p = b._steps(r.line); a = ax.at(p); level = ax.lower if a[-1] > a[0] else ax.upper
            # a path may be mapped over the edge of the road beside it, so it sits a kerb higher
            b.decks[i] = Deck(r.line, s, np.maximum(level(a), b.height(*p.T) + 0.3) + (0 if r.drivable else 0.15), depth, paint); mine.append(i)
        if not mine: raise SystemExit(f'bake.json "bridges": no road matches {spec["roads"]!r} along {spec["name"]}')
        b._ramps(line.buffer(RAMP_REACH), mine)
        for g, t in layers['part']:
            if 'bridge:support' not in t or not near.intersects(g): continue
            low, top = number(t.get('min_height')), number(t.get('height'))
            if top: b._stand(g, FLOOR if low is None else low, top, paint if t.get('building:colour') else 'deckside')
        if spec.get('piers'):
            for g, _b, name, *_ in layers['osm_building']:
                if not re.search(spec['piers'], name or '') or not near.intersects(g): continue
                c = np.array(g.centroid.coords); under = any(b.decks[i].line.intersects(g) for i in mine)
                b._stand(g, float(b.height(*c.T)[0]) + FLOOR, float(ax.upper(ax.at(c))[0]) + (-depth if under else 2), 'deckside')
        for t in spec.get('towers', []): b._tower(t, ax, paint)
        for c in spec.get('columns', []): b._columns(c, ax, depth, layers['pier'])
        for c in spec.get('cables', []): b._hang(c, ax, paint)
        for t in spec.get('truss', []): b._truss(t, ax, paint)

    def _steps(b, line):
        s = np.linspace(0, line.length, max(2, int(np.ceil(line.length / 8)) + 1)); return s, shapely.get_coordinates(shapely.line_interpolate_point(line, s))
    def _stand(b, g, low, top, paint): b.supports += [Support(p, low, top, paint) for p in shapely.get_parts(g) if p.geom_type == 'Polygon']
    def _span(b, c, ax): return [float(ax.at(b.fwd(c[k]))) for k in ('from', 'to')]

    def _ramps(b, near, mine):
        """Other elevated roads that meet the bridge, at heights that run evenly from deck to ground: a node's height is
        the mean of its neighbours', nearer ones counting for more."""
        shapely.prepare(near); key = lambda p: (round(p[0], 1), round(p[1], 1)); ends = lambda i: (b.roads[i].line.coords[0], b.roads[i].line.coords[-1])
        free = {i for i, r in enumerate(b.roads) if r.is_bridge and r.drivable and i not in b.decks and near.contains(r.line)}
        meet = collections.defaultdict(list); fixed = {}
        for i in free:
            for e in ends(i): meet[key(e)].append(i)
        for i, r in enumerate(b.roads):
            if i in free or not r.drivable or i in b.decks: continue
            for e in ends(i):
                if key(e) in meet: fixed[key(e)] = float(b.height(e[0], e[1])) + 0.1
        start = []
        for i in mine:
            d = b.decks[i]; reach = d.line.buffer(1.5); shapely.prepare(reach)
            for k in meet:
                if reach.contains(Point(k)): z = float(np.interp(d.line.project(Point(k)), d.s, d.z)) - 0.05; fixed[k] = z; start.append(k)
        hung, todo = set(), start
        while todo:
            for i in meet[todo.pop()]:
                if i not in hung: hung.add(i); todo += [k for e in ends(i) if (k := key(e)) not in fixed]
        links = collections.defaultdict(list)
        for i in hung:
            p, q = map(key, ends(i)); w = 1 / max(b.roads[i].line.length, 1); links[p].append((q, w)); links[q].append((p, w))
        for k, l in links.items():
            if len(l) == 1 and k not in fixed: fixed[k] = float(b.height(*k)) + 0.1
        loose = [k for k in links if k not in fixed]; at = {k: n for n, k in enumerate(loose)}
        if loose:
            A, y = np.zeros((len(loose),) * 2), np.zeros(len(loose))
            for k, n in at.items():
                for q, w in links[k]:
                    A[n, n] += w
                    if q in at: A[n, at[q]] -= w
                    else: y[n] += w * fixed[q]
            fixed.update(zip(loose, np.linalg.solve(A, y)))
        for i in hung:
            s, p = b._steps(b.roads[i].line); z0, z1 = (fixed[key(e)] for e in ends(i))
            b.decks[i] = Deck(b.roads[i].line, s, np.maximum(z0 + (z1 - z0) * s / s[-1], b.height(*p.T) + 0.1), 1.2, 'deckside')

    def _columns(b, c, ax, depth, footings):
        """Rows of columns under the deck, every so many metres or on the mapped footings; `at` places them across it."""
        s0, s1 = b._span(c, ax)
        if c['every'] == 'footing':
            mid = [g.centroid for g, *_ in footings if ax.line.distance(g) < 20]
            s = np.array(sorted(x for m in mid if s0 < (x := ax.line.project(m)) < s1 and all(m.distance(Point(t)) > 20 for t in b.towers)))
        else: s = np.arange(s0, s1, c['every'])
        for (p, n), top in zip(zip(*ax.frame(s)), ax.lower(s) - depth):
            for a in c['at'] if top > 1 else (): b._stand(rect(p + n * a, n, *c['size']), FLOOR, float(top), 'deckside')

    def _tower(b, t, ax, paint):
        """Legs at [across, along] the bridge, joined by level struts and crossed braces."""
        for at in t['points']:
            p = b.fwd(at); b.towers.append(p); (_,), (n,) = ax.frame(ax.at(p)); l = np.array([n[1], -n[0]]); side = [a for a, _ in t['legs']]
            for a, d in t['legs']: b._stand(rect(p + n * a + l * d, n, *t['leg']), FLOOR, t['height'], paint)
            if t.get('base'): w, d, top = t['base']; b._stand(rect(p, n, w, d), FLOOR, top, 'deckside')
            ends = LineString([p + n * min(side), p + n * max(side)]); s = np.array([0, ends.length])
            for lo, hi in [(z, z) for z in t.get('struts', [])] + [q for lo, hi in t.get('cross', []) for q in ((lo, hi), (hi, lo))]: b.beams.append(Beam(ends, s, np.array([lo, hi], float), t['brace'], paint))

    def _hang(b, c, ax, paint):
        """Parabolas between points [lon, lat, height, metres from the middle]. Equal load gives a dip that grows with the
        square of the span; `sag` is the longest span's. Ropes drop to the deck, `rope` metres from the middle."""
        pts = np.array([b.fwd(p) for p in c['points']]); top = np.array([p[2] for p in c['points']], float); off = np.array([p[3] if len(p) > 3 else c['spread'] / 2 for p in c['points']], float)
        span = np.hypot(*np.diff(pts, axis=0).T); dip = c['sag'] * (span / span.max()) ** 2; S = ax.at(pts)
        def curve(k, u):
            s = S[k] + (S[k + 1] - S[k]) * u; p, n = ax.frame(s); return s, p, n, off[k] + (off[k + 1] - off[k]) * u, top[k] + (top[k + 1] - top[k]) * u - 4 * dip[k] * u * (1 - u)
        parts = [curve(k, np.linspace(0, 1, max(2, int(span[k] / 12) + 1))[k > 0:]) for k in range(len(span))]; _, p, n, o, z = (np.concatenate(v) for v in zip(*parts))
        ropes = [curve(k, np.arange(c['hangers'], span[k] - 1, c['hangers']) / span[k]) for k in range(len(span))]; rs, rp, rn, ro, rz = (np.concatenate(v) for v in zip(*ropes)); deck = ax.upper(rs)
        for side in (-1, 1):
            m = p + n * (o * side)[:, None]; b.beams.append(Beam(LineString(m), run(m), z, c['radius'], paint)); foot = rp + rn * (c.get('rope', ro) * side * np.ones(len(rs)))[:, None]
            head = rp + rn * (ro * side)[:, None]; b.hangers += [(*f, float(d), *h, float(t), c.get('ropeRadius', 0.16), paint) for f, d, h, t in zip(foot, deck, head, rz) if t > d + 1]

    def _truss(b, t, ax, paint):
        """The zigzag web between two stacked decks."""
        s0, s1 = b._span(t, ax); s = np.arange(s0, s1, t['panel']); p, n = ax.frame(s); z = np.where(np.arange(len(s)) % 2, ax.upper(s) - 0.8, ax.lower(s) - 0.4)
        for side in (-0.5, 0.5): m = p + n * t['spread'] * side; b.beams.append(Beam(LineString(m), run(m), z, 0.35, paint, True))

    def touches(b, bx): return bool(b.order) and len(b.tree.query(bx, predicate='intersects')) > 0
    def replaces(b, g):
        """A mapped building that is really the tower drawn here."""
        return any(g.distance(Point(p)) < 8 for p in b.towers)
    def lift(b, x, n, z):
        """Heights for lamps: those over a raised deck stand on it, the upper one if there are two."""
        z = np.array(z, float)
        for k, j in zip(*b.tree.query(shapely.points(x, n), predicate='within')) if b.order else ():
            d = b.order[j]; z[k] = max(z[k], np.interp(d.line.project(Point(x[k], n[k])), d.s, d.z))
        return z
