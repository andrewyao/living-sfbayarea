"""Roads and sidewalks between mapped curbs, on made-up streets."""
import json, sys, unittest
from pathlib import Path
import numpy as np, shapely
from shapely.geometry import LineString, Point, box
CITY = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(CITY.parents[1] / 'tools' / 'bake'))
from curbs import Curbs, drawn, seat, split, surface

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


class Data(unittest.TestCase):
    def test_curbs_are_closed_shapes_beside_the_walks(self):
        c = json.loads((CITY / 'curbs.json').read_text()); walks = json.loads((CITY / 'walks.json').read_text()); self.assertGreater(len(c['blocks']), 150)
        near = shapely.union_all([LineString([(x, -z) for x, z in w['line']]).buffer(400) for w in walks])
        for r in c['blocks'] + c['islands']: self.assertGreaterEqual(len(r), 3); self.assertTrue(near.intersects(shapely.Polygon(r).buffer(0)))


if __name__ == '__main__': unittest.main()
