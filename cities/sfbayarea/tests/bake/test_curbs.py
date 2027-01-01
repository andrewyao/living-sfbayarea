"""Roads and sidewalks between mapped curbs, on made-up streets."""
import importlib.util, sys, unittest
from pathlib import Path
import numpy as np, shapely
from shapely.geometry import LineString, Point, box
CITY = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(CITY.parents[1] / 'tools' / 'bake'))
from curbs import Curbs, drawn, seat, split, surface
spec = importlib.util.spec_from_file_location('fetched', CITY / 'curbs.py'); fetched = importlib.util.module_from_spec(spec); spec.loader.exec_module(fetched)      # not the bake's own curbs.py

corners = lambda b: list(b.exterior.coords[:-1])
STREET = LineString([(0, 0), (400, 0)]); BLOCKS = [corners(box(-20, 8, 420, 80)), corners(box(-20, -80, 420, -8))]


class Zone(unittest.TestCase):
    def test_road_runs_curb_to_curb_with_the_sidewalk_inside(self):
        c = Curbs(BLOCKS, [], [[(0, 0), (400, 0)]], [STREET])
        self.assertTrue(c.road.contains(Point(200, 7.5))); self.assertFalse(c.road.contains(Point(200, 8.5)))
        self.assertTrue(c.walk.contains(Point(200, 9))); self.assertFalse(c.walk.contains(Point(200, 14)))
        self.assertAlmostEqual(c.road.intersection(c.walk).area, 0, places=6)

    def test_nothing_is_claimed_where_a_curb_is_missing(self):
        c = Curbs([BLOCKS[0], corners(box(-20, -80, 150, -8))], [], [[(0, 0), (400, 0)]], [STREET])
        self.assertTrue(c.zone.contains(Point(60, 0))); self.assertFalse(c.zone.contains(Point(300, 0)))

    def test_a_street_rebuilt_through_an_old_block_is_left_alone(self):
        c = Curbs(BLOCKS, [], [[(0, 0), (400, 0)]], [STREET, LineString([(200, 0), (200, 70)])])
        self.assertFalse(c.zone.contains(Point(200, 20))); self.assertTrue(c.zone.contains(Point(60, 0)))

    def test_an_island_in_a_lane_has_gone_and_one_beside_it_stays(self):
        c = Curbs(BLOCKS, [corners(box(100, -1, 120, 1)), corners(box(250, 3, 270, 5))], [[(0, 0), (400, 0)]], [STREET])
        self.assertFalse(c.islands.contains(Point(110, 0))); self.assertTrue(c.islands.contains(Point(260, 4)))

    def test_a_crown_over_the_road_has_its_trunk_behind_the_curb(self):
        c = Curbs(BLOCKS, [], [[(0, 0), (400, 0)]], [STREET]); at = c.plant([(100, 6), (100, 9), (100, 0), (100, 500)])
        np.testing.assert_allclose(at, [(100, 8.6), (100, 9), (100, 0), (100, 500)], atol=1e-6)


class Drawn(unittest.TestCase):
    """The first 200 m of the street has no mapped curb: a footpath runs along its north side, and a side street leaves it to the south."""
    def setUp(s):
        side, drive = LineString([(100, 0), (100, -80)]), LineString([(50, 0), (50, 60)]); near = [(STREET, 7.8, 4), (side, 7.8, 5), (drive, 4, 6)]; blocks = [corners(box(200, 8, 420, 80)), corners(box(200, -80, 420, -8))]
        own = drawn(STREET, 0, 200, 5.5, near, [LineString([(0, 7), (200, 7)]), LineString([(150, -30), (150, 30)])]); s.old = Curbs(blocks, [], [[(0, 0), (400, 0)]], [STREET, side]); s.c = Curbs(blocks, [], [[(0, 0), (400, 0)]], [STREET, side], [own])

    def test_road_has_both_its_halves(s):
        for y in (-5, 0, 5): s.assertFalse(s.old.road.contains(Point(130, y))); s.assertTrue(s.c.road.contains(Point(130, y)), y)
        s.assertFalse(s.c.road.contains(Point(130, 6))); s.assertFalse(s.c.road.contains(Point(130, -6)))

    def test_sidewalk_is_only_where_a_path_runs_beside_the_road(s):
        s.assertTrue(s.c.walk.contains(Point(130, 7.5))); s.assertTrue(s.c.walk.contains(Point(130, -5.7))); s.assertFalse(s.c.walk.contains(Point(130, -7))); s.assertFalse(s.c.walk.contains(Point(150, -7)))

    def test_side_streets_and_drives_stay_open(s):
        for p in (Point(100, -20), Point(50, 7)): s.assertTrue(s.c.road.contains(p)); s.assertFalse(s.c.walk.intersects(p))

    def test_mapped_curbs_are_kept(s):
        far = box(260, -80, 420, 80); s.assertLess(s.c.road.symmetric_difference(s.old.road).intersection(far).area, 1e-6); s.assertLess(s.c.walk.symmetric_difference(s.old.walk).intersection(far).area, 1e-6); s.assertAlmostEqual(s.c.road.intersection(s.c.walk).area, 0, places=6); s.assertFalse(s.c.drawn.contains(Point(300, 0)))

    def test_no_scrap_of_road_lies_on_the_grass(s): s.assertTrue(all(p.intersects(STREET) for p in shapely.get_parts(s.c.road)))


class Ground(unittest.TestCase):
    def setUp(s): s.H = np.random.default_rng(3).uniform(0, 12, (6, 6)); s.z = surface(s.H, 0, 0, 31.25)

    def test_height_is_flat_across_each_drawn_triangle(self):
        cells = np.array([box(i * 31.25, j * 31.25, (i + 1) * 31.25, (j + 1) * 31.25) for i in range(4) for j in range(4)])
        for t in split(cells):
            p = shapely.get_coordinates(t)[:3]; m = p.mean(0); q = p * .98 + m * .02
            self.assertAlmostEqual(float(self.z(*m)), float(self.z(q[:, 0], q[:, 1]).mean()), places=6)

    def test_no_ground_shows_through_a_road(self):
        x = np.arange(5, 140, 4.); l = np.column_stack([x, 40 + x * .3]); r = l - [0, 9]; zl, zr = seat(l, r, self.z)
        for t in np.linspace(0, 1, 9): self.assertLess(float((self.z(*(l * (1 - t) + r * t).T) - (zl * (1 - t) + zr * t)).max()), .12)


class City(unittest.TestCase):
    def test_ground_behind_the_strip_along_a_park_is_no_road(self):
        c = Curbs([BLOCKS[0], corners(box(-20, -11, 420, -8))], [], [[(0, 0), (400, 0)]], [STREET]); self.assertTrue(c.road.contains(Point(200, -7.5))); self.assertFalse(c.road.intersects(box(20, -26, 380, -11.5)))

    def test_a_dead_end_stops_where_the_street_does(self):
        end = LineString([(0, 0), (200, 0)]); c = Curbs([corners(box(-20, 8, 200, 80)), corners(box(-20, -80, 200, -8))], [], [end], [end]); self.assertTrue(c.road.contains(Point(198, 5))); self.assertFalse(c.road.intersects(box(202, -30, 240, 30)))
        bulb = Curbs([corners(box(-20, -80, 300, 80).difference(box(-20, -8, 190, 8)).difference(Point(200, 0).buffer(14)))], [], [end], [end]); self.assertTrue(bulb.road.contains(Point(210, 0)))

    def test_a_short_gap_in_a_curb_is_closed_straight_and_a_side_street_stays_open(self):
        south = [corners(box(-20, -80, 180, -8)), corners(box(210, -80, 420, -8))]; c = Curbs([BLOCKS[0], *south], [], [STREET], [STREET]); self.assertTrue(c.road.contains(Point(195, -7.5))); self.assertFalse(c.road.contains(Point(195, -12)))
        side = LineString([(195, 0), (195, -70)]); c = Curbs([BLOCKS[0], *south], [], [STREET], [STREET, side]); self.assertTrue(c.road.contains(Point(195, -12)))

    def test_squares_together_are_the_same_as_all_at_once(self):
        cross = LineString([(97, -75), (97, 75)]); blocks = [corners(b) for b in (box(-20, 8, 90, 80), box(104, 8, 420, 80), box(-20, -80, 90, -8), box(104, -80, 420, -8))]; streets = [STREET, cross]
        one = Curbs(blocks, [corners(box(250, 3, 270, 5))], streets, streets); many = Curbs.whole(blocks, [corners(box(250, 3, 270, 5))], streets, size=100); self.assertGreater(len(many.squares), 4)
        for k in ('zone', 'road', 'walk', 'islands'): self.assertLess(getattr(one, k).symmetric_difference(getattr(many, k)).area, 3, k)      # of some 48,000: squares are cut on a grid of a centimetre
        for k in ('road', 'walk'): self.assertLess(getattr(many.near(box(60, -40, 240, 40)), k).symmetric_difference(getattr(one, k).intersection(box(60, -40, 240, 40))).area, 1, k)


class Fetched(unittest.TestCase):
    """cities/sfbayarea/curbs.py: lines from the city made into closed blocks."""
    def test_open_lines_join_end_to_end_whichever_way_they_run(self):
        a, b, c = [(0, 0), (50, 0)], [(50, 40), (50.5, 0.2)], [(50, 40.4), (0, 40)]; line, = fetched.join([a, b, c]); self.assertEqual({tuple(line[0]), tuple(line[-1])}, {(0, 0), (0, 40)}); self.assertEqual(len(line), 6)
        self.assertEqual(len(fetched.join([a, [(60, 0), (90, 0)]])), 2)

    def test_an_end_joins_its_nearest_and_only_once(self): self.assertEqual(sorted(len(l) for l in fetched.join([[(0, 0), (10, 0)], [(10.2, 0), (20, 0)], [(11, 0), (11, 9)]])), [2, 4])

    def test_lines_that_run_in_a_ring_are_kept(self): self.assertEqual([len(l) for l in fetched.join([[(0, 0), (9, 0)], [(9, 0), (9, 9)], [(9, 9), (0, 0)]])], [6])


if __name__ == '__main__': unittest.main()
