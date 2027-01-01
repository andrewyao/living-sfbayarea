"""Paint on made-up streets: a two-way street from west to east, crossed by another at x = 200."""
import sys, unittest
from pathlib import Path
import shapely
from shapely.geometry import LineString, Point, box
CITY = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(CITY.parents[1] / 'tools' / 'bake'))
from curbs import Curbs
from markings import DASH, FILL, LADDER, LINES, SINGLE, STOP, WHITE, YELLOW, ZEBRA, Markings, Way
from osm_paint import bikes, settle, style

A, B = LineString([(0, 0), (400, 0)]), LineString([(200, -70), (200, 70)])
ring = lambda *b: list(box(*b).exterior.coords[:-1])
BLOCKS = [ring(-20, 9, 191, 80), ring(209, 9, 420, 80), ring(-20, -80, 191, -9), ring(209, -80, 420, -9)]


def paint(lanes=2, one=False, crossings=(), stops=(), bikes=(), islands=()):
    ways = [Way(A, 4, lanes * 3.2 + 1.4, lanes, one, 'A'), Way(B, 5, 6.4, 2, False, 'B')]
    return Markings({'crossings': list(crossings), 'stops': list(stops), 'bikes': list(bikes)}, Curbs(BLOCKS, list(islands), [[(0, 0), (400, 0)]], [A, B]), ways).strokes


west = lambda kind, signals=True: {'line': [[188, -9], [188, 9]], 'paint': kind, 'signals': signals}
of = lambda strokes, *kinds: [k for k in strokes if k.paint in kinds]


class Lines(unittest.TestCase):
    def test_lines_stop_at_the_junction(self):
        for k in of(paint(), WHITE, YELLOW, DASH): self.assertFalse(k.line.intersects(box(195, -5, 205, 5)), k)

    def test_two_way_street_has_a_yellow_centre_and_parking_beside_the_curb(self):
        k = [k for k in paint() if k.line.within(box(-1, -9, 198, 9))]; self.assertEqual({round(q.line.centroid.y, 1) for q in of(k, YELLOW)}, {0}); self.assertEqual({round(q.line.centroid.y, 1) for q in of(k, WHITE)}, {6.6, -6.6})

    def test_one_way_lanes_are_parted_by_white_dashes(self):
        k = [k for k in paint(3, True) if k.line.within(box(-1, -9, 198, 9))]; self.assertFalse(of(k, YELLOW)); self.assertEqual({round(q.line.centroid.y, 1) for q in of(k, DASH)}, {1.5, -1.5})

    def test_bike_lane_is_on_the_side_it_is_mapped(self):
        for line, y in (([[0, 0], [400, 0]], -4), ([[400, 0], [0, 0]], 4)):
            k = [round(q.line.centroid.y, 1) for q in of(paint(bikes=[{'line': line, 'side': 'r'}]), WHITE) if q.line.within(box(-1, -9, 198, 9))]; self.assertEqual(sorted(k), sorted([6.6, -6.6, 3.9 if y > 0 else -3.9]))

    def test_no_line_runs_over_an_island(self):
        gone = box(60, -.5, 90, 2.4); self.assertTrue(all(k.line.intersection(gone.buffer(-.1)).is_empty for k in paint(3, islands=[ring(60, 1, 90, 2.4)])))


class Divided(unittest.TestCase):
    """Two one-way halves, keeping right: eastbound at y = -4, westbound at y = 4."""
    def halves(self, islands=(), apart=4, way=-1):
        e, w = LineString([(0, -apart), (400, -apart)]), LineString([(400, apart), (0, apart)][::-way]); blocks = [ring(-20, 18, 420, 80), ring(-20, -80, 420, -18)]
        return Markings({'crossings': [], 'stops': [], 'bikes': []}, Curbs(blocks, list(islands), [[(0, 0), (400, 0)]], [e, w]), [Way(g, 4, 7.8, 2, True, 'A') for g in (e, w)]).strokes

    def test_one_double_line_runs_between_the_halves(self):
        k, = of(self.halves(), YELLOW); self.assertAlmostEqual(k.line.centroid.y, 0, delta=.05); self.assertGreater(k.line.length, 380); self.assertFalse(of(self.halves(), SINGLE))

    def test_each_half_has_a_line_beside_a_median(self):
        k = of(self.halves([ring(0, -1, 400, 1)]), SINGLE, YELLOW); self.assertEqual({(q.paint, round(q.line.centroid.y, 1)) for q in k}, {(SINGLE, 1.4), (SINGLE, -1.4)}); self.assertEqual(len(of(self.halves([ring(0, -1, 400, 1)]), WHITE)), 2)

    def test_halves_far_apart_keep_a_line_each(self): self.assertEqual({(q.paint, round(q.line.centroid.y, 1)) for q in of(self.halves(apart=8), SINGLE, YELLOW)}, {(SINGLE, 4.8), (SINGLE, -4.8)})

    def test_two_roads_the_same_way_have_none(self): self.assertFalse(of(self.halves(way=1), SINGLE, YELLOW))


class Crossings(unittest.TestCase):
    def test_painted_curb_to_curb_in_the_mapped_style(self):
        for kind, want in (('zebra', ZEBRA), ('ladder', LADDER)): k, = of(paint(crossings=[west(kind)]), ZEBRA, LADDER); self.assertEqual(k.paint, want); self.assertAlmostEqual(k.line.length, 18, delta=.1)
        self.assertFalse(of(paint(crossings=[west(None)]), ZEBRA, LADDER))

    def test_cars_stop_before_it_on_their_own_side(self):
        k, = of(paint(crossings=[west('zebra')]), STOP); self.assertLess(k.line.centroid.x, 186.5); self.assertLess(k.line.centroid.y, 0)      # eastbound keeps right, to the south

    def test_a_stop_line_needs_a_signal_or_a_sign(self):
        self.assertFalse(of(paint(crossings=[west('zebra', False)]), STOP)); self.assertTrue(of(paint(crossings=[west('zebra', False)], stops=[[184, 0]]), STOP))

    def test_one_way_traffic_leaving_a_junction_has_none(self):
        east = {'line': [[212, -9], [212, 9]], 'paint': 'zebra', 'signals': True}; self.assertFalse(of(paint(one=True, crossings=[east]), STOP)); self.assertTrue(of(paint(crossings=[east]), STOP))


class NoCurbs(unittest.TestCase):
    """Streets nobody has mapped the curbs of: ground.ts draws the lanes, and only what goes over them is a stroke."""
    WAYS = [Way(A, 4, 7.8, 2, False, 'A'), Way(B, 5, 6.4, 2, False, 'B')]
    def paint(self, ways=WAYS, crossings=(), stops=()): return Markings({'crossings': list(crossings), 'stops': list(stops), 'bikes': []}, None, ways)

    def test_lines_break_at_the_junction_and_nowhere_else(self):
        m = self.paint(); self.assertEqual(m.strokes, []); (a, b), = m.along(A, 4, False); self.assertAlmostEqual(a, 195.3, delta=.01); self.assertAlmostEqual(b, 204.7, delta=.01)

    def test_lines_break_under_a_crosswalk_away_from_a_junction(self): self.assertEqual([(round(a, 1), round(b, 1)) for a, b in self.paint(crossings=[{'line': [[90, -9], [90, 9]], 'paint': 'zebra', 'signals': False}]).along(A, 4, False)], [(87.6, 92.4), (195.3, 204.7)])

    def test_each_part_of_a_street_gets_its_own_breaks(self):
        west, east = LineString([(0, 0), (150, 0)]), LineString([(150, 0), (400, 0)]); m = self.paint([Way(west, 4, 7.8, 2, False, 'A'), Way(east, 4, 7.8, 2, False, 'A'), self.WAYS[1]])
        self.assertEqual(m.along(west, 4, False), []); self.assertEqual([(round(a, 1), round(b, 1)) for a, b in m.along(east, 4, False)], [(45.3, 54.7)])

    def test_crosswalk_is_as_wide_as_the_road_is_drawn(self):
        k, = of(self.paint(crossings=[west('zebra')]).strokes, ZEBRA); self.assertAlmostEqual(k.line.length, 7.8, delta=.01); self.assertTrue(k.on.equals(A))

    def test_crossing_mapped_as_a_spot_runs_square_over_the_street(self):
        spot = {'at': [186, 0], 'paint': 'lines', 'signals': False}; k, = of(self.paint(crossings=[spot]).strokes, LINES); self.assertEqual(k.line.bounds, (186, -3.9, 186, 3.9))
        self.assertFalse(of(self.paint(crossings=[spot, west('zebra')]).strokes, LINES))       # the same crossing, mapped as a line
        self.assertEqual(self.paint(crossings=[{**spot, 'at': [186, 8]}]).strokes, [])      # on no street

    def test_stop_sign_alone_has_a_line(self):
        k, = self.paint(stops=[[200, -12]]).strokes; self.assertEqual(k.paint, STOP); self.assertAlmostEqual(k.line.centroid.y, -12); self.assertGreater(k.line.centroid.x, 200)      # northbound keeps right, to the east
        k, = self.paint(stops=[[200, -2]]).strokes; self.assertLess(k.line.centroid.y, -4.9)      # not in the junction

    def test_halves_keep_a_line_each_along_their_own_edge(self):
        def halves(apart): return self.paint([Way(LineString(c), 4, 7.8, 2, True, 'A') for c in ([(0, -apart), (400, -apart)], [(400, apart), (0, apart)])]).strokes
        self.assertEqual({(k.paint, round(k.line.centroid.y, 2)) for k in halves(8)}, {(SINGLE, 4.65), (SINGLE, -4.65)})
        self.assertEqual([(k.paint, round(k.w, 1), round(k.line.centroid.y, 2)) for k in halves(4.4) if k.paint != SINGLE], [(FILL, 1.6, 0)])      # too narrow for a median
        self.assertEqual([k.paint for k in halves(3)], [YELLOW])

    def test_streets_are_painted_alike_however_the_work_is_shared_out(self):
        class Small(Markings):
            def groups(self, size=15): return super().groups(size)
        key = lambda m: sorted((k.paint, k.line.wkt) for k in m.strokes); args = {'crossings': [west('zebra')], 'stops': [[200, 12]], 'bikes': []}, None, self.WAYS; self.assertGreater(len(Small(*args).groups()), 1); self.assertEqual(key(Small(*args)), key(Markings(*args)))


class Extract(unittest.TestCase):
    def test_style_tells_unpainted_from_unknown(self):
        for tags, want in (({'crossing:markings': 'zebra'}, 'zebra'), ({'crossing:markings': 'yes'}, 'lines'), ({'crossing:markings': 'no', 'crossing': 'zebra'}, False), ({'crossing': 'unmarked'}, False), ({'crossing': 'traffic_signals'}, None), ({}, None)): self.assertEqual((type(style(tags)), style(tags)), (type(want), want), tags)

    def test_bike_lane_sides(self):
        for tags, want in (({'cycleway': 'lane'}, 'lr'), ({'cycleway': 'lane', 'oneway': 'yes'}, 'r'), ({'cycleway:left': 'track'}, 'l'), ({'cycleway:right': 'shared_lane'}, '')): self.assertEqual(bikes(tags), want)

    def test_each_crossing_is_kept_once(self):
        a, b = [[0, 0], [5, 0]], [[0, 9], [5, 9]]; points = {1: ([2, 0], 'zebra', True), 2: ([2, 9], 'lines', False), 3: ([2, 20], 'ladder', False), 4: ([2, 30], None, True)}
        self.assertEqual(settle([(a, [1], None, False), (b, [2], False, False)], points), [{'line': a, 'paint': 'zebra', 'signals': True}, {'at': [2, 20], 'paint': 'ladder', 'signals': False}])


if __name__ == '__main__': unittest.main()
