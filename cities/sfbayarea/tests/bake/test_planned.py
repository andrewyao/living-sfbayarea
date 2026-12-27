"""The city to come: the draft importer's filters, the massing rules, and the mesh they are baked into. No network.
  .geo/venv-world/bin/python -m unittest discover -s cities/sfbayarea/tests/bake"""
import gzip, json, os, re, struct, sys, unittest
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import Polygon, box, shape

ROOT = Path(__file__).resolve().parents[4]; CITY = ROOT / 'cities' / 'sfbayarea'
for p in (CITY / 'bake', CITY / 'planned', ROOT / 'tools' / 'bake'):
    if str(p) not in sys.path: sys.path.insert(0, str(p))
os.environ.setdefault('CITY', 'sfbayarea')

import draft  # noqa: E402
import planned  # noqa: E402
from future_mesh import build  # noqa: E402

FT = 0.3048
load = lambda rel: json.loads((CITY / 'planned' / rel).read_text())


def decode(body):
    raw = gzip.decompress(body); magic, nv, ni = struct.unpack_from('<4sII', raw)
    P = np.frombuffer(raw, '<f4', nv * 3, 12).reshape(-1, 3); I = np.frombuffer(raw, '<u4', ni, 12 + nv * 12); S = np.frombuffer(raw, '<f4', nv, 12 + nv * 12 + ni * 4)
    return magic, P, I, S


def roof_area(P, I, top):
    """The area of the triangles lying flat at a height, from the mesh as the engine reads it (y up)."""
    t = P[I.reshape(-1, 3)]; flat = np.all(np.abs(t[:, :, 1] - top) < 1e-3, axis=1)
    a, b, c = t[flat, 0], t[flat, 1], t[flat, 2]
    return float(np.abs(np.cross(b - a, c - a)[:, 1]).sum() / 2)


class Mesh(unittest.TestCase):
    def shape(self, tiers, status=0, ground=5.0):
        return {'name': 'x', 'status': status, 'ground': ground, 'tiers': tiers, 'record': ['x', 'Approved', None, None, None, None]}

    def test_lengths_indices_and_boxes(self):
        body, models = build([self.shape([(box(0, 0, 20, 30), 0, 10)]), self.shape([(box(100, 100, 110, 140), 0, 50)], status=2)])
        magic, P, I, S = decode(body)
        self.assertEqual(magic, b'LBF2'); self.assertEqual(len(I) % 3, 0); self.assertLess(int(I.max()), len(P))
        self.assertEqual(sorted(set(S.tolist())), [0.0, 2.0])
        self.assertEqual(models[0]['b'], [0.0, -30.0, 20.0, 0.0, 5.0, 15.0])
        self.assertEqual(models[1]['b'], [100.0, -140.0, 110.0, -100.0, 5.0, 55.0])
        self.assertEqual(sum(m['i'][1] for m in models), len(I))

    def test_courtyard_keeps_its_hole(self):
        court = Polygon([(0, 0), (40, 0), (40, 40), (0, 40)], [[(10, 10), (30, 10), (30, 30), (10, 30)]])
        _, P, I, _ = decode(build([self.shape([(court, 0, 12)], ground=0)])[0])
        self.assertAlmostEqual(roof_area(P, I, 12), court.area, places=3)

    def test_several_parts_and_two_towers(self):
        towers = shapely.MultiPolygon([box(0, 0, 10, 10), box(30, 0, 40, 10)])
        _, P, I, _ = decode(build([self.shape([(box(-5, -5, 45, 15), 0, 20), (towers, 20, 90)], ground=0)])[0])
        self.assertAlmostEqual(roof_area(P, I, 90), 200, places=3)

    def test_rejects_inverted_or_invalid_tiers(self):
        with self.assertRaises(ValueError): build([self.shape([(box(0, 0, 10, 10), 20, 10)])])
        bow = Polygon([(0, 0), (10, 10), (10, 0), (0, 10)])
        with self.assertRaises(ValueError): build([self.shape([(bow, 0, 10)])])


class Draft(unittest.TestCase):
    def test_every_status_and_an_unknown_one(self):
        cases = {'Construction': 'construction', 'PL Approved': 'approved', 'BP Approved': 'approved', 'BP Issued': 'approved', 'BP BP Issued': 'approved', 'PL Filed': 'proposed'}
        for city, ours in cases.items(): self.assertEqual(draft.status_of({'current_status': city}), ours)
        self.assertEqual(draft.status_of({'current_status': 'BP Filed', 'has_approved_entitlement': True}), 'approved')
        self.assertEqual(draft.status_of({'current_status': 'BP Filed', 'has_approved_entitlement': False}), 'proposed')
        self.assertIsNone(draft.status_of({'current_status': 'PL Withdrawn'}))

    def test_filters(self):
        self.assertEqual(draft.keep({'proposed_units': '5', 'non_residential_total_gsf': '1000'}), 'small')
        self.assertIsNone(draft.keep({'proposed_units': '5', 'non_residential_total_gsf': '40000'}))
        self.assertEqual(draft.keep({'proposed_units': '120', 'description_planning': 'Conversion of office floors to 120 dwelling units'}), 'not a new building')
        self.assertIsNone(draft.keep({'proposed_units': '120', 'description_planning': 'Demolition of a garage and construction of a new 12-story building, with an accessory dwelling unit'}))

    def test_never_fetches_or_keeps_contacts(self):
        self.assertFalse(set(draft.FIELDS) & set(draft.PRIVATE))
        out, _, _ = draft.draft([{'current_status': 'PL Filed', 'proposed_units': '50', 'contact': 'A Person', 'contactph': '415-555-0100', 'planner': 'B Person'}], {})
        self.assertFalse(set(out[0]) & set(draft.PRIVATE)); self.assertNotIn('555', json.dumps(out))

    def test_heights_are_shown_for_a_person_not_taken(self):
        text = 'Demolish an existing seven-story building and construct a new 27-story, 274-foot tall building. Retail at grade.'
        s = draft.height_sentences(text)
        self.assertTrue(any('274-foot' in t for t in s)); self.assertTrue(any('seven-story' in t for t in s))
        out, _, _ = draft.draft([{'current_status': 'PL Filed', 'proposed_units': '50', 'description_planning': text, 'height_district': '160-F'}], {})
        self.assertNotIn('heightFt', out[0])


class Massing(unittest.TestCase):
    def test_height_district_is_never_a_height(self):
        p = {'heightFt': None, 'stories': None, 'heightFrom': 'none', 'heightDistrict': '130-CS', 'height_district': '130-CS'}
        self.assertEqual(planned.height(p), (None, 'none'))
        self.assertEqual(planned.height({'heightFrom': 'stories', 'stories': 9}), (99.0, 'stories'))
        self.assertEqual(planned.height({'heightFrom': 'published', 'heightFt': 274, 'stories': 27}), (274.0, 'published'))

    def test_unchecked_entries_stay_off_the_map(self):
        e = [{'id': 'a', 'checked': None}, {'id': 'b', 'checked': '2026-12-30'}]
        self.assertEqual([x['id'] for x in planned.chosen(e)], ['b'])
        self.assertEqual(len(planned.chosen(e, everything=True)), 2)

    def test_simple_shapes(self):
        site = box(0, 0, 60, 45)
        tiers, basis = planned.tiers_for({'id': 't', 'shapeFrom': 'parcel', 'heightFrom': 'published', 'heightFt': 400}, site, load)
        self.assertEqual(basis, 'parcel'); self.assertEqual(len(tiers), 2)
        self.assertAlmostEqual(tiers[0][2], 65 * FT); self.assertAlmostEqual(tiers[1][2], 400 * FT)
        self.assertLessEqual(tiers[1][0].area, 11000 * FT * FT + 1e-6); self.assertTrue(tiers[1][0].within(site))
        low, _ = planned.tiers_for({'id': 'l', 'shapeFrom': 'parcel', 'heightFrom': 'stories', 'stories': 6}, site, load)
        self.assertEqual(len(low), 1)
        only, basis = planned.tiers_for({'id': 's', 'shapeFrom': 'parcel', 'heightFrom': 'none'}, site, load)
        self.assertEqual(basis, 'site'); self.assertEqual(only[0][2], 1.0)

    def test_plans_need_their_geometry(self):
        with self.assertRaises(SystemExit): planned.tiers_for({'id': 'x', 'shapeFrom': 'plans', 'geometry': None}, box(0, 0, 1, 1), load)
        bad = {'features': [{'properties': {'bottomFt': 20, 'topFt': 10}, 'geometry': box(0, 0, 1, 1).__geo_interface__}]}
        with self.assertRaises(SystemExit): planned.tiers_for({'id': 'x', 'shapeFrom': 'plans', 'geometry': 'g'}, box(0, 0, 1, 1), lambda _: bad)

    def test_stevenson_tiers(self):
        p = next(p for p in load('projects.json')['projects'] if p['id'] == '469-stevenson')
        tiers, basis = planned.tiers_for(p, None, load)
        self.assertEqual(basis, 'plans')
        bands = sorted((a / FT, b / FT) for _, a, b in tiers)
        self.assertEqual(bands[0][0], 0); self.assertAlmostEqual(bands[-1][1], 274)
        for (a0, b0), (a1, b1) in zip(bands, bands[1:]): self.assertAlmostEqual(b0, a1)   # contiguous, no gaps or overlaps
        self.assertLess(max(b for _, b in bands), 290)                                    # no full-width rooftop screen or overrun
        polys = [poly for poly, _, _ in sorted(tiers, key=lambda t: t[1])]
        for lower, upper in zip(polys, polys[1:]): self.assertTrue(upper.within(lower.buffer(1e-6))); self.assertLess(upper.area, lower.area)
        for poly, _, _ in tiers:                                                          # degrees, longitude first, in SoMa
            x0, y0, x1, y1 = poly.bounds; self.assertTrue(-122.42 < x0 < x1 < -122.40 and 37.77 < y0 < y1 < 37.79)

    def test_works_layers_keep_studies_apart(self):
        self.assertEqual(planned.layer_of({'state': 'study', 'kind': 'extension'}), 'study')
        self.assertEqual(planned.layer_of({'state': 'planned', 'kind': 'existing-line-upgrade'}), 'planned-upgrade')
        self.assertEqual(planned.layer_of({'state': 'planned', 'kind': 'extension'}), 'planned-new')
        self.assertEqual(planned.layer_of({'state': 'construction', 'kind': 'street'}), 'construction')

    def test_lines_are_not_joined_or_given_stops(self):
        from geo import to_local
        g = {'features': [{'properties': {}, 'geometry': {'type': 'MultiLineString', 'coordinates': [[[-122.40, 37.78], [-122.39, 37.78]], [[-122.38, 37.77], [-122.37, 37.77]]]}},
                          {'properties': {}, 'geometry': {'type': 'Point', 'coordinates': [-122.395, 37.777]}}]}
        L, P = planned.lines_of(g, to_local)
        self.assertEqual(len(L), 2); self.assertEqual(len(P), 2)
        self.assertTrue(all(len(l) == 4 for l in L))


class Files(unittest.TestCase):
    def test_no_contacts_in_saved_files(self):
        phone = re.compile(r'\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b')
        for f in list((CITY / 'planned').glob('*.json')) + list((CITY / 'planned' / 'geometry').glob('*.geojson')):
            text = f.read_text(); self.assertIsNone(phone.search(text), f.name)
            for k in draft.PRIVATE: self.assertNotIn(f'"{k}"', text, f.name)


if __name__ == '__main__':
    unittest.main()
