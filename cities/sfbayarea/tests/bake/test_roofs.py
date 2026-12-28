"""Roof forms from synthetic 1 m height grids."""
import sys, tempfile, unittest
from pathlib import Path
import numpy as np
from shapely.geometry import box
sys.path.insert(0, str(Path(__file__).resolve().parents[4] / 'tools' / 'bake'))
from roofs import built_since, Colours, Flat, Gable, Steps, albedo, shape_of, plant


def roof(w, d, f, noise=.1):
    """The form of a w x d building whose height at (x, n) is f."""
    c, r = np.meshgrid(np.arange(w), np.arange(d)); xy = lambda r, k: (np.asarray(k) + .5, d - np.asarray(r) - .5)
    x, n = xy(r, c); z = f(x, n) + np.random.default_rng(1).normal(0, noise, x.shape)
    long = np.array([1., 0]) if w >= d else np.array([0, 1.])
    return shape_of(z, np.ones(z.shape, bool), xy, box(0, 0, w, d), (np.array([w / 2, d / 2]), long, max(w, d), min(w, d)))


class Roofs(unittest.TestCase):
    def test_flat(self):
        f = roof(8, 18, lambda x, n: 9 + 0 * x); self.assertIsInstance(f, Flat); self.assertAlmostEqual(f.h, 9, delta=.2)

    def test_a_stair_house_does_not_raise_a_flat_roof(self):
        f = roof(16, 24, lambda x, n: np.where((x < 4) & (n < 6), 12, 9)); self.assertIsInstance(f, Flat); self.assertAlmostEqual(f.h, 9, delta=.2)

    def test_gable_along_and_across(self):
        f = roof(20, 12, lambda x, n: 9 - .5 * abs(n - 6)); self.assertIsInstance(f, Gable); self.assertFalse(f.across)
        self.assertAlmostEqual(f.h, 9, delta=.4); self.assertAlmostEqual(f.rise, 3, delta=.6)
        self.assertTrue(roof(20, 12, lambda x, n: 9 - .4 * abs(x - 10)).across)

    def test_hip(self):
        f = roof(24, 14, lambda x, n: 6 + .5 * np.minimum(np.minimum(x, 24 - x), np.minimum(n, 14 - n))); self.assertIsInstance(f, Gable); self.assertTrue(f.hip); self.assertAlmostEqual(f.h, 9.5, delta=.5)

    def test_an_l_shaped_house_with_two_ridges_is_pitched(self):
        f = roof(20, 20, lambda x, n: np.where((x < 9) | (n < 9), 8 - .5 * np.minimum(np.where(x < 9, abs(x - 4.5), 99), np.where(n < 9, abs(n - 4.5), 99)), np.nan)); self.assertIsInstance(f, Gable); self.assertAlmostEqual(f.h, 8, delta=.5)

    def test_a_low_porch_does_not_steepen_the_roof(self):
        f = roof(20, 12, lambda x, n: np.where(x < 3, 3, 9 - .5 * abs(n - 6))); self.assertIsInstance(f, Gable); self.assertAlmostEqual(f.rise, 3, delta=.6)

    def test_a_tree_over_the_roof_does_not_raise_it(self):
        rough = np.random.default_rng(2).uniform(12, 18, (12, 20))
        f = roof(20, 12, lambda x, n: np.where(x > 14, rough, 7 - .4 * abs(n - 6))); self.assertIsInstance(f, Gable); self.assertAlmostEqual(f.h, 7, delta=.5)

    def test_a_narrow_row_house_gable_is_found(self):
        f = roof(7, 16, lambda x, n: 9 - .6 * abs(x - 3.5)); self.assertIsInstance(f, Gable); self.assertFalse(f.across); self.assertFalse(f.hip)

    def test_tower_on_a_podium(self):
        f = roof(60, 40, lambda x, n: np.where(x < 24, 80, 15)); self.assertIsInstance(f, Steps); self.assertAlmostEqual(f.h, 15, delta=.3)
        (block, lo, hi), = f.blocks; self.assertAlmostEqual(hi, 80, delta=.3); self.assertAlmostEqual(block.area, 24 * 40, delta=100)

    def test_a_tower_too_small_to_be_a_level_leaves_a_real_height(self):
        # the best allowed cut then falls among cells of one equal height, where the level below it would be empty
        f = roof(60, 60, lambda x, n: np.where((x < 16) & (n < 12), 40., 5.), noise=0); self.assertIsInstance(f, Flat); self.assertEqual(f.h, 5)

    def test_colour_ignores_shadow_and_keeps_hue(self):
        r, g, b = albedo(np.array([[180, 90, 80]] * 12 + [[20, 20, 25]] * 6), .25); self.assertGreater(r, 2 * g); self.assertGreater(r, 100)
        self.assertEqual(albedo(np.zeros((0, 3)), .25), Colours.NONE)

    def test_branches_do_not_colour_a_roof(self):
        px = np.zeros((500, 500, 4), 'u1'); px[...] = 150, 90, 80, 150; px[:, 5:10] = 40, 110, 40, 200; d = tempfile.mkdtemp(); np.savez(d + '/0_0.npz', rgbn=px)
        r, g, b = Colours(d).of(box(0, 480, 20, 500), 8); self.assertGreater(r, 1.5 * g)
        self.assertEqual(Colours(d).of(box(12, 480, 18, 500), 8), Colours.NONE)       # nothing but branches

    def test_a_tower_newer_than_the_survey_keeps_the_maps_height(self):
        self.assertTrue(built_since(120, 10, 2021)); self.assertFalse(built_since(120, 10, 2023))       # 1900 Broadway, Oakland
        self.assertFalse(built_since(33, 10, 2021)); self.assertFalse(built_since(100, 30.5, 2021)); self.assertFalse(built_since(None, 10, 2021))       # feet as metres

    def test_empty_lot_has_no_form(self): self.assertIsNone(roof(20, 20, lambda x, n: 0 * x))


class Plant(unittest.TestCase):
    U = np.array([1.0, 0.0])
    @staticmethod
    def xy(r, k): return np.asarray(k) + .5, 40 - (np.asarray(r) + .5)
    def find(self, d): return plant(d, self.U, self.xy)
    def test_a_lift_room_is_found_where_it_stands_despite_missed_cells(self):
        d = np.zeros((40, 40)); d[10:16, 20:30] = 4.0; d[::3, ::4] = np.nan; got = self.find(d); self.assertEqual(len(got), 1)
        (box, h), = got; self.assertAlmostEqual(h, 4.0); self.assertEqual([round(v) for v in box.bounds], [20, 24, 30, 30])
    def test_a_parapet_and_a_tower_next_door_are_not_plant(self):
        d = np.zeros((40, 40)); d[:2] = d[-2:] = 1.5; d[:, :2] = d[:, -2:] = 1.5; self.assertEqual(self.find(d), [])
        d = np.zeros((40, 40)); d[:, 30:] = 40.0; self.assertEqual(self.find(d), [])
    def test_an_l_shape_becomes_two_boxes_not_one_that_covers_bare_roof(self):
        d = np.zeros((40, 40)); d[5:25, 5:11] = 3.0; d[19:25, 5:30] = 3.0; got = self.find(d); self.assertEqual(len(got), 2)
        self.assertLess(sum(b.area for b, _ in got), 1.15 * (d > 0).sum())


if __name__ == '__main__': unittest.main()
