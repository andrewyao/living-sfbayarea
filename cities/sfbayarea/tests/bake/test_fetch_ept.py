"""Gridding of a point cloud: which echoes count as hard or as leaves, and where the ground under a roof comes from."""
import os, sys, unittest
from pathlib import Path
import numpy as np
os.environ['CITY'] = 'sfbayarea'
sys.path.insert(0, str(Path(__file__).resolve().parents[4] / 'tools' / 'bake'))
import fetch_ept as E


def scene(points):
    g = E.Grid(0, 40, 40, 40); g.add(*(np.array(c, 'f8') for c in zip(*points))); return g.layers()


def ground(z=50): return [(x + .5, n + .5, z, 2, 1) for x in range(0, 40, 2) for n in range(0, 40, 2) if not (12 <= x < 28 and 12 <= n < 28)]


ROW, COL = 19, 20       # the cell of a point at (20.5, 20.5)
def metres(v): return (int(v) - E.TOP_OFFSET) / 10


class Gridding(unittest.TestCase):
    def test_single_echo_is_a_roof_and_the_ground_reaches_under_it(self):
        s = scene(ground() + [(20.5, 20.5, 62, 1, 1)])
        self.assertEqual(metres(s['roof'][ROW, COL]), 62); self.assertEqual(s['canopy'][ROW, COL], 0); self.assertAlmostEqual(metres(s['ground'][ROW // 4, COL // 4]), 50, delta=.1)

    def test_split_echo_is_leaves(self):
        s = scene(ground() + [(20.5, 20.5, 70, 1, 3)])
        self.assertEqual(s['roof'][ROW, COL], 0); self.assertEqual(metres(s['canopy'][ROW, COL]), 70); self.assertEqual(s['leaf'][ROW, COL], 1)

    def test_a_label_outranks_the_echoes(self):
        s = scene(ground() + [(20.5, 20.5, 60, E.BUILDING, 3), (24.5, 20.5, 60, 5, 1)])
        self.assertEqual(metres(s['roof'][ROW, COL]), 60); self.assertEqual(metres(s['canopy'][ROW, COL + 4]), 60)

    def test_noise_is_nothing(self):
        s = scene(ground() + [(16.5, 20.5, 90, 18, 1), (24.5, 20.5, 20, 7, 1)])
        self.assertFalse(s['roof'].any() or s['canopy'].any())


if __name__ == '__main__': unittest.main()
