"""Run: .geo/venv-world/bin/python -m unittest discover -s cities/sfbayarea/tests/bake"""
import sys, unittest
from pathlib import Path
import numpy as np
from shapely.geometry import box
sys.path.insert(0, str(Path(__file__).resolve().parents[4] / 'tools' / 'bake'))
import parts


class Parts(unittest.TestCase):
    outline = box(0, 0, 40, 40)

    def test_covering_parts_replace_the_outline(self):
        ps = parts.read([(box(0, 0, 40, 20), {'building:part': 'yes', 'height': '30'}), (box(0, 20, 40, 38), {'building:part': 'yes', 'height': '200'})])
        self.assertEqual([p.top for p in parts.replacing(self.outline, ps)], [30, 200])

    def test_sparse_parts_leave_the_outline(self):
        ps = parts.read([(box(10, 10, 20, 20), {'building:part': 'yes', 'height': '90'})])
        self.assertEqual(parts.replacing(self.outline, ps), [])

    def test_a_neighbours_part_is_not_taken(self):
        ps = parts.read([(box(39, 0, 90, 40), {'building:part': 'yes', 'height': '90'})])
        self.assertEqual(parts.replacing(self.outline, ps), [])

    def test_parts_with_no_height_at_all_leave_the_outline(self):
        ps = parts.read([(self.outline, {'building:part': 'yes'}), (self.outline, {'building:part': 'yes', 'height': '10', 'min_height': '10'})])
        self.assertEqual(parts.replacing(self.outline, ps, 50), [])

    def test_the_part_without_a_height_is_the_one_that_reaches_the_top(self):
        ps = parts.read([(box(0, 0, 40, 20), {'building:part': 'yes', 'height': '78'}), (box(0, 20, 40, 40), {'building:part': 'yes'})])
        self.assertEqual([p.top for p in parts.replacing(self.outline, ps, 126)], [78, 126])

    def test_parts_that_stop_short_leave_the_outline(self):
        ps = parts.read([(self.outline, {'building:part': 'yes', 'height': '78'})])
        self.assertEqual(parts.replacing(self.outline, ps, 126), [])

    def test_raised_part_floats_and_ground_part_is_buried(self):
        up, down = parts.read([(self.outline, {'building:part': 'yes', 'height': '50', 'min_height': '20'}), (self.outline, {'building:part': 'yes', 'building:levels': '10'})])
        v, _ = parts.mesh(up, 5); self.assertEqual((v[:, 2].min(), v[:, 2].max()), (25, 55))
        v, _ = parts.mesh(down, 5); self.assertEqual((v[:, 2].min(), v[:, 2].max()), (5 - parts.BELOW, 35))

    def test_a_pyramid_mapped_as_steps_is_one_pyramid(self):
        ps = parts.read([(self.outline, {'building:part': 'yes', 'height': '60', 'min_height': '30', 'roof:height': '230', 'roof:shape': 'pyramidal'}), (box(10, 10, 30, 30), {'building:part': 'yes', 'height': '240'})])
        p, = parts.pyramid(ps, 260); v, _ = parts.mesh(p, 0)
        self.assertEqual((p.base, v[:, 2].max()), (0, 260)); self.assertEqual(len(np.unique(v[v[:, 2] > 31][:, 0])), 1)

    def test_pyramid_tapers_to_its_apex(self):
        p, = parts.read([(self.outline, {'building:part': 'yes', 'height': '260', 'roof:shape': 'pyramidal', 'roof:height': '250'})])
        v, _ = parts.mesh(p, 0); top = v[v[:, 2] > 259]
        self.assertTrue(len(top) and np.ptp(top[:, 0]) < 1e-6)


if __name__ == '__main__': unittest.main()
