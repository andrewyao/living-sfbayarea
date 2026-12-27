# The city to come: build plan for planned buildings, transit and structures

This is the "Planned projects" part of phase 5, for `https://github.com/barrybecker4/living-sfbayarea`. It stands alone, so it can be given to a coding agent. It was written against commit `195127d` on December 27, 2026.

## 1. The short versionå

- **The display already exists.** The project inherited Living Boston's "The city to come" switch, which draws approved buildings in blue and rising ones in amber. It is turned off here because San Francisco has no data prepared for it.
- **The missing part is the shapes.** Boston publishes official 3D models of its development projects. No San Francisco equivalent was found. The city does publish every project's address, parcel, status and description, so we make simple shapes from the parcel outline and the published height.
- **SoMa is small enough to check by hand.** The city lists 60 pipeline projects there. Of the 20 with the most homes, 13 state a usable height or number of stories in their descriptions.
- **Transit goes beyond Living Boston,** which shows only buildings. Planned lines can use the project's existing overlay feature. The routes must be drawn from published maps, because no downloadable route file was found.
- **Rough effort:** 15 to 30 hours of people's time, mostly checking projects.

## 2. How Living Boston does it

| Step | Boston | San Francisco |
| --- | --- | --- |
| Get shapes | Downloads the planning department's 3D models | Extrude parcel outlines to the published height |
| Get facts | Joins each model to its project record | Development Pipeline, building permits and planning documents |
| Save | `future/meta.json` (list) and `future/mesh.bin.gz` (one mesh) | Same files, same format |
| Draw | `web/src/live/future.ts` | Same code, with small changes |
| Control | Switch in the Time panel; click a building for its card | Same, plus transit and a project list |

Limits to know about:

- Planned buildings stand among today's buildings, including any they will replace.
- They cast no shadows. Shadows belong to phase 4.
- The "To come" stop on the year slider appears only once building years exist (the history half of phase 5). The switch works without it.

## 3. Data

All city data is at `https://data.sf.gov`. Column names below were read from the live site.

| Need | Dataset | Useful columns |
| --- | --- | --- |
| Projects | [Development Pipeline](https://data.sf.gov/d/6jgi-cpb4) `6jgi-cpb4`, public domain, quarterly | `blklot`, `nameaddr`, `current_status`, `current_status_date`, `has_approved_entitlement`, `proposed_units`, `non_residential_total_gsf`, `case_no`, `bpa_no`, `description_planning`, `description_dbi`, `height_district`, `nhood41`, `latitude`, `longitude` |
| Stories | [Building Permits](https://docs.datasf.org/i98e-djp9) `i98e-djp9`, weekly | `permit_number` (matches `bpa_no`), `number_of_proposed_stories`, `block`, `lot`, `status` |
| Outlines | [Parcels](https://catalog.data.gov/dataset/parcels-active-and-retired) `acdm-wktn`, public domain | `blklot`, `mapblklot`, `active`, `shape` |
| Later checks | [Planning records](https://catalog.data.gov/dataset/planning-department-records-projects) `qvu5-m3a2`, nightly | `record_id`, `record_status`, `project_decision`, `project_decision_date` |

Example query:

```
https://data.sf.gov/resource/6jgi-cpb4.json?nhood41=South of Market&$order=proposed_units DESC&$limit=100
```

Neighborhood names are exact: `South of Market`, `Financial District - South Beach`, `Mission Bay`. Use all three. Several of the tallest "SoMa" towers are in the second one.

### Traps seen in the real data

- **No height column.** Heights are only in the free text, and the text often gives the height of the building being **demolished** or an older version of the plan. Do not extract heights automatically into the map.
- **`height_district` is the zoning limit, not the building.** 88 Bluxome is in a 130-foot district and proposes 599 feet. Never use the limit as a height.
- **Sources disagree.** 1401 Folsom is nine stories in one field and ten in another. Record which source was used.
- **One parcel is often not the whole site.** The pipeline gives 360 5th Street as parcel `3753059`, a small lot, while its permit lists a different lot. Check the site plan.
- **Some rows are not new buildings:** office conversions (785 Market), paperwork for existing units (301 Mission), small backyard units, additions.
- **Some rows are whole districts:** Flower Mart, Mission Rock, 5M, Pier 70. One block would be misleading.
- **Status text is untidy.** One value is literally `BP BP Issued`.
- **The pipeline has people's names and phone numbers** (`planner`, `sponsor`, `contact`, `contactph`). Never download, store or show them. Request columns by name with `$select`.

### Starter list

From the city's pipeline as read on December 27, 2026. Confirm each before drawing it.

| Project | Status | Published height |
| --- | --- | --- |
| 77 Beale / 50 Main | Filed | Up to 1,225 ft, plus a 75 ft crown |
| 524 & 530 Howard | Approved | About 795 ft |
| 542-550 Howard (Transbay Parcel F) | Approved | About 800 ft, 61 stories |
| 536 Mission | Approved | 700 ft or 650 ft, depending on the option |
| 620 Folsom | Filed | 640 ft, 62 stories |
| 88 Bluxome | Approved | 599 ft and 528 ft, two towers |
| Transbay Block 4 (200 Main) | Filed | 501 ft, 47 stories |
| 38 8th Street | Filed | About 434 ft, 40 stories |
| 655 4th Street | Approved | About 380 ft and 400 ft, two towers |
| 395 3rd Street | Permit filed | 347 ft, 35 stories |
| 469 Stevenson | Approved | 274 ft, 27 stories |
| 360 5th Street | Permit filed | 257 ft, 21 stories |
| 505 Brannan | Approved | 240 ft (addition above an existing base) |
| 490 Brannan | Permit filed | 185 ft, 12 stories |
| 639 Bryant (160 Freelon) | Under construction | 9 stories in the permit; [95 ft in the press](https://sfyimby.com/2026/01/concrete-rising-at-160-freelon-street-in-soma-san-francisco.html) |
| 967 Mission | Under construction | 9 stories |
| Flower Mart | Filed | Not stated |

Not found in the rows checked, so look them up by hand:

- [Fifty at First](https://sfyimby.com/2026/10/formal-application-for-56-story-tower-at-fifty-at-first-san-francisco.html): about 914 ft, formal application filed.
- [Caltrain Railyards](https://ceqanet.lci.ca.gov/2026091295): environmental review began in fall 2026, with two alternative versions. The press reports [towers of up to 850 ft](https://sfyimby.com/2026/03/deep-dive-into-caltrains-san-francisco-railyards-redevelopment.html).

### Transit and public structures

| Project | State | Dates | How to draw it |
| --- | --- | --- | --- |
| [The Portal](https://www.tjpa.org/portaldtx/about-portal): Caltrain under Townsend and Second streets to the Salesforce Transit Center | [Part-funded](https://sfist.com/2026/11/13/caltrain-gets-750-million-boost-for-long-awaited-downtown-sf-extension/) | Service December 2036 | Line, plus stations at Fourth & Townsend and the Transit Center |
| [Howard Street redesign](https://www.sfmta.com/howard-streetscape-project), 4th to 11th | Design nearly complete in October 2025 | Construction expected late 2026, complete 2029 | Line along the street |
| [Bay Skyway](https://mtc.ca.gov/planning/transportation/bicycle-pedestrian-micromobility/bay-skyway), Yerba Buena Island path | Under construction | 2028 | Line |
| Bay Skyway, west span path to Essex Street | Early planning, unfunded | 2034 at the earliest | Line, "Being studied" |
| [Islais Creek Bridge](https://sfpublicworks.org/node/35198) on Third Street | Environmental review complete, funding pending | Fall 2028 to fall 2030 | Line, later a simple bridge shape |
| [Pennsylvania Avenue rail tunnel](https://www.sfcta.org/projects/pennsylvania-avenue-extension) | Three options under study | None | Line, "Being studied" |
| [Central Subway to North Beach](https://www.sfcta.org/sites/default/files/2026-06/SFCTA_Board_Item9_CentralSubwayNorthBeachExtensionStudyMEMO_2026-06-23.pdf) | Study | Study ends May 2028 | Line, "Being studied" |
| [Geary and 19th Avenue subway](https://www.sfcta.org/sites/default/files/2026-05/SFCTA_CAC_Item12_Geary-19thSubwayStudyFinalReportMEMO_2026-05-27.pdf) | Study, no route chosen | None | Broad corridor, never exact stations |

## 4. Rules

1. Work on a branch, `phase-5-city-to-come`, with one commit per milestone. Do not push, open a pull request or deploy unless the owner asks.
2. Keep San Francisco data and scripts in `cities/sfbayarea/`. Change shared code only where this plan says so. Other cities must look the same as before.
3. Every shape has a source link, the date it was checked, and a note saying how its height is known.
4. Never draw a guess as a fact. With no published height, show only the site.
5. Write project summaries in our own words. Link to architects' images and news stories; do not copy them.
6. Tests never use the network.

## 5. Milestones

### Milestone 1: A checked project list

Create `cities/sfbayarea/planned/projects.json`, saved in git. It is the only source for the map. One entry:

```json
{
  "id": "469-stevenson",
  "name": "469 Stevenson Street",
  "status": "approved",
  "statusDate": "2023-04-20",
  "case": "2017-014833PRJ",
  "parcels": ["3704045"],
  "homes": 495,
  "sqft": null,
  "heightFt": 274,
  "stories": 27,
  "heightFrom": "published",
  "tiers": null,
  "replaces": null,
  "link": "https://missionlocal.org/2026/10/shade-housing-construction",
  "source": "SF Development Pipeline",
  "checked": null
}
```

- `status` is `construction`, `approved` or `proposed`.
- `heightFrom` is `published`, `stories` or `none`.
- `checked` is the date a **person** confirmed the entry. A script never fills it in.

Then write `cities/sfbayarea/planned/draft.py`, which downloads the three neighborhoods, applies the filters below, and writes a **draft** list to `.geo/sfbayarea/planned/draft.json` plus a readable table. The table shows the sentences that mention feet or stories so a person can judge them. It must never overwrite `projects.json`; it reports what is new, changed or gone. Run it each quarter.

- Leave out completed projects, conversions, legalizations, backyard units, and projects with under 20 homes **and** under 25,000 square feet of other space.
- Map the city's status this way, and list any new value rather than guessing:

| City status | Ours |
| --- | --- |
| `Construction` | `construction` |
| `PL Approved`, `BP Approved`, `BP Issued`, `BP BP Issued` | `approved` |
| `BP Filed` | `approved` if `has_approved_entitlement` is true, otherwise `proposed` |
| `PL Filed` | `proposed` |

**Done when:** at least 15 SoMa-area projects have been checked by a person, including the two under construction in the starter list. The owner's planning professor is the ideal reviewer.

### Milestone 2: Shapes on the map

Create `cities/sfbayarea/bake/future_mesh.py`. This version was run on sample shapes, and its roof areas matched the input exactly:

```python
"""Simple massing for planned buildings, in the engine's LBF2 format (see web/src/live/future.ts).
A tier is (polygon in local metres [x east, n north], bottom, top), with heights in metres above the project's ground."""
import gzip, hashlib, json, struct
import numpy as np, shapely, mapbox_earcut as earcut


def prism(poly, y0, y1):
    """Walls and roof of one extruded polygon: vertices as (x, n, up), and triangles."""
    poly = shapely.geometry.polygon.orient(poly)
    rings = [np.asarray(r.coords)[:-1, :2] for r in (poly.exterior, *poly.interiors)]
    V, F, k = [], [], 0
    for r in rings:
        m = len(r); a = np.arange(m); b = (a + 1) % m
        V += [np.column_stack([r, np.full(m, y0)]), np.column_stack([r, np.full(m, y1)])]
        F += [np.column_stack([k + a, k + b, k + m + b]), np.column_stack([k + a, k + m + b, k + m + a])]
        k += 2 * m
    top = np.concatenate(rings); ends = np.cumsum([len(r) for r in rings]).astype('u4')
    V.append(np.column_stack([top, np.full(len(top), y1)]))
    F.append(earcut.triangulate_float64(top, ends).reshape(-1, 3).astype('i8') + k)
    return np.concatenate(V), np.concatenate(F)


def build(projects):
    """projects: dicts with name, status (0 approved, 1 rising, 2 proposed), ground, tiers, record -> (mesh bytes, models)."""
    P, I, S, models, nv, ni = [], [], [], [], 0, 0
    for p in projects:
        vs, fs, k = [], [], 0
        for poly, a, b in p['tiers']:
            for part in shapely.get_parts(poly):
                v, f = prism(part, p['ground'] + a, p['ground'] + b)
                vs.append(v); fs.append(f + k); k += len(v)
        v, f = np.concatenate(vs), np.concatenate(fs)
        (x0, n0, y0), (x1, n1, y1) = v.min(0), v.max(0)
        models.append({'n': p['name'], 's': p['status'], 'b': [round(float(t), 1) for t in (x0, -n1, x1, -n0, y0, y1)],
                       'i': [ni, int(f.size)], 'p': p['record']})
        P.append(np.column_stack([v[:, 0], v[:, 2], -v[:, 1]]).astype('<f4')); I.append((f.ravel() + nv).astype('<u4'))
        S.append(np.full(len(v), p['status'], '<f4')); nv += len(v); ni += f.size
    raw = struct.pack('<4sII', b'LBF2', nv, ni) + b''.join(np.concatenate(a).tobytes() for a in (P, I, S))
    return gzip.compress(raw, 9, mtime=0), models


def write(out, projects, credit, built):
    body, models = build(projects)
    open(f'{out}/future/mesh.bin.gz', 'wb').write(body)
    meta = {'v': hashlib.sha256(body + json.dumps(models).encode()).hexdigest()[:10], 'built': built, 'credit': credit, 'models': models}
    json.dump(meta, open(f'{out}/future/meta.json', 'w'), separators=(',', ':'), ensure_ascii=False)
```

Then create `cities/sfbayarea/bake/planned.py`:

1. Read `projects.json`. Use only entries with a `checked` date. Add a `--all` option for previewing drafts.
2. Download each parcel outline once into `.geo/sfbayarea/planned/`. Join a site's parcels into one shape and convert it with `to_local()` from `tools/bake/geo.py`.
3. Find the ground height from `height.bin.gz`, as `tools/bake/shapes.py` does. Use the lowest ground under the site.
4. Choose the shape, best available first:
   - **Drawn tiers:** if `tiers` is set, use those outlines and heights, traced from the approved plans. Use this for the most visible towers and any site with two towers.
   - **Simple tower**, over 85 ft: a base covering the site up to 65 ft, then a tower set in from the edges, no larger than about 11,000 square feet per floor.
   - **Simple block**, 85 ft or less: the site, slightly inset.
   - **Site only**, no height: a slab one meter tall.
5. If only stories are known, estimate 15 ft for the ground floor and 10.5 ft for each floor above, and set `heightFrom` to `stories`. For 469 Stevenson this gives 288 ft against a published 274.
6. Write `future/meta.json` and `future/mesh.bin.gz`, and set `"future": true` under `products` in `city.json`.

Each model's `p` list feeds the existing card, in this order: name, status in words, https link or null, homes, square feet, year approved.

```sh
CITY=sfbayarea PYTHONPATH=tools/bake .geo/venv-world/bin/python cities/sfbayarea/bake/planned.py web/public/city
```

Run it again after any full `npm run bake`.

**Done when:** the switch appears in the Time panel, 160 Freelon stands on its real site in amber, and 469 Stevenson in blue is close to its published height beside its neighbors.

### Milestone 3: Proposed buildings, clearly marked

Living Boston has two states. San Francisco needs a third, `proposed`, stored as `2`. Without these changes the engine would call every proposed tower "under construction":

1. `web/src/live/future.ts`: draw state 2 in pale violet with a see-through weave. In the fragment shader, replace the `vec3 alb=…` line with:

   ```glsl
   vec3 alb=vS<1.5?mix(vec3(.42,.60,.88),vec3(.88,.62,.34),vS):vec3(.72,.66,.86);
   if(vS>1.5&&mod(floor(gl_FragCoord.x)+floor(gl_FragCoord.y),2.)<.5) discard;
   ```

2. `web/src/main.ts`: the card heading uses `f.m.s ? 'Under construction' : …`. Handle all three.
3. `web/src/ui/app.ts`, `renderFuture()`: it counts any non-zero state as rising. Count `s === 1`, and add the proposed count.
4. Give proposed buildings their own switch, **off** by default. Hidden buildings must not be clickable.
5. Add an optional note to each model and show it on the card, such as "Simple shape. Height from the city's records, checked December 2026" or "Height estimated from 21 stories". Add what it replaces, if known.
6. Leave Boston's files and behavior unchanged.

**Done when:** all three states are easy to tell apart by day and night, the counts are right, and a person can tell from the card how reliable the shape is.

### Milestone 4: Transit and public structures

Create `cities/sfbayarea/planned/works.json` with the projects in section 3: `id`, `name`, `state` (`construction`, `planned` or `study`), `opens` (text), `summary`, `link`, `checked`, `routeFrom`, and the route as `[longitude, latitude]` points.

**Getting the routes:**

1. Look in the OpenStreetMap file already downloaded for `railway=proposed`, `railway=construction`, `proposed:railway` and similar tags. The current build ignores these, so read them separately. Whether The Portal is mapped there is not confirmed.
2. Otherwise trace the street centerlines already in `.geo/sfbayarea/osm/layers.pkl`. For The Portal, that is Townsend Street, then Second Street, then the Transit Center. Compare with the agency's published alignment map and set `routeFrom` to "Approximate, traced from streets".
3. Draw studies as corridors, not precise routes.

**Drawing them:** write the overlay files that `web/src/live/overlays.ts` already reads, using `cities/boston/bake/overlays.py` as the example:

- `o/meta.json`: `{ "v", "built", "overlays": [{ "id", "name", "color", "group", "note" }] }`
- `o/<id>.json.gz`: `{ "lines": [[x, n, x, n, …]], "points": [x, n, …] }`, in metres east and north of the city's center

Use three layers in a group called "The city to come": "Transit and streets being built", "Planned transit and streets", and "Transit being studied". Set `"overlays": true` under `products`. The lines show through the ground, which suits tunnels.

**Done when:** The Portal runs from Fourth & Townsend to the Transit Center in the right streets, and studies cannot be mistaken for approved projects.

### Milestone 5: A list to explore

Overlay lines cannot be clicked today, so add a list under "The city to come" in the Time panel:

- Buildings and works, with state, opening date or height, and a source link. Choosing one flies there and turns on its layer.
- Filters: under construction, approved, proposed, being studied.
- The date the list was last checked.

Bake it as `future/projects.json`. A city without the file shows nothing new.

**Done when:** someone who does not know the city can find The Portal and the tallest approved tower in under a minute.

### Milestone 6 (optional): Hide what gets replaced

Low buildings on a site are mostly hidden inside the new shape. Where one still pokes out, mark today's buildings on the site and hide them while the switch is on. `cities/boston/bake/years.ts` shows how to tag each building, and `web/src/engine/buildings.ts` how to hide one. This touches the code that draws the whole city, so do it last and check the speed.

Another later step is a future-year control (2030, 2036, 2040). It needs an opening year for each project, and most have none.

## 6. Tests

- The mesh file's length and indexes are correct, and its boxes match the input.
- A site with a courtyard, one with several parcels, and one with two towers.
- Every status in the table above, plus an unknown one.
- A height district is never used as a height. "Demolish an existing seven-story building" never sets a height.
- Entries without `checked` stay off the map.
- No contact names or phone numbers in any saved file.
- State 2 is never labelled "Under construction".
- Every work has a state, link and route source.

```sh
npm run typecheck && CITY=sfbayarea npm run build
for c in sfbayarea dc boston seattle; do CITY=$c npm test || break; done
```

Before this work, the `sfbayarea` run was 166 passed and 4 skipped on a machine without a baked map.

## 7. Decisions for the owner

The plan assumes these answers. Change any of them before starting:

- **Proposed buildings are included,** but separate and off by default. Many will change or never be built.
- **Smaller projects are left out** (under 20 homes and under 25,000 square feet).
- **SoMa and its immediate neighbors come first.** Pier 70, Potrero Power Station and Treasure Island can follow with the same tools.

## 8. What was and was not checked

- **Checked:** the engine code; the live column names; real pipeline rows for the three neighborhoods; one permit and two parcel outlines. The mesh code ran on two sample shapes, and the engine's shader with the milestone 3 change drew them without errors.
- **Not checked:** the shapes inside the full map, every starter-list height against planning documents, or whether OpenStreetMap has the planned rail lines. Some city pages were read from copies a few days or weeks old.
