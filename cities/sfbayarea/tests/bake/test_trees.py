"""Trees from a survey tile and a photograph: both must agree, and each crown is one tree."""
import os, sys, tempfile, unittest
from pathlib import Path
import numpy as np
os.environ['CITY'] = 'sfbayarea'
sys.path.insert(0, str(Path(__file__).resolve().parents[4] / 'tools' / 'bake'))
import roofs, trees

N, E = np.mgrid[999.5:0:-1, .5:1000]      # metres north and east of each cell


def tile(things, green):
    """things: (east, north, radius, height, split echoes?) domes on flat ground at 10 m; green: (east, north, radius) discs."""
    top = {'roof': np.zeros((1000, 1000)), 'canopy': np.zeros((1000, 1000))}; leaf = np.zeros((1000, 1000), 'u1'); n = np.zeros((1000, 1000), 'u1')
    for e, q, r, h, split in things:
        d = np.hypot(E - e, N - q); on = d < r; top['canopy' if split else 'roof'][on] = (1000 + (10 + h * (1 - .4 * (d / r) ** 2)) * 10)[on]; n[on] = 4; leaf[on] = 4 if split else 0
    px = np.full((500, 500, 4), 90, 'u1')
    for e, q, r in green: px[np.hypot(E[::2, ::2] - e, N[::2, ::2] - q) < r, 3] = 180
    d = tempfile.mkdtemp(); os.makedirs(d + '/l'); os.makedirs(d + '/p')
    np.savez(d + '/l/0_0.npz', **{k: v.astype('u2') for k, v in top.items()}, n=n, leaf=leaf, ground=np.full((250, 250), 1100, 'u2')); np.savez(d + '/p/0_0.npz', rgbn=px)
    return trees.canopy(roofs.Survey(d + '/l'), roofs.Colours(d + '/p'), 0, 0)


class Trees(unittest.TestCase):
    def found(s, *a, kill=np.zeros((1000, 1000), bool), cap=5200): h, leafy, _ = tile(*a); return trees.tops(h, leafy, kill, cap)

    def test_each_crown_is_one_tree_in_its_place(self):
        t = self.found([(200, 300, 4, 9, True), (600, 700, 7, 25, True)], [(200, 300, 6), (600, 700, 9)]); t = t[t[:, 0].argsort()]
        self.assertEqual(len(t), 2); np.testing.assert_allclose(t[:, :2], [[200, 300], [600, 700]], atol=1.5); np.testing.assert_allclose(t[:, 2], [9, 25], atol=.5)

    def test_needs_split_echoes_and_green(self):
        self.assertEqual(len(self.found([(200, 300, 5, 9, False), (600, 700, 5, 9, True)], [(200, 300, 7)])), 0)

    def test_none_on_a_building_and_no_more_than_the_cap(self):
        kill = np.zeros((1000, 1000), bool); kill[690:710, 190:210] = True
        self.assertEqual(len(self.found([(200, 300, 5, 9, True)], [(200, 300, 7)], kill=kill)), 0)
        self.assertEqual(len(self.found([(100 * k, 500, 4, 9, True) for k in range(1, 9)], [(100 * k, 500, 6) for k in range(1, 9)], cap=5)), 5)

    def test_no_survey_leaves_it_to_the_map(self): self.assertIsNone(trees.canopy(roofs.Survey('/nowhere'), None, 0, 0))


if __name__ == '__main__': unittest.main()
