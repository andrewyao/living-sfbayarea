"""Paint on the streets (bake.json "markings", from osm_paint.py): crosswalks in the style they are mapped with, stop lines,
and the yellow lines of a divided street. Between mapped curbs (curbs.py) the lane, parking and bike lines are strokes too;
anywhere else ground.ts draws the lanes along the road itself, and `cuts` says where a junction or a crosswalk breaks them.
Lanes are where bake.py draws them and cars.ts drives them. In metres east and north."""
import collections, json
from typing import NamedTuple, Optional
import numpy as np, shapely, shapely.ops
from shapely.geometry import LineString, Point

# what ground.ts paints along a stroke; it goes in the place of a road's lane count, above curbs.py's plain surface (240)
WHITE, YELLOW, DASH, ZEBRA, LADDER, LINES, STOP, SINGLE = range(241, 249)      # YELLOW is the double line, SINGLE one yellow line beside a median
FILL = 239        # plain road, between the halves of a street that nothing parts
PAINTED = 64      # added to the lane count of a road whose lines are strokes, or break here, so that ground.ts draws none itself
THIN, DOUBLE, CROSSWALK, BAR = 0.5, 0.9, 3.0, 0.4      # widths of a stroke: of a line, of the two yellow ones, and so on
ACROSS, GAP = 24, 3.0      # how far apart the halves of a divided street may be; the widest gap that one double line fills
PARKED, BIKE, MARGIN = 2.4, 1.3, {1: 1.6, 2: 1.6, 3: 1.6, 4: 2.0, 5: 2.0}      # parking lane; narrowest bike lane; the part of a road's width that is not lanes (ground.ts lw)
MOUTH, SHORT, EDGE = 1.5, 24, 0.55      # of a road with no curbs: lines stop this far before the crossing one; what is shorter lies within a junction; its edge line (ground.ts)
STYLE = {'zebra': ZEBRA, 'ladder': LADDER, 'lines': LINES}


class Way(NamedTuple):
    line: LineString; cls: int; w: float; lanes: int; one: bool; name: str


class Stroke(NamedTuple):
    line: LineString; w: float; paint: int; on: Optional[LineString] = None      # on: the road whose height it takes, where there are no curbs


def parts(g): return [p for p in shapely.get_parts(shapely.line_merge(g) if g.geom_type == 'MultiLineString' else g) if p.geom_type == 'LineString' and p.length > 0]
def heading(l, s): a, b = l.interpolate(max(0, s - 2)), l.interpolate(min(l.length, s + 2)); d = np.array([b.x - a.x, b.y - a.y]); return d / max(np.hypot(*d), 1e-9)
def level(a, b): return abs(float(a @ b)) > 0.82
def xy(p): return np.array([p.x, p.y])
def left(u): return np.array([-u[1], u[0]])


def beside(l, off):
    """The line a set distance to the left (or, below 0, the right) of another, running the same way."""
    if abs(off) < 0.01: return [l]
    return [p for p in parts(l.offset_curve(off, join_style='mitre')) if p.length > 1]


def join(ways):
    """OpenStreetMap cuts a street wherever a tag changes; lines run on across the cuts where the lanes do."""
    by = collections.defaultdict(list)
    for w in ways: by[w[1:]].append(w.line)
    return [Way(p, *k) for k, ls in by.items() for p in shapely.get_parts(shapely.line_merge(shapely.MultiLineString(ls), directed=True))]


def merge(cuts, length):
    """Cuts along a street as few apart stretches, without the scraps between them that lie inside one junction."""
    out = []
    for a, b in sorted((max(0.0, a), min(length, b)) for a, b in cuts):
        if b <= a: continue
        if out and a - out[-1][1] < SHORT: out[-1][1] = max(out[-1][1], b)
        elif not out and a < 6: out.append([0.0, b])
        else: out.append([a, b])
    if out and length - out[-1][1] < 6: out[-1][1] = length
    return out


class Place:
    """The curbs and crosswalks near some streets: every line between curbs is held against them, so they must be few."""
    def __init__(s, curbs, crossings):
        s.open = shapely.union_all([p for p in shapely.get_parts(curbs.road.difference(curbs.islands)) if p.geom_type == 'Polygon']); s.edge = s.open.boundary or LineString(); shapely.prepare(s.open); shapely.prepare(s.edge)
        s.zone = curbs.zone; s.walked = shapely.union_all([c.line.buffer(CROSSWALK / 2 + 0.9, cap_style='flat') for c in crossings])

    def kept(s, lines): return [q for p in lines for q in parts(p.intersection(s.open).difference(s.walked)) if q.length > 3]


class Crossing(NamedTuple):
    line: LineString; paint: Optional[str]; signals: bool


class Markings:
    def __init__(s, data, curbs, ways, pool=map):
        """curbs may be None. pool: a map that may run in parallel, over groups of streets that lie near each other."""
        s.curbs, s.ways = curbs, join(ways); s.tree = shapely.STRtree([w.line for w in s.ways])
        s.bikes = [(LineString(b['line']), b['side']) for b in data['bikes']]; s.btree = shapely.STRtree([b[0] for b in s.bikes])
        s.stops = [Point(p) for p in data['stops']]; s.stree = shapely.STRtree(s.stops)
        s.cross = [Crossing(LineString(c['line']), c['paint'], c['signals']) for c in data['crossings'] if 'line' in c]; s.cross += s.squared(data['crossings'])
        s.ctree = shapely.STRtree([c.line for c in s.cross]); s.cuts = {}; s.strokes = []
        for cuts, strokes in pool(s.group, s.groups()): s.cuts.update(cuts); s.strokes += strokes

    @classmethod
    def open_file(cls, path, curbs, ways, pool=map): return cls(json.load(open(path, encoding='utf8')), curbs, ways, pool)

    def groups(s, size=500):
        """Streets and crossings by where their middles lie."""
        by = collections.defaultdict(lambda: ([], []))
        for part, things in enumerate((s.ways, s.cross)):
            for k, q in enumerate(things): p = shapely.centroid(q.line.envelope); by[int(p.x // size), int(p.y // size)][part].append(k)
        return [by[k] for k in sorted(by)]

    def group(s, ids):
        ways, cross = ids; place = None
        lines = [s.ways[k].line for k in ways] + [s.cross[k].line for k in cross]
        if s.curbs and (near := [l for l in lines if s.curbs.zone.intersects(l)]):
            b = shapely.box(*shapely.total_bounds(near)).buffer(60); place = Place(s.curbs.near(b), [c for k in s.ctree.query(b) if (c := s.cross[k]).paint or c.signals])
        cuts = {k: s.breaks(k) for k in ways}; out = []
        for k in ways:
            if place: out += s.lanes(k, place)
            out += s.halves(k, cuts[k], place)
        for k in cross: out += s.crosswalk(s.cross[k], place)
        for k in ways: out += s.stoplines(s.ways[k], place)
        return cuts, out

    def squared(s, crossings):
        """A crossing mapped only as a spot on a street runs square over it, if no mapped one is beside it."""
        lone = [c for c in crossings if 'at' in c]; at = shapely.points([c['at'] for c in lone]) if lone else []; tree = shapely.STRtree([c.line for c in s.cross if c.paint]); has = set(tree.query(at, predicate='dwithin', distance=4)[0].tolist()) if len(at) else ()
        for k, c in enumerate(lone):
            hit = [] if k in has else [j for j in s.tree.query(at[k], predicate='dwithin', distance=0.5)]
            if not hit: continue
            w = s.ways[max(hit, key=lambda j: (s.ways[j].w, -j))]; n = left(heading(w.line, w.line.project(at[k]))) * (w.w / 2 + 0.5); p = xy(at[k]); yield Crossing(LineString([p - n, p + n]), c['paint'], c['signals'])

    def meets(s, w):
        """The roads that cross or join one, each with the place along it."""
        for k in s.tree.query(w.line, predicate='intersects'):
            o = s.ways[k]
            if o is w: continue
            for p in shapely.get_parts(w.line.intersection(o.line)):
                p = p.centroid; at = w.line.project(p)
                if not level(heading(w.line, at), heading(o.line, o.line.project(p))): yield o, at, p

    def over(s, w):
        """The crossings a street runs under, each with the place along it and how square to the street it lies."""
        for k in s.ctree.query(w.line, predicate='intersects'):
            c = s.cross[k]
            if not c.paint and not c.signals: continue
            p = c.line.intersection(w.line).centroid; at = w.line.project(p); yield c, at, p, abs(float(heading(c.line, c.line.project(p)) @ left(heading(w.line, at))))

    def breaks(s, k):
        """Where the lines along a street stop, as distances along it."""
        w = s.ways[k]; cuts = []
        for o, at, p in s.meets(w):
            lean = abs(float(heading(o.line, o.line.project(p)) @ left(heading(w.line, at)))); far = min(30, (o.w / 2 + w.w / 2 * np.sqrt(max(0, 1 - lean ** 2))) / max(lean, 0.5) + MOUTH); cuts.append((at - far, at + far))
        for c, at, _, lean in s.over(w):
            if lean > 0.5: far = (CROSSWALK / 2 + 0.9) / lean; cuts.append((at - far, at + far))
        return merge(cuts, w.line.length)

    def along(s, line, cls, one):
        """Where the lines break along one of the roads a street was joined from, as distances along that road."""
        m = line.interpolate(0.5, normalized=True)
        for k in s.tree.query(m, predicate='dwithin', distance=0.01):
            w = s.ways[k]
            if w.cls != cls or w.one != one: continue
            s0 = w.line.project(m) - line.length / 2; return [(a - s0, b - s0) for a, b in s.cuts[k] if b > s0 and a < s0 + line.length]
        return []

    def curb(s, l, side, place):
        """How far the curb is to one side, or None where the other half of a divided street comes first."""
        d = []
        for t in np.arange(2, max(l.length - 1, 3), 5):
            q, n = xy(l.interpolate(t)), left(heading(l, t)) * side; hit = LineString([q, q + n * 26]).intersection(place.edge)
            far = Point(q).distance(hit) if not hit.is_empty else None
            if far is None: continue
            if len(s.tree.query(LineString([q + n * 1.0, q + n * max(1.1, far)]), predicate='intersects')): return None
            d.append(far)
        return float(np.median(d)) if d else None

    def facing(s, w, l, step):
        """Every few metres along a one-way road: the place, the way to its left, how far on that side the other half of a divided street is, and which road that is; None for the distance where there is none."""
        for t in np.append(np.arange(0, l.length - 1, step), l.length):
            q, u = xy(l.interpolate(t)), heading(l, t); n = left(u); p = Point(q); ray = LineString([q + n * 0.5, q + n * ACROSS]); near = []
            for k in s.tree.query(ray, predicate='intersects'):
                o = s.ways[k]; x = min(shapely.get_parts(ray.intersection(o.line)), key=p.distance); v = heading(o.line, o.line.project(x))
                if o is not w and level(u, v): near.append((p.distance(x), k, o.one and v @ u < 0))
            far, k, other = min(near, default=(0, 0, False)); yield q, n, far if other else None, k

    def runs(s, at):
        """Lines through places that want the same paint. at: for each place a paint and a point, or None."""
        run = []
        for a in [*at, None]:
            if run and (a is None or run[-1][0] != a[0]):
                if len(run) > 1: yield run[0][0], LineString([q for _, q in run]).simplify(0.15)
                run = []
            if a: run.append(a)

    def middle(s, k, l, place):
        """The yellow line on the left of a one-way road that is half of a divided street: a double one midway to the other half, or a single one where a median or a wide gap parts them."""
        w = s.ways[k]; half = lambda o: (o.w - MARGIN[o.cls]) / 2; at = []
        for q, n, far, o in s.facing(w, l, 4):
            a = None
            if far is not None:
                hit = LineString([q, q + n * far]).intersection(place.edge); inner = half(w)
                # one half draws the line they share
                if hit.is_empty and far - inner - half(s.ways[o]) <= GAP: a = (YELLOW, far / 2) if k < o else None
                else: a = SINGLE, min(inner + 0.3, inner + 0.3 if hit.is_empty else Point(q).distance(hit) - 0.4)
            at.append((a[0], q + n * a[1]) if a and a[1] > 0.8 else None)
        for paint, g in s.runs(at): yield from (Stroke(q, DOUBLE if paint == YELLOW else THIN, paint) for q in place.kept([g]))

    def halves(s, k, cuts, place):
        """The same where no curb is mapped: each half keeps its own line along its edge, and plain road fills a gap too narrow for a median."""
        w = s.ways[k]
        if not w.one: return
        ends = [0.0, *(e for c in cuts for e in c), w.line.length]; edge = w.w / 2 - EDGE
        for a, b in zip(ends[::2], ends[1::2]):
            if b - a < 6: continue
            for l in parts(shapely.ops.substring(w.line, a, b).difference(place.zone) if place else shapely.ops.substring(w.line, a, b)):
                at = list(s.facing(w, l, 8)); gap = [None if far is None else far - (w.w + s.ways[o].w) / 2 for _, _, far, o in at]
                fill = [(FILL, q + n * (w.w + g) / 2) if g is not None and -0.6 < g <= GAP - 2 * (0.8 - EDGE + 0.25) and k < o else None for (q, n, _, o), g in zip(at, gap)]
                line = [None if g is None else (SINGLE, q + n * edge) if g > -0.6 else (YELLOW, q + n * far / 2) if k < o else None for (q, n, far, o), g in zip(at, gap)]
                for _, g in s.runs(fill): yield Stroke(g, max(0.5, max(q for q in gap if q is not None and q <= GAP)) + 0.6, FILL, w.line)
                for paint, g in s.runs(line):
                    if g.length > 3: yield Stroke(g, DOUBLE if paint == YELLOW else THIN, paint, w.line)

    def lanes(s, k, place):
        w = s.ways[k]; g = w.line.intersection(place.zone)
        if g.is_empty: return
        cut = shapely.union_all([place.walked] + [LineString([w.line.interpolate(max(0, at - 30)), w.line.interpolate(min(w.line.length, at + 30))]).buffer(20, cap_style='flat').intersection(o.line.buffer(o.w / 2 + PARKED)) for o, at, _ in s.meets(w)])
        lw = (w.w - MARGIN[w.cls]) / w.lanes
        for l in parts(g.difference(cut)):
            # what is left between a crosswalk and the crossing road, or between two halves of one, lies inside the junction
            if l.length < 6 or l.length < SHORT and all(cut.distance(Point(e)) < 0.1 for e in (l.coords[0], l.coords[-1])): continue
            for j in range(1, w.lanes):
                mid = not w.one and j == w.lanes // 2
                # lanes are counted from the right-hand edge (ground.ts), and offset_curve takes the left as positive
                yield from (Stroke(q, DOUBLE if mid else THIN, YELLOW if mid else DASH) for q in place.kept(beside(l, lw * w.lanes / 2 - lw * j)))
            middle = list(s.middle(k, l, place)) if w.one else []; yield from middle
            m = l.interpolate(l.length / 2); u = heading(l, l.length / 2); bike = ''
            for j in s.btree.query(m, predicate='dwithin', distance=1.0):
                b, side = s.bikes[j]; same = heading(b, b.project(m)) @ u > 0; bike += side if same else side.translate(str.maketrans('lr', 'rl'))
            for side, name in ((1, 'l'), (-1, 'r')):
                if side > 0 and middle: continue      # nobody parks along the median
                far = s.curb(l, side, place); half = w.w / 2
                if far is None: continue
                if far < half + 1.8:
                    # no room to park, only a shoulder; said of worked-out curbs alone, since mapped streets this narrow are not known to have the line
                    if far > half + 0.9 and s.curbs.drawn.contains(m): yield from (Stroke(q, THIN, WHITE) for q in place.kept(beside(l, side * (half + 0.2))))
                    continue
                park = max(half, far - PARKED); out = [park] if name not in bike or park - half < BIKE else [half, park]
                for off in out: yield from (Stroke(q, THIN, WHITE) for q in place.kept(beside(l, side * off)))

    def crosswalk(s, c, place):
        """Painted from curb to curb, or where none is mapped over each road it crosses."""
        if not c.paint: return
        l = c.line; a, b = np.array(l.coords[0]), np.array(l.coords[-1]); long = LineString([a - heading(l, 0) * 1.5, *l.coords, b + heading(l, l.length) * 1.5])
        if place and s.curbs.zone.contains(l.centroid): yield from (Stroke(p, CROSSWALK, STYLE[c.paint]) for p in parts(long.intersection(place.open)) if p.length > 2); return
        for k in s.tree.query(l, predicate='intersects'):
            w = s.ways[k]; p = l.intersection(w.line).centroid; lean = abs(float(heading(l, l.project(p)) @ left(heading(w.line, w.line.project(p)))))
            if lean > 0.5: yield from (Stroke(q, CROSSWALK, STYLE[c.paint], w.line) for q in parts(long.intersection(shapely.ops.substring(w.line, max(0, w.line.project(p) - 30), w.line.project(p) + 30).buffer(w.w / 2, cap_style='flat'))) if q.length > 2)

    def stoplines(s, w, place):
        meets = list(s.meets(w)); turns = [at for _, at, _ in meets]; signs = [(float(w.line.project(s.stops[k])), s.stops[k]) for k in s.stree.query(w.line, predicate='dwithin', distance=0.5)]; done = []
        if not turns: return
        for c, at, p, lean in s.over(w):
            near = min(turns, key=lambda t: abs(t - at))
            if abs(near - at) > 30 or near == at or lean < 0.5 or not (c.signals or len(s.stree.query(p, predicate='dwithin', distance=10))): continue
            # square to the road, clear of a crosswalk that runs at a slant
            way = 1 if near > at else -1; back = CROSSWALK / 2 / lean + w.w / 2 * np.sqrt(max(0, 1 - lean ** 2)) / lean * 0.5 + 1.2; done.append(at); yield from s.bar(w, at - way * back, way, meets, place)
        for at, _ in signs:
            # a sign with no crosswalk by it: the line is at the sign, or as near as the junction lets it be
            near = min(turns, key=lambda t: abs(t - at))
            if abs(near - at) > 30 or abs(near - at) < 1 or any(abs(at - d) < 12 for d in done): continue
            way = 1 if near > at else -1; clear = max((o.w / 2 + 1.5 for o, t, _ in meets if t == near)); done.append(at); yield from s.bar(w, near - way * max(abs(near - at), clear), way, meets, place)

    def bar(s, w, at, way, meets, place):
        if w.one and way < 0 or not 0 <= at <= w.line.length: return
        if any(abs(at - t) < o.w / 2 + 1 for o, t, _ in meets): return      # it would lie in the junction
        q = xy(w.line.interpolate(at)); right = -left(heading(w.line, at)) * way; half = w.w / 2
        mid = 0 if w.one or w.lanes % 2 == 0 else way * (w.w - MARGIN[w.cls]) / w.lanes / 2      # an odd lane puts the yellow line off centre
        bar = LineString([q - right * (half - 0.4 if w.one else mid - 0.3), q + right * (half - 0.2)])
        if place and s.curbs.zone.contains(Point(q)): yield from (Stroke(e, BAR, STOP) for e in parts(bar.intersection(place.open)) if e.length > 1.5)
        elif bar.length > 1.5: yield Stroke(bar, BAR, STOP, w.line)
