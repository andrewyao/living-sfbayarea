"""Run: .geo/venv-world/bin/python -m unittest discover -s cities/sfbayarea/tests/bake"""
import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'bake'))
import pipeline as p


def rec(**k):
    return {'blklot': '1', 'nameaddr': '1 MAIN ST', 'current_status': 'PL Filed', 'new_pipeline_units': '50', 'bpa_form_no': '1',
            'longitude': '-122.4', 'latitude': '37.7', **k}


class Stories(unittest.TestCase):
    CASES = [
        (65, 'The project proposes to demolish an existing two-story commercial building and construct a new 65-story mixed-use building.'),
        (41, 'The podium portion of the building is 14 stories high, with a roof height of 139 feet, while the tower extends to 41 stories.'),
        (4, 'CONSTRUCT a NEW 4 STORY bldg OVER 3-story BASEMENT'),
        (2, 'TO ERECT 2 STORIES. The site is occupied by an existing three-story building.'),
        (6, 'construction of a new six (6) story residential building. Planning Code permitted eight (8) story'),
        (21, 'erect a twenty-one-story building'),
        (11, 'by reducing the development from 12 story building to an 11 story building'),
        (8, 'the proposal is to replace an existing surface parking lot with an eight-story, 70-unit project'),
        (None, 'The main entry is at the first story near the street.'),
        (None, 'TO DEMOLISH 1 STORY RESTAURANT'),
        (None, ''),
    ]
    def test_reads_the_new_building(self):
        for want, text in self.CASES:
            with self.subTest(text): self.assertEqual(p.stories([text]), want)


class Feet(unittest.TestCase):
    CASES = [
        (1225, 'The existing, almost 474-foot-tall office tower would be demolished and an up to 1,225-foot-tall tower constructed'),
        (274, 'construction of a new residential building reaching a height of 274-feet tall'),
        (150, 'replace it with an approximately 150-foot mixed-use building with a three-story bus garage'),
        (128, 'demolish a 38-foot-tall building and construct an approximately 73,000-gross-square-foot,128-foot-tall building'),
        (None, 'The 3,571-square-foot lot has a 25-foot-wide court and a rear setback of 40 feet'),
        (None, 'an athletic stadium with four 90-foot-tall light standards'),
    ]
    def test_reads_heights_only(self):
        for want, text in self.CASES:
            with self.subTest(text): self.assertEqual(p.feet([text]), want)


class Height(unittest.TestCase):
    def test_a_stated_count_may_pass_the_district(self):
        h, guess = p.tall(rec(description_planning='construct a 40-story, 433-foot building', height_district='180-S'), 1000)
        self.assertFalse(guess); self.assertGreater(h, 120)

    def test_when_the_texts_disagree(self):
        def m(stage, planning, permit): return round(p.tall(rec(current_status=stage, description_planning=planning, description_dbi=permit), 1000)[0])
        two = ('demolish an existing two-story building and construct a new 65-story building', 'ERECT 55-STORIES OVER 2-STORY BASEMENT')
        self.assertEqual(m('BP Filed', *two), round(55 * p.STOREY + 1.5)); self.assertEqual(m('PL Filed', *two), round(65 * p.STOREY + 1.5))
        self.assertEqual(m('Construction', 'construct a new 14-story building reaching a height of approximately 152 feet', '22 story over 1 basement'), round(152 * p.FT))

    def test_a_penthouse_is_not_the_roof(self):
        self.assertAlmostEqual(p.tall(rec(description_planning='construct a 75-foot-tall (90-foot-tall with elevator penthouse), seven-story building'), 500)[0], 75 * p.FT)

    def test_an_office_estimate_stays_within_the_district(self):
        h, guess = p.tall(rec(new_pipeline_units='0', non_residential_net_gsf='90000', height_district='40-X'), 500)
        self.assertTrue(guess); self.assertAlmostEqual(h, 40 * p.FT)

    def test_a_small_lot_is_taken_for_one_of_several(self):
        self.assertAlmostEqual(p.tall(rec(new_pipeline_units='130', height_district='130-CS'), 700)[0], 130 * p.FT)

    def test_a_small_building_on_a_campus_is_not_a_needle(self):
        self.assertLess(p.tall(rec(new_pipeline_units='0', non_residential_net_gsf='17000', height_district='130-D'), 400000)[0], 20)

    def test_homes_that_cannot_fit_under_the_district_go_above_it(self):
        self.assertGreater(p.tall(rec(new_pipeline_units='790', height_district='40-X'), 10000)[0], 40 * p.FT)

    def test_districts(self):
        self.assertEqual([p.district_feet(c) for c in ('40-X', '80-T-130-T', '120/400-R-2', 'HP-RA', None)], [40, 130, 400, None, None])


class Year(unittest.TestCase):
    def test_never_before_the_snapshot(self):
        for s in p.STAGES:
            for d in (None, '1997-01-01', '2026-09-01'): self.assertGreater(p.estimate_year(s, 5, d, 2026), 2026)

    def test_later_stages_come_sooner(self):
        y = [p.estimate_year(s, 50, '2026-01-01', 2026) for s in ('Construction', 'BP Issued', 'BP Filed', 'PL Approved', 'PL Filed')]
        self.assertEqual(y, sorted(set(y)))

    def test_large_and_stalled_projects_come_later(self):
        self.assertEqual(p.estimate_year('PL Approved', 200, '2026-01-01', 2026) - p.estimate_year('PL Approved', 199, '2026-01-01', 2026), 1)
        self.assertEqual(p.estimate_year('PL Approved', 50, '2019-01-01', 2026) - p.estimate_year('PL Approved', 50, '2026-01-01', 2026), 3)
        self.assertEqual(p.estimate_year('Construction', 50, '2019-01-01', 2026), 2028)


class Sorting(unittest.TestCase):
    def test_work_on_existing_buildings_is_left_out(self):
        for k in ({'bpa_form_no': '3'}, {'bpa_form_no': '6'}, {'adu': True}, {'legalization': True}, {'new_pipeline_units': '4'},
                  {'bpa_form_no': None, 'description_planning': 'The Project would convert floors 4 through 14 into dwelling units'}):
            with self.subTest(k): self.assertEqual(p.sort([rec(**k)], 2026).buildings, [], 2026)

    def test_a_large_office_without_homes_is_kept(self):
        self.assertEqual(len(p.sort([rec(new_pipeline_units='0', non_residential_net_gsf='10000')], 2026).buildings), 1)

    def test_a_plan_is_listed_and_its_phase_drawn(self):
        s = p.sort([rec(nameaddr='Big Plan', da='Big Plan', new_pipeline_units='900'), rec(blklot='2', da='Big Plan')], 2026)
        self.assertEqual([b['blklot'] for b in s.buildings], ['2']); self.assertEqual([(q['n'], q['homes']) for q in s.plans], [('Big Plan', 900)])

    def test_phases_sharing_a_lot_are_listed(self):
        s = p.sort([rec(da='Big Plan'), rec(da='Big Plan'), rec()], 2026)
        self.assertEqual(s.buildings, []); self.assertEqual(s.plans[0]['homes'], 150)

    def test_records_of_one_lot_make_one_building(self):
        s = p.sort([rec(new_pipeline_units='20'), rec(new_pipeline_units='80')], 2026)
        self.assertEqual([b['new_pipeline_units'] for b in s.buildings], ['80'])

    def test_a_conversion_that_demolishes_is_new(self):
        self.assertEqual(len(p.sort([rec(bpa_form_no=None, description_planning='Demolition of a garage, conversion of the lot and construction of a three-story building')], 2026).buildings), 1)

    def test_one_address_on_two_lots_keeps_the_later_stage(self):
        s = p.sort([rec(), rec(blklot='2', current_status='PL Approved')], 2026)
        self.assertEqual([b['current_status'] for b in s.buildings], ['PL Approved'])

    def test_old_approvals_and_finished_work_are_left_out(self):
        self.assertEqual(p.sort([rec(current_status_date='1997-06-12')], 2026).buildings, [], 2026)
        self.assertEqual(p.sort([rec(description_planning='Campus Alternative 1 Construction 2013-2020.')], 2026).buildings, [], 2026)
        self.assertEqual(len(p.sort([rec(current_status_date='2012-01-01')], 2026).buildings), 1)

    def test_a_filed_permit_with_planning_approval_is_approved(self):
        self.assertEqual(p.state(rec(current_status='BP Filed')), p.PROPOSED)
        self.assertEqual(p.state(rec(current_status='BP Filed', approved_date_planning='2024-01-01')), p.APPROVED)
        self.assertEqual(p.state(rec(approved_date_planning='2024-01-01')), p.PROPOSED)

    def test_names(self):
        self.assertEqual([p.name(rec(nameaddr=n)) for n in ('655 04TH ST', '1 AVENUE OF THE PALMS * #0', '807 Franklin Street', '0 SITUS TO BE ASSIGNED * #0')],
                         ['655 4th St', '1 Avenue of the Palms', '807 Franklin Street', 'Address not yet assigned'])


if __name__ == '__main__': unittest.main()
