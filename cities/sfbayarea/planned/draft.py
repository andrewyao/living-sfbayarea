"""A draft of the planned buildings for a person to check: the city's pipeline for SoMa and its neighbours, filtered.
  CITY=sfbayarea python cities/sfbayarea/planned/draft.py [G]     G defaults to .geo/sfbayarea
Writes <G>/planned/draft.json and draft.txt, and reports what is new, changed or gone against projects.json. It never
writes projects.json: that file is the checked list, and a person edits it. Run it each quarter.

Heights are not extracted. The table shows every sentence that mentions feet or stories, so a person can tell the new
building's height from the one it replaces, or from an older version of the plan."""
import json, os, re, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
PIPELINE = 'https://data.sf.gov/resource/6jgi-cpb4.json'
PERMITS = 'https://data.sf.gov/resource/i98e-djp9.json'
HOODS = ('South of Market', 'Financial District - South Beach', 'Mission Bay')
# Requested by name: the pipeline also holds people's names and phone numbers, which are never fetched.
FIELDS = ('blklot', 'nameaddr', 'current_status', 'current_status_date', 'has_approved_entitlement', 'proposed_units',
          'non_residential_total_gsf', 'case_no', 'bpa_no', 'description_planning', 'description_dbi', 'height_district',
          'nhood41', 'latitude', 'longitude')
PRIVATE = ('planner', 'sponsor', 'contact', 'contactph', 'sponsor_name', 'contact_name', 'phone', 'email')

STATUS = {'Construction': 'construction', 'PL Approved': 'approved', 'BP Approved': 'approved', 'BP Issued': 'approved',
          'BP BP Issued': 'approved', 'PL Filed': 'proposed'}


def status_of(row):
    """Our status for a pipeline row, or None for a value not seen before (listed for a person, never guessed)."""
    s = (row.get('current_status') or '').strip()
    if s == 'BP Filed': return 'approved' if str(row.get('has_approved_entitlement')).lower() == 'true' else 'proposed'
    return STATUS.get(s)


NOT_NEW = re.compile(r'\b(convert|conversion|change of use|legaliz|accessory dwelling|\bADU\b|in-?law|interior (tenant )?improvement|'
                     r'tenant improvement|seismic retrofit|storefront)', re.I)


def num(v):
    try: return float(str(v).replace(',', ''))
    except (TypeError, ValueError): return 0.0


def keep(row):
    """Why a row is left out, or None to keep it. Small projects are under 20 homes and under 25,000 sq ft of other space."""
    if (row.get('current_status') or '').strip().lower() in ('complete', 'completed', 'bp complete'): return 'completed'
    text = ' '.join(str(row.get(k) or '') for k in ('description_planning', 'description_dbi'))
    if NOT_NEW.search(text) and not re.search(r'\bnew (construction|building|tower)|construct(ion of)? a new|\bdemoli', text, re.I): return 'not a new building'
    if num(row.get('proposed_units')) < 20 and num(row.get('non_residential_total_gsf')) < 25000: return 'small'
    return None


HEIGHT = re.compile(r"[^.;]*?(\b\d[\d,.]*\s*(?:-|\s)?(?:feet|foot|ft\b|')|\b\d+\s*-?\s*stor(?:y|ies|ey)|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*-?\s*stor(?:y|ies|ey))[^.;]*", re.I)


def height_sentences(text):
    """Every sentence of a description that gives a length in feet or a number of stories, for a person to judge."""
    return [m.group(0).strip() for m in HEIGHT.finditer(text or '')][:6]


def fetch(url, params, cache):
    if os.path.exists(cache) and time.time() - os.path.getmtime(cache) < 86400: return json.load(open(cache))
    import requests
    r = requests.get(url, params=params, timeout=90, headers={'User-Agent': 'open-data-client/1.0'}); r.raise_for_status(); rows = r.json()
    json.dump(rows, open(cache + '.part', 'w')); os.replace(cache + '.part', cache); return rows


def stories(bpa, cache):
    """Proposed stories from each building permit, by permit number."""
    bpa = sorted({b for b in bpa if b and re.fullmatch(r'\d{8,14}', b)})
    if not bpa: return {}
    out = {}
    for i in range(0, len(bpa), 80):
        part = bpa[i:i + 80]; q = ','.join(f"'{b}'" for b in part)
        rows = fetch(PERMITS, {'$select': 'permit_number,number_of_proposed_stories,block,lot,status', '$where': f'permit_number in ({q})', '$limit': 500}, f'{cache}.{i}.json')
        for r in rows:
            s = num(r.get('number_of_proposed_stories'))
            if s: out[r['permit_number']] = int(s)
    return out


def draft(rows, story):
    out, left, unknown = [], {}, set()
    for r in rows:
        for k in PRIVATE: r.pop(k, None)
        why = keep(r)
        if why: left[why] = left.get(why, 0) + 1; continue
        s = status_of(r)
        if s is None: unknown.add(r.get('current_status')); continue
        desc = ' '.join(str(r.get(k) or '') for k in ('description_planning', 'description_dbi'))
        out.append({'blklot': r.get('blklot'), 'name': (r.get('nameaddr') or '').strip(), 'status': s, 'cityStatus': r.get('current_status'),
                    'statusDate': (r.get('current_status_date') or '')[:10] or None, 'case': r.get('case_no'), 'permit': r.get('bpa_no'),
                    'homes': int(num(r.get('proposed_units'))) or None, 'sqft': int(num(r.get('non_residential_total_gsf'))) or None,
                    'permitStories': story.get(r.get('bpa_no') or ''), 'heightDistrict': r.get('height_district'), 'hood': r.get('nhood41'),
                    'lat': num(r.get('latitude')) or None, 'lon': num(r.get('longitude')) or None, 'heightText': height_sentences(desc)})
    return out, left, sorted(x for x in unknown if x)


def compare(new, checked):
    """What is new, changed or gone, by case number (or parcel when there is none)."""
    key = lambda e: e.get('case') or e.get('blklot') or (e.get('parcels') or [None])[0]
    a, b = {key(e): e for e in new}, {key(e): e for e in checked}
    changed = [k for k in a.keys() & b.keys() if a[k]['status'] != b[k]['status'] or (a[k].get('homes') and b[k].get('homes') and a[k]['homes'] != b[k]['homes'])]
    return sorted(k for k in a.keys() - b.keys() if k), sorted(changed), sorted(k for k in b.keys() - a.keys() if k)


def main():
    G = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(HERE))), '.geo', 'sfbayarea')
    D = os.path.join(G, 'planned'); os.makedirs(D, exist_ok=True)
    hoods = ','.join(f"'{h}'" for h in HOODS)
    rows = fetch(PIPELINE, {'$select': ','.join(FIELDS), '$where': f'nhood41 in ({hoods})', '$order': 'proposed_units DESC', '$limit': 2000}, f'{D}/pipeline.json')
    story = stories([r.get('bpa_no') for r in rows], f'{D}/permits')
    out, left, unknown = draft(rows, story)
    json.dump({'built': time.strftime('%Y-%m-%d'), 'projects': out}, open(f'{D}/draft.json', 'w'), indent=1, ensure_ascii=False)
    with open(f'{D}/draft.txt', 'w') as f:
        for e in out:
            f.write(f"{e['name']} | {e['status']} ({e['cityStatus']}) | {e['homes'] or 0} homes | case {e['case']} | parcel {e['blklot']} | permit stories {e['permitStories'] or '-'} | zoning {e['heightDistrict']}\n")
            for t in e['heightText']: f.write(f'    "{t}"\n')
    checked = json.load(open(os.path.join(HERE, 'projects.json')))['projects'] if os.path.exists(os.path.join(HERE, 'projects.json')) else []
    new, changed, gone = compare(out, checked)
    print(f'{len(rows)} rows, {len(out)} kept, left out: {left}')
    if unknown: print('unknown city status (map it in STATUS):', unknown)
    print(f'{len(new)} new, {len(changed)} changed, {len(gone)} gone against projects.json')
    for k in changed: print('  changed', k)
    for k in gone: print('  gone', k)
    print('wrote', f'{D}/draft.json', 'and draft.txt')


if __name__ == '__main__':
    main()
