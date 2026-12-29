"""Paint on the streets whose curbs are mapped (bake.json "markings"): lane, parking and bike lines that stop at the
junctions, crosswalks in the style they are mapped with, and stop lines. Lanes are where bake.py draws them and cars.ts
drives them. In metres east and north."""
import collections, json, os
from typing import NamedTuple
import numpy as np, shapely
from shapely.geometry import LineString, Point

# what ground.ts paints along a stroke; it goes in the place of a road's lane count, above curbs.py's plain surface (240)
WHITE, YELLOW, DASH, ZEBRA, LADDER, LINES, STOP = range(241, 248)
PAINTED = 64      # added to the lane count of a road whose lines are strokes, so that ground.ts draws none itself
THIN, DOUBLE, CROSSWALK, BAR = 0.5, 0.9, 3.0, 0.4      # widths of a stroke: of a line, of the two yellow ones, and so on
PARKED, BIKE, MARGIN = 2.4, 1.3, {1: 1.6, 2: 1.6, 3: 1.6, 4: 2.0, 5: 2.0}      # parking lane; narrowest bike lane; the part of a road's width that is not lanes (ground.ts lw)


class Way(NamedTuple):
    line: LineString; cls: int; w: float; lanes: int; one: bool; name: str


class Stroke(NamedTuple):
    line: LineString; w: float; paint: int


def parts(g): return [p for p in shapely.get_parts(shapely.line_merge(g) if g.geom_type == 'MultiLineString' else g) if p.geom_type == 'LineString' and p.length > 0]
def heading(l, s): a, b = l.interpolate(max(0, s - 2)), l.interpolate(min(l.length, s + 2)); d = np.array([b.x - a.x, b.y - a.y]); return d / max(np.hypot(*d), 1e-9)
def level(a, b): return abs(float(a @ b)) > 0.82


def beside(l, off):
    """The line a set distance to the left (or, below 0, the right) of another, running the same way."""
    if abs(off) < 0.01: return [l]
    return [p for p in parts(l.offset_curve(off, join_style='mitre')) if p.length > 1]


def join(ways):
    """OpenStreetMap cuts a street wherever a tag changes; lines run on across the cuts where the lanes do."""
    by = collections.defaultdict(list)
    for w in ways: by[w[1:]].append(w.line)
    return [Way(p, *k) for k, ls in by.items() for p in shapely.get_parts(shapely.line_merge(shapely.MultiLineString(ls), directed=True))]


class Markings:
    def __init__(s, data, curbs, ways):
        s.curbs, s.ways = curbs, join(ways); s.tree = shapely.STRtree([w.line for w in s.ways]); s.open = shapely.union_all([p for p in shapely.get_parts(curbs.road.difference(curbs.islands)) if p.geom_type == 'Polygon']); s.edge = s.open.boundary; shapely.prepare(s.open); shapely.prepare(s.edge)
        s.bikes = [(LineString(b['line']), b['side']) for b in data['bikes']]; s.btree = shapely.STRtree([b[0] for b in s.bikes]); s.stops = shapely.MultiPoint(data['stops']) if data['stops'] else Point()
        s.cross = [(LineString(c['line']), c) for c in data['crossings']]; s.walked = shapely.union_all([l.buffer(CROSSWALK / 2 + 0.9, cap_style='flat') for l, c in s.cross if c['paint'] or c['signals']])
        s.strokes = [k for w in s.ways for k in s.lanes(w)] + list(s.crosswalks()) + list(s.stoplines())

    @classmethod
    def open_file(cls, city, name, curbs, ways): return cls(json.load(open(os.path.join(city, name), encoding='utf8')), curbs, ways)

    def meets(s, w):
        """The roads that cross or join one, each with the place along it."""
        for k in s.tree.query(w.line, predicate='intersects'):
            o = s.ways[k]
            if o is w: continue
            for p in shapely.get_parts(w.line.intersection(o.line)):
                p = p.centroid; at = w.line.project(p)
                if not level(heading(w.line, at), heading(o.line, o.line.project(p))): yield o, at, p

    def curb(s, l, side):
        """How far the curb is to one side, or None where the other half of a divided street comes first."""
        d = []
        for t in np.arange(2, max(l.length - 1, 3), 5):
            p, u = l.interpolate(t), heading(l, t); q = np.array([p.x, p.y]); n = np.array([-u[1], u[0]]) * side; ray = LineString([q, q + n * 26]); hit = ray.intersection(s.edge)
            far = Point(q).distance(hit) if not hit.is_empty else None
            if far is None: continue
            near = LineString([q + n * 1.0, q + n * max(1.1, far)])
            if any(s.ways[k].line.intersects(near) for k in s.tree.query(near, predicate='intersects')): return None
            d.append(far)
        return float(np.median(d)) if d else None

    def lanes(s, w):
        g = w.line.intersection(s.curbs.zone)
        if g.is_empty: return
        cut = [s.walked] + [LineString([w.line.interpolate(max(0, at - 30)), w.line.interpolate(min(w.line.length, at + 30))]).buffer(20, cap_style='flat').intersection(o.line.buffer(o.w / 2 + PARKED)) for o, at, _ in s.meets(w)]
        lw = (w.w - MARGIN[w.cls]) / w.lanes
        cut = shapely.union_all(cut)
        for l in parts(g.difference(cut)):
            # what is left between a crosswalk and the crossing road, or between two halves of one, lies inside the junction
            if l.length < 6 or l.length < 24 and all(cut.distance(Point(e)) < 0.1 for e in (l.coords[0], l.coords[-1])): continue
            for k in range(1, w.lanes):
                mid = not w.one and k == w.lanes // 2
                # lanes are counted from the right-hand edge (ground.ts), and offset_curve takes the left as positive
                yield from (Stroke(q, DOUBLE if mid else THIN, YELLOW if mid else DASH) for p in beside(l, lw * w.lanes / 2 - lw * k) for q in parts(p.intersection(s.open).difference(s.walked)) if q.length > 3)
            m = l.interpolate(l.length / 2); u = heading(l, l.length / 2); bike = ''
            for k in s.btree.query(m, predicate='dwithin', distance=1.0):
                b, side = s.bikes[k]; same = heading(b, b.project(m)) @ u > 0; bike += side if same else side.translate(str.maketrans('lr', 'rl'))
            for side, name in ((1, 'l'), (-1, 'r')):
                far = s.curb(l, side); half = w.w / 2
                if far is None or far < half + 1.8: continue
                park = max(half, far - PARKED); out = [park] if name not in bike or park - half < BIKE else [half, park]
                for off in out: yield from (Stroke(q, THIN, WHITE) for p in beside(l, side * off) for q in parts(p.intersection(s.open).difference(s.walked)) if q.length > 3)

    def crosswalks(s):
        for l, c in s.cross:
            if not c['paint']: continue
            a, b = np.array(l.coords[0]), np.array(l.coords[-1]); long = LineString([a - heading(l, 0) * 1.5, *l.coords, b + heading(l, l.length) * 1.5])
            for p in parts(long.intersection(s.open)):
                if p.length > 2: yield Stroke(p, CROSSWALK, {'zebra': ZEBRA, 'ladder': LADDER, 'lines': LINES}[c['paint']])

    def stoplines(s):
        for w in s.ways:
            meets = list(s.meets(w)); turns = [at for _, at, _ in meets]
            if not turns: continue
            for k, (l, c) in enumerate(s.cross):
                if not l.intersects(w.line): continue
                p = l.intersection(w.line).centroid; at = w.line.project(p); u = heading(w.line, at); near = min(turns, key=lambda t: abs(t - at))
                if abs(near - at) > 30 or near == at or not (c['signals'] or s.stops.distance(p) < 10): continue
                way = 1 if near > at else -1
                if w.one and way < 0: continue
                skew = heading(l, l.project(p)); lean = abs(float(skew @ np.array([-u[1], u[0]])))
                if lean < 0.5: continue
                # square to the road, clear of a crosswalk that runs at a slant
                half = w.w / 2; back = CROSSWALK / 2 / lean + half * np.sqrt(1 - lean ** 2) / lean * 0.5 + 1.2; at -= way * back
                if any(abs(at - t) < o.w / 2 + 1 for o, t, _ in meets): continue      # it would lie in the junction
                q = w.line.interpolate(at); v = heading(w.line, at) * way; right = np.array([v[1], -v[0]]); q = np.array([q.x, q.y])
                mid = 0 if w.one or w.lanes % 2 == 0 else way * (w.w - MARGIN[w.cls]) / w.lanes / 2      # an odd lane puts the yellow line off centre
                bar = LineString([q - right * (half - 0.4 if w.one else mid - 0.3), q + right * (half - 0.2)])
                for e in parts(bar.intersection(s.open)):
                    if e.length > 1.5: yield Stroke(e, BAR, STOP)
