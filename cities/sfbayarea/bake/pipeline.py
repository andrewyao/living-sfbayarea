"""Read San Francisco's Development Pipeline: which records are new buildings, how tall they will be, and about when.
Nothing here touches the network or a file; future.py does. The pipeline gives no height and no finish date, so a height
comes from the project's description where it names one, and every year is an estimate."""
import math, re
from collections import defaultdict
from dataclasses import dataclass

APPROVED, RISING, PROPOSED = 0, 1, 2
FT, SQFT = 0.3048, 0.09290304
STOREY = 3.2                      # metres, floor to floor
THIN_M2, PART_M2 = 400, 900      # smallest floor worth a tall block; a lot smaller than this may be one of several
HOME_SQFT = 1100                  # built area for each home, with its share of halls and lobbies

# stage in the city's words: (words for the card, state, years left until it stands). The years are assumptions.
STAGES = {
    'Construction': ('Under construction', RISING, 2),
    'BP Issued': ('Building permit issued', APPROVED, 3),
    'BP Approved': ('Building permit approved', APPROVED, 5),
    'BP Filed': ('Building permit filed', PROPOSED, 5),
    'PL Approved': ('Approved by Planning', APPROVED, 7),
    'PL Filed': ('Filed with Planning', PROPOSED, 9),
}
LARGE_HOMES, LARGE_YEARS = 200, 1
LAPSED_AFTER = 20                 # and in this many, it is left out
STALE_AFTER, STALE_YEARS = 5, 3   # a project that has not moved in this many years is put this much later


def num(r, k): return float(r.get(k) or 0)
def stage(r): return re.sub(r'^BP BP', 'BP', r.get('current_status') or '')
def homes(r): return int(num(r, 'new_pipeline_units'))


def state(r):
    s = STAGES[stage(r)][1]
    return APPROVED if s == PROPOSED and stage(r) == 'BP Filed' and r.get('approved_date_planning') else s


def estimate_year(stage_, homes_, status_date, snapshot):
    """The year a project might stand: the snapshot's year and the time its stage usually has left."""
    y = snapshot + STAGES[stage_][2] + (LARGE_YEARS if homes_ >= LARGE_HOMES else 0)
    since = int(status_date[:4]) if status_date else snapshot
    return y + (STALE_YEARS if STAGES[stage_][1] != RISING and snapshot - since >= STALE_AFTER else 0)


# ---- what a description says
UNITS = {w: i + 1 for i, w in enumerate('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split())}
TENS = {w: 10 * (i + 2) for i, w in enumerate('twenty thirty forty fifty sixty'.split())}
WORD = r'(?:(?:%s)(?:[\s-](?:%s))?|%s)' % ('|'.join(TENS), '|'.join(list(UNITS)[:9]), '|'.join(sorted(UNITS, key=len, reverse=True)))
STORIES = re.compile(r'(?<![\w.,/])\(?(\d{1,3}|%s)\)?(?:\s*\(\d{1,3}\))?[\s-]*(?:stor(?:y|ies)|stories)\b(?!\s*basement)' % WORD, re.I)
FEET = re.compile(r"(?<![\w./])(?<!\d,)(\d{1,2},\d{3}|\d{2,4})(?:\.\d+)?[\s-]*(?:feet|foot|ft\b\.?|['’])[\s-]*(tall|high|in height|mixed-use|residential|(?:tower|building)\b)?", re.I)
AFTER = re.compile(r'height of (?:approximately |about |up to )*$|heights? (?:up to|of) $', re.I)
NOT_THIS = re.compile(r"existing|demoli\w+|currently|occupied|improved with|developed with|permitted|reducing|\bfrom\b|\badd(?:ition\w*|ing)?\b|height limit", re.I)
THIS = re.compile(r'replac\w+ [^.]*? with an?\b|construct\w*|erect\w*|\bnew\b|propos\w+|consists?\b|build\b|replace\w*|resulting|will be|up to|increas\w+ to|\bto an?\b', re.I)
NO_ROOF = re.compile(r'^[\s,-]*(?:light|pole|fence|wall|ceiling|arcade|lobby|screen|with (?:elevator )?penthouse)', re.I)


def words(r): return [re.sub(r'\s+', ' ', r[k]) for k in ('description_planning', 'description_dbi') if r.get(k)]


def _meant(text, at):
    """Whether the number at this place describes the new building: the nearest cue before it, in its sentence, decides."""
    lead = re.split(r'(?<=[a-z)])\. ', text[max(0, at - 160):at])[-1]
    last = lambda rx: max((m.end() for m in rx.finditer(lead)), default=-1)
    no, yes = last(NOT_THIS), last(THIS)
    return no < 0 or yes > no


def _count(w):
    if w.isdigit(): return int(w)
    a = re.split(r'[\s-]', w.lower()); return sum(TENS.get(x, 0) + UNITS.get(x, 0) for x in a)


def stories(texts):
    """The tallest new part's number of stories, or None."""
    n = [_count(m[1]) for t in texts for m in STORIES.finditer(t) if _meant(t, m.start())]
    return max((k for k in n if 0 < k <= 110), default=None)


def feet(texts):
    """The tallest height given for a new building, in feet, or None. Widths, areas and limits are not heights."""
    n = [int(m[1].replace(',', '')) for t in texts for m in FEET.finditer(t)
         if (m[2] or AFTER.search(t[:m.start()])) and _meant(t, m.start()) and not NO_ROOF.match(t[m.end():])]
    return max((k for k in n if 12 <= k <= 1400), default=None)


def district_feet(code):
    """The height limit in a district's name: "80-T-130-T" is 130, "HP-RA" names none."""
    return max((int(x) for x in re.findall(r'(?<![\w.])\d{2,4}(?![\w.])', code or '')), default=None)


def built_sqft(r): return homes(r) * HOME_SQFT + max(num(r, 'non_residential_total_gsf'), num(r, 'non_residential_net_gsf'), 0)


def tall(r, lot_m2):
    """(height in metres, whether it is estimated)"""
    planning, permit = (stories(words({k: r.get(k)})) for k in ('description_planning', 'description_dbi'))
    counts = [n for n in ((planning, permit) if stage(r).startswith('PL') else (permit, planning)) if n]; f = feet(words(r))
    # The two texts can disagree: a height in feet that fits either settles it, or else the one its stage was decided on.
    if f and (not counts or any(f * FT / n >= 2.7 for n in counts)): return f * FT, False
    if counts: return counts[0] * STOREY + 1.5, False
    # As tall as the district allows, though no thinner than a real floor. State density law lets housing pass the
    # limit, so homes that cannot fit under it go higher, unless the lot is so small that it must be one of several.
    area = built_sqft(r) * SQFT; limit = (district_feet(r.get('height_district')) or 40) * FT
    fits = min(limit, max(2, math.ceil(area / THIN_M2)) * STOREY + 1.5)
    needs = math.ceil(area / max(lot_m2 * .75, 1)) * STOREY + 1.5
    return (max(fits, needs) if homes(r) and lot_m2 >= PART_M2 else fits), True


# ---- which records are new buildings
def is_large(r): return homes(r) >= 5 or num(r, 'non_residential_net_gsf') >= 10000


REUSE = re.compile(r'\bconver(?:t|sion)\w*|adaptive reuse|change of use|(?<!in )addition\b|\badd\b|tenant improvement|remodel|interior|within the existing|existing [\w-]+ historic|physical modifications', re.I)
FIRST_REUSE = re.compile(r'\bconver(?:t|sion)[^.]{0,60}existing|use within the existing', re.I)
NEW = re.compile(r'demoli|(?<!no )new construction|construct\w* (?:an? |two |\(\d\) )?new|new building|will replace|to replace', re.I)


def why_not(r):
    """Why a record is not drawn as a building of its own, or None."""
    if not is_large(r): return 'small'
    if stage(r) not in STAGES: return 'unknown stage'
    if r.get('bpa_form_no') in ('3', '6', '8'): return 'alteration or demolition'
    if r.get('legalization'): return 'existing building'
    t = words(r)
    if stories(t) or feet(t): return None
    t = ' '.join(t)
    if r.get('adu') or FIRST_REUSE.search(t): return 'existing building'
    if r.get('bpa_form_no') not in ('1', '2') and REUSE.search(t) and not NEW.search(t): return 'existing building'
    return None


FINISHED = re.compile(r'construction 20\d\d\s*[-–]\s*(20\d\d)', re.I)


def is_past(r, snapshot):
    """An approval nobody has touched for decades, or work whose own description says it has ended."""
    done = FINISHED.search(' '.join(words(r))); since = int((r.get('current_status_date') or str(snapshot))[:4])
    return bool(done and int(done[1]) < snapshot) or (stage(r) != 'Construction' and snapshot - since >= LAPSED_AFTER)


def is_plan(r): return bool(r.get('da')) and (r.get('nameaddr') or '').strip().lower() == r['da'].strip().lower()


@dataclass
class Sorted:
    buildings: list               # records, one for each block to draw
    plans: list                   # {'n', 'homes', 'lon', 'lat'}
    skipped: dict                 # reason: count


def sort(rows, snapshot):
    """Buildings to draw, and master plans to list. A plan's own record counts the homes its phases do not."""
    skipped, lots, plans = defaultdict(int), defaultdict(list), {}
    def plan(r):
        p = plans.setdefault(r.get('da') or name(r), {'n': r.get('da') or name(r), 'homes': 0, 'lon': None, 'lat': None})
        p['homes'] += homes(r)
        if r.get('longitude') and (p['lon'] is None or is_plan(r)): p['lon'], p['lat'] = float(r['longitude']), float(r['latitude'])
    for r in rows:
        if is_plan(r): plan(r)
        elif (no := why_not(r)): skipped[no] += 1
        elif is_past(r, snapshot): skipped['lapsed or finished'] += 1
        else: lots[r.get('blklot') or r.get('nameaddr')].append(r)
    plan_lots = {r.get('blklot') for r in rows if is_plan(r)}
    buildings = []
    for lot, rs in lots.items():
        das = [r['da'] for r in rs if r.get('da')]
        if das and (len(rs) > 1 or lot in plan_lots):
            for r in rs: plan({**r, 'da': r.get('da') or das[0]})
            continue
        rs.sort(key=lambda r: (homes(r), built_sqft(r)), reverse=True); buildings.append(rs[0])
        if len(rs) > 1: skipped['same lot'] += len(rs) - 1
    # one address filed twice, on neighbouring lots: keep the record that is further along
    first = {}
    for r in sorted(buildings, key=lambda r: (STAGES[stage(r)][2], -homes(r))): first.setdefault((r['da'], r.get('blklot')) if r.get('da') else address(r), r)
    skipped['same address'] += len(buildings) - len(first); buildings = list(first.values())
    return Sorted(buildings, sorted((p for p in plans.values() if p['homes'] and p['lon'] is not None), key=lambda p: -p['homes']), dict(skipped))


def address(r):
    a = re.match(r'(\d+)[\w-]*\s+(\w+)', name(r)); return (a[1], a[2].lower()) if a else (r.get('blklot'), name(r))


SMALL = {'of', 'the', 'to', 'and', 'be'}
def name(r):
    s = re.sub(r'\s*[*#].*$|\s*\(mod\w*\)|\s+-\s+mod\w*.*$', '', (r.get('nameaddr') or '').strip(), flags=re.I)
    if not s or 'SITUS' in s.upper(): return 'Address not yet assigned'
    if s != s.upper(): return s
    s = ' '.join(w.lower() if i and w.lower() in SMALL else re.sub(r'^0+(?=\d)', '', w).lower() if re.match(r'\d+(ST|ND|RD|TH)$', w) else w.capitalize() for i, w in enumerate(s.split()))
    return s
