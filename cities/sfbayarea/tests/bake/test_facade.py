"""Walls marked for the shader, and the shapes houses carry."""
import sys, unittest
from pathlib import Path
import numpy as np, shapely
from shapely.geometry import LineString, box
sys.path.insert(0, str(Path(__file__).resolve().parents[4] / 'tools' / 'bake'))
import facade
from facade import FRONT, LONG, Shapes, Street

HOUSE = np.array([[0, 0], [8, 0], [8, 20], [0, 20.]])           # counterclockwise, its short south side to the street
ROAD = Street([LineString([(-50, -9), (50, -9)])])


def marked(v, idx, front=None):
    """{(wall's start, width in metres, faces the street)} of every marked wall, checking both triangles end on the marked corner."""
    T, code = facade.walls(v, idx, front); T = T.reshape(-1, 3); out = set()
    for k in np.flatnonzero((code & 127) > 1):
        assert (T[:, 2] == k).sum() >= 2, 'a wall whose triangles do not end on its corner'
        out.add((tuple(np.round(v[k, :2], 1).tolist()), (int(code[k]) & 127) / 2, bool(code[k] & FRONT)))
    return out


class Walls(unittest.TestCase):
    def test_every_wall_has_its_width_and_one_faces_the_street(self):
        v, i = facade.gable(HOUSE, 0, 6, 8, 0, [.4] * 4); got = marked(v, i, ROAD.front(HOUSE)[:2])
        self.assertEqual(got, {((0, 0), 8, True), ((8, 0), 20, False), ((8, 20), 8, False), ((0, 20), 20, False)})

    def test_any_order_of_corners_is_turned_to_end_on_the_mark(self):
        v = np.array([[0, 0, 0], [5, 0, 0], [5, 0, 3], [0, 0, 3.]]); self.assertEqual(marked(v, [2, 0, 1, 3, 0, 2]), {((5, 0), 5, False)})

    def test_the_end_of_a_pitched_roof_has_a_window_only_where_there_is_room(self):
        for ridge, want in ((8, facade.ATTIC), (7, facade.GABLE)):
            v, i = facade.gable(HOUSE[[1, 2, 3, 0]], 0, 6, ridge, 0, [.4] * 4); _, code = facade.walls(v, i); self.assertEqual(code[-2:].tolist(), [want] * 2); self.assertEqual(code[8:14].max(), 0)
        v, i = facade.gable(HOUSE[[1, 2, 3, 0]], 0, 6, 8, .3, [.4] * 4); self.assertNotIn(facade.ATTIC, facade.walls(v, i)[1])

    def test_a_very_long_wall_and_a_sloping_one(self):
        v = np.array([[0, 0, 0], [90, 0, 0], [90, 0, 3], [0, 0, 3.]]); self.assertEqual(facade.walls(v, [0, 1, 3, 1, 2, 3])[1].max(), LONG)
        v[2, 2] = 6; self.assertEqual(facade.walls(v, [0, 1, 3, 1, 2, 3])[1].max(), 0)

    def test_a_wall_against_a_neighbour_is_never_the_front(self):
        self.assertTrue(np.allclose(ROAD.front(HOUSE)[2], [0, -1]))
        self.assertIsNone(ROAD.front(HOUSE, shapely.STRtree([box(-5, -6, 12, -.05)])))
        self.assertIsNone(Street([LineString([(-50, -300), (50, -300)])]).front(HOUSE))


class Forms(unittest.TestCase):
    def test_eaves_overhang_where_there_is_room_and_never_rise_above_the_ridge(self):
        v, _ = facade.gable(HOUSE[[1, 2, 3, 0]], 0, 6, 8, 0, [.4, .4, 0, .4]); self.assertAlmostEqual(v[:, 0].max(), 8.4); self.assertAlmostEqual(v[:, 0].min(), 0); self.assertAlmostEqual(v[:, 2].max(), 8.03)

    def test_a_parapet_keeps_the_outline_and_the_roof_height(self):
        v, i = facade.rimmed(HOUSE, 0, 9, .35); self.assertEqual(shapely.MultiPoint(v[:, :2]).envelope.bounds, (0, 0, 8, 20)); self.assertAlmostEqual(v[:, 2].max(), 9.35); self.assertEqual(sorted(set(np.round(v[8:, 2], 2))), [9]); self.assertEqual(len(marked(v, i)), 4)
        self.assertIsNone(facade.rimmed([[0, 0], [8, 0], [8, .4], [0, .4]], 0, 9, .35))

    def test_a_bay_stands_out_over_the_street_within_its_wall(self):
        for side in (0, 1):
            v, i = facade.bay(ROAD.front(HOUSE), side, 3, 9); self.assertGreaterEqual(v[:, 0].min(), 0); self.assertLessEqual(v[:, 0].max(), 8); self.assertAlmostEqual(v[:, 1].min(), -.85); self.assertEqual(len(marked(v, i)), 3)

    def test_settings(self):
        self.assertEqual(Shapes.read(None), Shapes()); self.assertEqual(Shapes.read({'eaves': .4, 'bays': ['Mission']}).bays, {'Mission'})
        for bad in ({'eaves': 5}, {'bay': []}, {'bays': 'Mission'}):
            with self.assertRaises(SystemExit): Shapes.read(bad)


if __name__ == '__main__': unittest.main()
