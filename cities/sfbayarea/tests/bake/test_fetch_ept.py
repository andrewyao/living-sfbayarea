"""Gridding of a point cloud: which echoes count as a roof, and where the ground under one comes from."""
import os, sys, unittest
from pathlib import Path
import numpy as np
os.environ['CITY'] = 'sfbayarea'
sys.path.insert(0, str(Path(__file__).resolve().parents[4] / 'tools' / 'bake'))
import fetch_ept as E

WIN = (0.0, 40.0, 40.0, 40.0)


def scene(points):
    x, n, z, cls, ret = (np.array(c, 'f8') for c in zip(*points))
    cr, hi, cg, sm, ct = E.grid(x, n, z, cls, ret, WIN)
    top = np.full(400, -np.inf); top[cr] = hi; tot = np.zeros(100); tot[cg] = sm; cnt = np.zeros(100, 'i8'); cnt[cg] = ct
    return E.above_ground(top.reshape(20, 20), tot.reshape(10, 10), cnt.reshape(10, 10))


def ground(z=50): return [(x + .5, n + .5, z, 2, 1) for x in range(0, 40, 2) for n in range(0, 40, 2) if not (12 <= x < 28 and 12 <= n < 28)]


class Gridding(unittest.TestCase):
    def test_roof_is_measured_from_the_ground_around_it(self):
        h, top = scene(ground() + [(20.5, 20.5, 62, 1, 1)])
        self.assertEqual(h[int((40 - 20.5) // 2), 10], 120)     # decimetres
        self.assertEqual(h[0, 0], 0); self.assertEqual((top[int((40 - 20.5) // 2), 10] - E.TOP_OFFSET) / 10, 62)

    def test_trees_and_noise_are_not_roofs(self):
        h, _ = scene(ground() + [(20.5, 20.5, 70, 1, 3), (16.5, 20.5, 90, 18, 1), (24.5, 20.5, 20, 7, 1)])
        self.assertTrue((h[6:14, 6:14] == E.EMPTY).all())


if __name__ == '__main__': unittest.main()
