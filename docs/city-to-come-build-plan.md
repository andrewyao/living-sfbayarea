# The city to come: build plan for planned buildings, transit and structures

> This is the plan as first written. What was built differs: one script, `cities/sfbayarea/bake/future.py`, draws all the buildings and brings them in on a slider of estimated years, and `planned.py` bakes only the transit and street works. See `DECISIONS.md`.

This is the "Planned projects" part of phase 5, for `https://github.com/barrybecker4/living-sfbayarea`. It stands alone, so it can be given to a coding agent. It was written against commit `195127d` on December 27, 2026.

## 1. The short version

- **The display already exists.** The project inherited Living Boston's "The city to come" switch, which draws approved buildings in blue and rising ones in amber. It is turned off here because San Francisco has no data prepared for it.
- **We can get real design geometry, project by project.** No citywide download of proposed SF building models was verified. But Planning publishes dimensioned floor plans and sections. Start with 469 Stevenson: six different floor bands can be reconstructed from one packet. Use parcel estimates only as a labeled fallback.
- **SoMa is small enough to check by hand.** The city lists 60 pipeline projects there. Of the 20 with the most homes, 13 state a usable height or number of stories in their descriptions.
- **Future transit gets its own map layers.** MTC and SFMTA publish downloadable project lines, including The Portal. Show new routes and stations, improvements to existing service, and studies separately from today's live transit. A project line may be only a sketch.
- **Rough effort:** the original 15–30 hours assumed mostly simple shapes. Time the first plan reconstruction and transit import before estimating the rest. Do not wait for records requests to start.

## 2. How Living Boston does it

| Step | Boston | San Francisco |
| --- | --- | --- |
| Get shapes | Downloads the planning department's 3D models | Use a cleared model or reconstruct tiers from drawings; fall back to the site |
| Get facts | Joins each model to its project record | Development Pipeline, building permits and planning documents |
| Save | `future/meta.json` (list) and `future/mesh.bin.gz` (one mesh) | Same files, same format |
| Draw | `web/src/live/future.ts` | Same code, with small changes |
| Control | Switch in the Time panel; click a building for its card | Same, plus transit and a project list |

Limits to know about:

- Planned buildings stand among today's buildings, including any they will replace.
- They cast no shadows. Shadows belong to phase 4.
- The "To come" stop on the year slider appears only once building years exist (the history half of phase 5). The switch works without it.

## 3. Data

Start with DataSF for project IDs and locations. The [pipeline geometry](https://data.sf.gov/api/views/6jgi-cpb4) is a **point**. Parcels bound the land, and the city's [building footprints](https://data.sf.gov/d/ynuv-fyni) describe existing buildings from a 2010 model. None gives the proposed outline.

| Need | Dataset | Useful columns |
| --- | --- | --- |
| Projects | [Development Pipeline](https://data.sf.gov/d/6jgi-cpb4) `6jgi-cpb4`, public domain, quarterly | `blklot`, `nameaddr`, `current_status`, `current_status_date`, `has_approved_entitlement`, `proposed_units`, `non_residential_total_gsf`, `case_no`, `bpa_no`, `description_planning`, `description_dbi`, `height_district`, `nhood41`, `latitude`, `longitude` |
| Stories | [Building Permits](https://docs.datasf.org/i98e-djp9) `i98e-djp9`, weekly | `permit_number` (matches `bpa_no`), `number_of_proposed_stories`, `block`, `lot`, `status` |
| Outlines | [Parcels](https://catalog.data.gov/dataset/parcels-active-and-retired) `acdm-wktn`, public domain | `blklot`, `mapblklot`, `active`, `shape` |
| Later checks | [Planning records](https://catalog.data.gov/dataset/planning-department-records-projects) `qvu5-m3a2`, nightly | `record_id`, `record_status`, `project_decision`, `project_decision_date` |

Example discovery query (select fields explicitly; add the two description fields only for review):

```
https://data.sf.gov/resource/6jgi-cpb4.json?$select=blklot,nameaddr,case_no,current_status,proposed_units,latitude,longitude&nhood41=South%20of%20Market&$order=proposed_units%20DESC&$limit=100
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

### Where to get proposed building shapes

Search by `case_no` and block/lot in the [Property Information Map](https://sfplanninggis.org/pim/), [public notices](https://sfplanning.org/page/public-notices-project-applications) and Planning Commission hearing packets. Look for **proposed** site and floor plans, roof plans, elevations and sections. Match the drawing revision to the decision and check for later amendments or permit drawings. A hearing packet can contain several designs.

- **469 Stevenson, `2017-014833PRJ` — first reconstruction.** In the April 2023 packet, align the [site plan, PDF p. 208](https://citypln-m-extnl.sfgov.org/Commissions/CPC/4_20_2023/Commission%20Packet/2017-014833PRJ.pdf#page=208) to lot `3704045`. Trace the enclosed outlines for ground, L2, L3–5, L6, L7–26 and L27 from [pp. 212–218](https://citypln-m-extnl.sfgov.org/Commissions/CPC/4_20_2023/Commission%20Packet/2017-014833PRJ.pdf#page=212). Leave open terraces out. [Section 3.401, p. 222](https://citypln-m-extnl.sfgov.org/Commissions/CPC/4_20_2023/Commission%20Packet/2017-014833PRJ.pdf#page=222) gives the successive boundaries above L1: **0, 14′, 23′8″, 55′, 67′, 262′, 274′**. The [approval minutes](https://citypln-m-extnl.sfgov.org/Commissions/Agenda_or_Minutes/20230420_cal_min.pdf#page=15) distinguish the 274 ft roof from the 290 ft screen and 296 ft elevator overrun. Only draw those on their own footprints.
- **Transbay Parcel F, `2016-013312PRJ` — multi-lot check.** Use the architectural submittal at the back of the January 2020 packet, not the older update in the same file. The [site and floor plans, pp. 384–394](https://commissions.sfplanning.org/cpcpackets/2016-013312DNXCUAOFAVARSHDPCAMAPGPA_DRAFT.pdf#page=384) show four lots and a public passageway. Keep it open. The [sections, pp. 395–399](https://commissions.sfplanning.org/cpcpackets/2016-013312DNXCUAOFAVARSHDPCAMAPGPA_DRAFT.pdf#page=395) show a 749′10″ roof and an 800 ft top.
- **88 Bluxome — reject a mismatched design.** The [2019 presentation](https://commissions.sfplanning.org/cpcpackets/88%20Bluxome%20Street%20PC%20Presentation%202019-07-25%20FINAL%20%28ID%201120920%29.pdf) is not the two residential towers in [case `2025-004642PRJ`, Appendix A, Table A-3.1](https://sfplanning.org/sites/default/files/resources/2026-04/2025_Housing_Inventory.pdf). Until matching plans turn up, show the site, not two invented towers.

**Can we get the original 3D file?** Sometimes a model was made, especially for a [shadow study](https://sfplanning.s3.amazonaws.com/sfmea/Shadow%20Memo.pdf). [Planning's submittal guidelines, p. 6](https://sfplanning.org/sites/default/files/documents/publications/Guidelines_Plan_Submittal.pdf#page=6) distinguish renderings from optional digital models. For priority sites, ask the design team or use [Planning's records process](https://sfplanning.org/resource/sunshine-ordinance-public-record-request). Give the case and related shadow-study IDs; request existing exterior models or exports, revision, units, coordinates and reuse terms. Verify that the model shows the design, not a maximum envelope. Access does not imply permission to republish.

### Starter list

From the city's pipeline as read on December 27, 2026. Confirm each before drawing it.

| Project | Status | Published height |
| --- | --- | --- |
| 77 Beale / 50 Main | Filed | Up to 1,225 ft, plus a 75 ft crown |
| 524 & 530 Howard | Approved | About 795 ft |
| 542-550 Howard (Transbay Parcel F) | Approved | About 750 ft roof, 800 ft top, 61 stories (2020 plans) |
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

### Future transit and public structures

Track **what changes for riders** as well as what gets built. Include rail extensions and stations, Muni bus lanes, boarding and accessibility upgrades, and improvements to existing lines. Include an announced route or frequency change only with an agency source and the affected service. Do not turn a capacity goal into a timetable. The dates below are leads to recheck, not guaranteed openings.

| Project | State | Dates | How to draw it |
| --- | --- | --- | --- |
| [The Portal](https://www.tjpa.org/portaldtx/about-portal): extend Caltrain downtown and accommodate future high-speed rail | Engineering | [2030s completion, pending funding](https://www.sfcta.org/projects/portal) | Townsend and Second corridor; new Fourth & Townsend station and fit-out of the existing Salesforce Transit Center train box |
| [Muni Metro Train Control Upgrade](https://www.sfmta.com/projects/train-control-upgrade-project) | Detailed design | Initial demonstration projected to start in 2027; system completion projected for 2034 | Highlight existing Embarcadero and Third Street tracks for the first phase, not a new rail line |
| [Transbay Howard](https://www.sfmta.com/projects/transbay-howard-streetscape-improvement-project), 4th to the Embarcadero | Under construction | February 2026 to late 2028 expected | Street corridor; boarding islands from earlier work are not new stops |
| [Howard Street redesign](https://www.sfmta.com/howard-streetscape-project), 4th to 11th | Design nearly complete in October 2025 | Construction expected late 2026, complete 2029 | Line along the street |
| [Bay Skyway](https://mtc.ca.gov/planning/transportation/bicycle-pedestrian-micromobility/bay-skyway), Yerba Buena Island path | Under construction | 2028 | Line |
| Bay Skyway, west span path to Essex Street | Early planning, unfunded | 2034 at the earliest | Line, "Being studied" |
| [Islais Creek Bridge](https://sfpublicworks.org/node/35198) on Third Street | Environmental review complete, funding pending | Fall 2028 to fall 2030 | Line, later a simple bridge shape |
| [Pennsylvania Avenue rail tunnel](https://www.sfcta.org/projects/pennsylvania-avenue-extension) | Three options under study | None | Separate alternatives, not one selected route |
| [Central Subway to North Beach](https://www.sfcta.org/sites/default/files/2026-06/SFCTA_Board_Item9_CentralSubwayNorthBeachExtensionStudyMEMO_2026-06-23.pdf) | Study | Study ends May 2028 | Study corridor only |
| [Geary and 19th Avenue subway](https://www.sfcta.org/sites/default/files/2026-05/SFCTA_CAC_Item12_Geary-19thSubwayStudyFinalReportMEMO_2026-05-27.pdf) | Study, no route chosen | None | Broad corridor, never exact stations |

## 4. Rules

1. Work on a branch, `phase-5-city-to-come`, with one commit per milestone. Do not push, open a pull request or deploy unless the owner asks.
2. Keep San Francisco data and scripts in `cities/sfbayarea/`. Change shared code only where this plan says so. Other cities must look the same as before.
3. Record geometry source and precision separately from project status. An approved project can have only a rough shape. Check reuse terms before committing geometry; keep source files in the local cache.
4. Label estimates. For buildings without a confirmed height or story count, show only the site. Without a reliable location, keep the entry in the list only.
5. Write project summaries in our own words. Link to architects' images and news stories; do not copy them.
6. Tests never use the network.

## 5. Milestones

### Milestone 1: A checked project list

Create `cities/sfbayarea/planned/projects.json`, saved in git. This is the reviewed building list; it references local geometry files, never live queries. One draft entry:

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
  "shapeFrom": "plans",
  "geometry": "geometry/469-stevenson.geojson",
  "geometrySource": "https://citypln-m-extnl.sfgov.org/Commissions/CPC/4_20_2023/Commission%20Packet/2017-014833PRJ.pdf#page=212",
  "revision": "2023-03-29 Exhibit B, sheets 3.201–3.230 and 3.401",
  "replaces": null,
  "link": "https://citypln-m-extnl.sfgov.org/Commissions/Agenda_or_Minutes/20230420_cal_min.pdf#page=15",
  "source": "SF Planning Commission, motion 21308",
  "checked": null
}
```

- `status` is `construction`, `approved` or `proposed`.
- `heightFrom` is `published`, `stories` or `none`. `heightFt` is the main roof height, not necessarily the highest point.
- `shapeFrom` is `model`, `plans`, `parcel` (estimated massing) or `site` (location only). Use `geometry: null` for parcel-derived shapes. A source or revision change requires a new review.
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

**Prepare one real building first.** In a GIS editor, line up the site plan with at least three non-collinear parcel corners in a projected coordinate system. Check another corner, street orientation and a printed dimension. Align each floor to the same grid, not its page margins. For Stevenson the typical tower spans 155′4″ by 105′4″; these are checks, not instructions to draw a rectangle. Extract vector paths where available or trace manually. Check the result against the elevations.

Save the reviewed result under `cities/sfbayarea/planned/geometry/<id>.geojson` as a WGS84 FeatureCollection. Each `Polygon` or `MultiPolygon` represents one tier, with `bottomFt` and `topFt` relative to the same ground datum and a `sheet` or model-part reference. Preserve holes, setbacks and separate towers. If a reusable native model exists, take horizontal sections at changes in outline and use the same format. This keeps the first bake independent of CAD software.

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

1. Read `projects.json`. Use only entries with a `checked` date. Add a `--all` option for previewing drafts outside the release output. Until milestone 3, omit `proposed` from the public bake.
2. Download each parcel outline once into `.geo/sfbayarea/planned/`. Join a site's parcels into one shape and convert it with `to_local()` from `tools/bake/geo.py`.
3. Find the ground height from `height.bin.gz`, as `tools/bake/shapes.py` does. Use the lowest ground under the site.
4. Choose the shape, best available first:
   - **Model or plans:** convert each outline with `to_local()` and each vertical bound with `ft × 0.3048`. Pass `(polygon, bottomMetres, topMetres)` to `build` as `tiers`; it adds ground once. Reject missing or invalid referenced geometry rather than silently substituting a parcel.
   - **Parcel estimate:** only for a verified single-building site. Prefer a published height. If only stories are known, estimate 15 ft for the ground floor and 10.5 ft per floor above and set `heightFrom` to `stories`. Up to 85 ft, use a slightly inset block. Above that, use a 65 ft base and inset tower of at most about 11,000 square feet per floor. Mark both as estimates.
   - **Site only:** use a one-metre marker, not a claimed height, for unresolved layouts, districts, additions or unknown heights. Do not fill a whole block to the height of one tower.
5. Extend the sample writer with optional `note` and `geometrySource` fields beside `p` in each model. Include the shape method, height source, drawing revision and review date in the note. Do not ship estimates until the card shows the note in milestone 3.
6. Write `future/meta.json` and `future/mesh.bin.gz`, and set `"future": true` under `products` in `city.json`.

Each model's `p` list feeds the existing card, in this order: name, status in words, https link or null, homes, square feet, year approved.

```sh
CITY=sfbayarea PYTHONPATH=tools/bake .geo/venv-world/bin/python cities/sfbayarea/bake/planned.py web/public/city
```

Run it again after any full `npm run bake`.

**Done when:** the switch appears in the Time panel, 160 Freelon stands on its real site in amber, and the 469 Stevenson test design shows the setbacks and 274 ft main roof (83.52 m above L1). If superseded, keep that design as a test fixture only.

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
5. Show the milestone 2 note and geometry link on the card, e.g. “Outline estimated from parcel; height from permit” or “Reconstructed from March 2023 plans”. Add what it replaces, if known.
6. Leave Boston's files and behavior unchanged.

**Done when:** all three states are easy to tell apart by day and night, the counts are right, and a person can tell from the card how reliable the shape is.

### Milestone 4: Transit and public structures

Create `cities/sfbayarea/planned/works.json`. Use one record per independently scheduled phase or alternative:

- `id`, `name`, `kind` (extension, station, existing-line upgrade, service, street or structure), `summary` and affected `routes`.
- `state`: `construction` for work underway, `planned` for a selected project in design or awaiting delivery, `study` for an option still being evaluated. Record the agency `link` and human review date `checked`.
- `timing`: describe the milestone and uncertainty. Leave `opens` null unless the agency gives a service opening. Study deadlines, construction starts and completion targets are not opening dates.
- `geometry`: relative GeoJSON path, or `null` for list-only entries.

**Start with these downloadable examples.** Keep the agency update for status and the GIS source for location. They can disagree.

1. **The Portal:** [MTC Plan Bay Area 2050 GeoJSON, `map_id=SF-026`](https://services3.arcgis.com/i2dkYWmb4wHvYPda/arcgis/rest/services/planbayarea2050_rtp_line/FeatureServer/0/query?where=map_id%3D%27SF-026%27&outFields=map_id,rtp_id,subcompone&outSR=4326&f=geojson) returns “Caltrain Downtown Extension”. This [2021 plan](https://www.arcgis.com/sharing/rest/content/items/0b97f13ec45a48ef920c1ad597c44d60?f=pjson) has just **seven vertices** here. Use it for an overview, not tunnel depth, station locations or construction limits. Compare with [TJPA Figure 1](https://www.tjpa.org/media/40529/download?inline=); source the two station points separately. The 2.2-mile project includes surface trackwork. Keep Pennsylvania Avenue alternatives separate.
2. **Muni and streets:** query [SFMTA project lines](https://services.arcgis.com/Zs2aNLFN00jrS4gG/arcgis/rest/services/MTA_projects_lines/FeatureServer/0) by `PROJECTNODE`, keeping all segments. [Transbay Howard `24302` GeoJSON](https://services.arcgis.com/Zs2aNLFN00jrS4gG/arcgis/rest/services/MTA_projects_lines/FeatureServer/0/query?where=PROJECTNODE%3D%2724302%27&outFields=PROJECTNODE,PROJECTNAME,PROJECTPHASE&outSR=4326&f=geojson) has two endpoints and says “Detailed Design”; the sponsor reports construction. Neither this line nor the adjacent 4th–11th project identifies individual stops. Check [project points](https://data.sf.gov/d/j4dm-6zyr), [areas](https://data.sf.gov/d/6ibt-jpn7) and [transit lanes](https://data.sf.gov/d/tzh6-6j82) against current design sheets before mapping specific improvements.
3. **When a line is missing or too coarse:** prefer a current agency alignment drawing. For a street-based project, trace only the published segment using existing centerlines in `.geo/sfbayarea/osm/layers.pkl`. Check any proposed or construction ways in the local OpenStreetMap extract against the sponsor's map. Label derived lines approximate. A study with no chosen route gets a named corridor or a list entry, never invented stations.

Save reviewed WGS84 `LineString`/`MultiLineString` and `Point` features with `role` (e.g. `new-track`, `existing-line-upgrade`, `station`, `corridor`), `geometrySource`, `revision` and `precision` (`design`, `approximate` or `schematic`). Keep station names and sources with their points. Use `to_local()` for the bake. Do not connect disconnected paths or derive stops from line vertices. Keep service-only changes without a confirmed location in the list. Never modify current GTFS routes, schedules or live vehicles.

**Drawing them:** bake checked, mapped entries only. Write the overlay files that `web/src/live/overlays.ts` already reads, using `cities/boston/bake/overlays.py` as the example:

- `o/meta.json`: `{ "v", "built", "overlays": [{ "id", "name", "color", "group", "note" }] }`
- `o/<id>.json.gz`: `{ "lines": [[x, n, x, n, …]], "points": [x, n, …] }`, in metres east and north of the city's center

Group overlays under "The city to come", off by default. Use separate layers for construction, planned work and studies. Split out existing-line upgrades from new alignments within each state; the renderer uses one color and note per layer. Label schematic corridors in the layer note. Set `"overlays": true` under `products`. Lines show through the ground but do not represent depth.

**Done when:** The Portal shows a labeled corridor and two sourced station points, a Muni upgrade reads as a change to existing tracks, and a study cannot be mistaken for an approved route.

### Milestone 5: A list to explore

Overlay lines cannot be clicked today, so add a list under "The city to come" in the Time panel:

- Buildings and works, with state, height or timing, geometry precision and source links. For transit, show affected routes and what changes for riders. Choosing a mapped item flies there and turns on its layer. List-only entries have no fly-to control.
- Filters: under construction, approved, proposed, planned, being studied. Allow transit-only browsing.
- The date the list was last checked.

Bake checked entries as `future/projects.json`. At each quarterly refresh, review sponsor updates, retire completed or canceled work and flag revised designs for a new check. A city without the file shows nothing new.

**Done when:** someone who does not know the city can find The Portal and the tallest approved tower in under a minute.

### Milestone 6 (optional): Hide what gets replaced

Low buildings on a site are mostly hidden inside the new shape. Where one still pokes out, mark today's buildings on the site and hide them while the switch is on. `cities/boston/bake/years.ts` shows how to tag each building, and `web/src/engine/buildings.ts` how to hide one. This touches the code that draws the whole city, so do it last and check the speed.

Another later step is a future-year control (2030, 2036, 2040). It needs an opening year for each project, and most have none.

## 6. Tests

- The mesh file's length and indexes are correct, and its boxes match the input.
- A site with a courtyard, one with several parcels, and one with two towers.
- Stevenson: six contiguous height bands, a narrower top floor, and no full-width 296 ft roof. Reject inverted heights, invalid polygons, swapped longitude/latitude and geometry from a superseded case.
- Every status in the table above, plus an unknown one.
- A height district is never used as a height. "Demolish an existing seven-story building" never sets a height.
- Entries without `checked` stay off the map.
- No contact names or phone numbers in any saved file.
- State 2 is never labelled "Under construction".
- Use offline fixtures for a seven-vertex schematic, two independently sourced stations, a multipart route and a service-only entry. No phantom connecting lines or stops. Every mapped feature has a source and precision.
- A dated construction update wins over a stale GIS phase. Study deadlines never appear as openings. Completed work, such as [Folsom's installed transit lane and boarding islands](https://www.sfmta.com/blog/folsom-street-gets-makeover-safer-streets-better-transit-and-more-ways-enjoy-soma), stays out of future layers.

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

- **Checked:** the engine code; the live column names; real pipeline rows for the three neighborhoods; one permit and two parcel outlines. The mesh code ran on two sample shapes, and the engine's shader with the milestone 3 change drew them without errors. In the local build, the full map drew Stevenson, the proposed buildings and The Portal layer in the browser.
- **Geometry review (December 27, 2026):** checked the cited Stevenson and Parcel F drawing sets and queried both GeoJSON examples. The plans document specific revisions, not necessarily today's designs. The transit queries returned schematic lines, not engineering alignments.
- **Not checked:** native model availability or reuse rights, or every starter-list height and latest revision. Some city pages were read from copies a few days or weeks old.

### Local build (December 27, 2026)

Milestones 1 to 5 are built locally on `phase-5-city-to-come` and not pushed. Every entry in `projects.json` and `works.json` has `checked: null`, so a release bake draws nothing until a person checks each one. To preview the drafts anyway, run this after any full bake:

```sh
CITY=sfbayarea PYTHONPATH=tools/bake .geo/venv-world/bin/python cities/sfbayarea/bake/planned.py web/public/city --all
```

- **Project list:** `cities/sfbayarea/planned/draft.py` kept 52 of 123 pipeline rows, saved as `draft.json` and `draft.txt` in `.geo/sfbayarea/planned/`. Nineteen of them went into `projects.json` by hand.
- **Stevenson:** `geometry/469-stevenson.geojson` is *simplified from the plan dimensions, not traced*. It has three tiers (the 67 ft podium across the lot, the 262 ft tower and the 274 ft top floor), registered to the parcel's two street frontages. It has no centre recess or rooftop screen, and it has three of the six bands named in the tests above. Trace the sheets to replace it.
- **Works:** `cities/sfbayarea/planned/trace_works.py` writes the five mapped works. The Portal uses the seven-vertex MTC corridor, plus two station points marked approximate. Howard Street, the Islais Creek bridge and the Train Control Upgrade surface tracks come from OpenStreetMap centerlines. The local extract keeps **no proposed or construction rail**, so nothing new could be taken from it. The five studies and the Bay Skyway are list-only.
- **Tests:** `cities/sfbayarea/tests/bake/test_planned.py` has 16 unittest tests, and `cities/sfbayarea/tests/planned.test.ts` checks the saved files. The tests do not yet cover swapped longitude/latitude, a superseded case, a dated update beating a stale GIS phase, or a service-only entry.
- **Results:** `sfbayarea` passed 176 tests with the baked map present, and Seattle passed all of its tests. Two DC tests (the Python mesh fixtures) and two Boston tests (the baked-city checks) fail with or without these changes.
