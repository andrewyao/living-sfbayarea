import os, sys, unittest
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(__file__), *['..'] * 4, 'tools', 'bake'))
from photo import PX, join, quarter


def tile(*rgb): return np.full((PX, PX, 4), (*rgb, 9), 'u1')


class Photo(unittest.TestCase):
    def test_north_is_up_and_east_is_right(self):
        tiles = {(-4, 0): tile(10, 0, 0), (-1, 3): tile(0, 20, 0)}; a = join(lambda x, y: tiles.get((x, y)), -1, 0)
        self.assertEqual(a[-1, 0].tolist(), [10, 0, 0, 255]); self.assertEqual(a[0, -1].tolist(), [0, 20, 0, 255])

    def test_ground_with_no_photograph_is_transparent_and_does_not_darken_its_neighbours(self):
        t = tile(100, 100, 100); t[:, 2:4] = 0; a = join(lambda x, y: t if (x, y) == (0, 0) else None, 0, 0); b = quarter(a)
        self.assertEqual(a[-1, 2, 3], 0); self.assertEqual(b[-1, 0].tolist(), [100, 100, 100, 255]); self.assertEqual(b[0, 0, 3], 0)


if __name__ == '__main__': unittest.main()
