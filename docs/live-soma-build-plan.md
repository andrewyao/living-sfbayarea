# Phase 2: Live SoMa. Build plan for a coding agent

You are working in a clone of `https://github.com/barrybecker4/living-sfbayarea`. This plan stands alone; you do not need any earlier conversation. It was written against commit `23762e1` (December 26, 2026).

## 1. Goal

Make the existing 3D map of the San Francisco Bay Area show what is really happening in SoMa (South of Market): planes, traffic jams, Muni, BART, Bay Wheels bikes, and street closures.

**Already done:** the project runs on the owner's Mac, the map is built ("baked"), and it opens on SoMa.

**Finished when:**

- All six live features appear in SoMa, each with its source and age visible when clicked.
- Anything calculated rather than reported is labelled Estimated.
- Losing any one feed leaves the rest of the map working.
- Type checks, tests and the production build pass.
- The owner has left it running for two weeks without intervention (section 7).

**Not in this phase:** zoning, height limits, shadows, historical maps, disaster scenarios, traffic simulation, public hosting. Do not start them.

## 2. Rules

1. Read `docs/ADAPTERS.md` first. Its rules apply, above all: never invent data. If a feed fails, throw.
2. Create a branch, `phase-2-live-soma`. Make one commit per milestone. Do not push, open a pull request or deploy unless the owner asks.
3. Put San Francisco code in `cities/sfbayarea/`. Change the shared engine (`server/`, `shared/`, `web/`) only where this plan says to. Other cities must behave exactly as before.
4. Add no npm packages. Everything needed is already in the repository.
5. Keys go in `.env` only. Never print them, commit them, put them in a test fixture, or send them to the browser.
6. Tests never call the network. Use small fixtures.
7. Field names marked **check** below have not been seen in a live response. Look at a real response before writing the parser, and follow the response if it differs from this plan.
8. If a milestone is blocked by a missing key, build and test it with fixtures, say so, and move to the next one.

## 3. How the code works

- `CITY=sfbayarea` in `.env` selects the city. Without it the code falls back to Washington, DC.
- `npm run dev` starts the server on port 8787 and the page on http://localhost:5173.
- A feed is an **adapter**: a `.ts` file under `cities/sfbayarea/adapters/<topic>/` whose default export is `defineAdapter({ id, intervalMs, poll })`. It is found automatically. Files starting with `_` are helpers and are not loaded as feeds.
- An adapter calls `ctx.setEntities()` for things (vehicles, docks, road segments) or `ctx.setEvents()` for happenings (closures). Types are in `shared/model.ts`.
- Every adapter needs a **source record** with the same `id` in `cities/sfbayarea/registry/*.json`, or `npm test` fails. The folder does not exist yet. The type is `SourceRecord` in `shared/model.ts`. Copy the shape from `cities/dc/registry/transit.json`.
  - `status` is `integrated` for a feed without a key, and `needs-key` for one with `requires`.
  - `tested` is the date and result of a real test, or `null`. Never make one up.
- The page already draws every kind of thing needed here. No new 3D work is required.

| Feature | `kind` to emit | Layer it appears in |
| --- | --- | --- |
| Planes | `aircraft`, `helicopter` | Aircraft |
| Road speeds | `roadsegment` | Observed road speeds |
| Muni | `bus`, `lightrail` | Buses & shuttles; Subway & trolleys |
| BART | `subway` | Subway & trolleys |
| Bikes | `bikeshare` | Bike share docks |
| Closures | events `road-closure`, `traffic` | Closures & incidents |

Useful commands:

```sh
npm run probe -- '^bay-wheels$' 20 --full   # run one feed once against the real service
npm run typecheck
CITY=sfbayarea npm test
npm run registry                            # rewrites the city's DATA_SOURCES.md from its records
```

### Traps found while reading the code

- **Planes are fetched but hidden.** `cities/sfbayarea/city.json` has `"omitLayers": ["air"]`, which removes the layer from the page.
- **Every save restarts the server, and every start polls every feed.** With 511's limit of 60 requests an hour, ordinary editing can use up the allowance. The Muni sample below keeps its last answer in the database to prevent this.
- **`npm run probe` uses an empty in-memory database**, so that protection does not apply to it. Each Muni probe spends a request.
- **The fetcher retries a 429 (rate limit) up to three times**, which spends more of the allowance. Stay under the limit rather than relying on retries.
- **Vehicles follow a line only if `props.route` matches the key in `web/public/city/shapes.json`:** the GTFS `route_id` for rail, and the route's short name for buses.

## 4. Keys the owner needs to get

| Key | Where | Needed for |
| --- | --- | --- |
| `API_511_KEY` | https://511.org/open-data (request a token) | Muni |
| `TOMTOM_API_KEY` | https://developer.tomtom.com/ | Traffic jams |

Both are free. Add them to `.env`, and add an empty `API_511_KEY=` line with a comment to `.env.example` (`TOMTOM_API_KEY` is already there). Planes, bikes, BART and closures need no key.

## 5. Milestones

Do them in this order. The first two need no key and give quick visible results.

### Milestone 1: Planes

1. In `cities/sfbayarea/city.json`, delete the line `"omitLayers": ["air"],`.
2. In the same file, `text.about` says "Live planes and transit are not connected". Correct it now for planes, and again as each later feed starts working. Update `text.welcome` and `text.credits` the same way.
3. Change no adapter code. `server/src/adapters/air/aircraft.ts` already asks adsb.fi for planes within 40 nautical miles, without a key, and falls back to adsb.lol.

The default source, adsb.fi, is for personal, non-commercial use. Before any public launch, set `AIRCRAFT_PROVIDER=adsb.lol` in `.env`; its data is openly licensed but updates about every three minutes without a key.

**Done when:** `npm run probe -- '^aircraft$'` lists planes, they move on the map, and clicking one shows its details. Compare two or three with a public flight tracker.

### Milestone 2: Bay Wheels bikes

Create `cities/sfbayarea/adapters/transit/bay-wheels.ts`:

```ts
import { defineAdapter, ts } from '../../../../server/src/core/adapter.ts';
import { inBounds, type Entity } from '../../../../shared/model.ts';

const BASE = 'https://gbfs.lyft.com/gbfs/2.3/bay/en';
const on = (v: unknown) => v === true || v === 1;

/** Joins GBFS station_information and station_status. Pure, so it can be tested without the network. */
export function docks(info: any, status: any, now: number): Entity[] {
  const by = new Map<string, any>((status.data?.stations ?? []).map((s: any) => [String(s.station_id), s]));
  const feed = ts(status.last_updated) ?? now, out: Entity[] = [];
  for (const s of info.data?.stations ?? []) {
    const lat = +s.lat, lon = +s.lon, x = by.get(String(s.station_id));
    if (!x || !lat || !lon || !inBounds(lat, lon)) continue;
    const rent = on(x.is_renting), ret = on(x.is_returning);
    out.push({
      id: 'bay-wheels:' + s.station_id, kind: 'bikeshare', source: 'bay-wheels', label: s.name, lat, lon,
      t: x.last_reported > 1e9 ? ts(x.last_reported)! : feed, basis: 'observed', expires: now + 15 * 60e3,
      props: {
        bikes: x.num_bikes_available, ebikes: x.num_ebikes_available ?? 0, docks: x.num_docks_available, capacity: s.capacity,
        status: !rent && !ret ? 'Out of service' : !rent ? 'Returns only' : !ret ? 'Rentals only' : undefined,
        url: 'https://www.lyft.com/bikes/bay-wheels',
      },
    });
  }
  return out;
}

export default defineAdapter({
  id: 'bay-wheels',
  intervalMs: 60e3,
  async poll(ctx) {
    const [info, status] = await Promise.all([ctx.json(`${BASE}/station_information.json`), ctx.json(`${BASE}/station_status.json`)]);
    const out = docks(info, status, Date.now());
    if (!out.length) throw new Error('no Bay Wheels stations in bounds');
    ctx.setEntities(out);
  },
});
```

Also:

- Add the `bay-wheels` source record.
- In `city.json`, add `"bikeshare": "Bay Wheels"` inside `text`, and a top-level `"noHistory": ["bay-wheels"]` so dock counts are not archived. Read Lyft's data license, linked from https://lyftbikes.com/system-data, before changing that.

**Done when:** docks appear in SoMa when zoomed in, and two of them match the Bay Wheels app. The layer only draws docks at close zoom, so zoom in before deciding it is broken.

### Milestone 3: Traffic jams

The TomTom adapter exists in `server/src/adapters/roads/traffic.ts` but covers the whole map. For this city that is 36 tiles every 6 minutes, about 259,000 requests a month, over TomTom's 200,000 free. Limit it, and add finer detail in SoMa:

| Area | Zoom | Tiles | Requests in 30 days |
| --- | --- | --- | --- |
| San Francisco | 11 | 4 | 28,800 |
| SoMa | 14 | 9 | 64,800 |
| **Total** | | **13** | **93,600** |

1. In `shared/city.ts`, add an optional `traffic` setting to `City`, and validate it in `check()` (south < north, west < east, whole-number zoom from 5 to 16):

   ```ts
   /** where paid-by-request traffic feeds look. Left out, the whole of `bounds` at zoom 11. */
   traffic?: { areas: { bounds: { south: number; west: number; north: number; east: number }; zoom: number }[] };
   ```

2. In `cities/sfbayarea/city.json`:

   ```json
   "traffic": { "areas": [
     { "bounds": { "south": 37.768, "west": -122.418, "north": 37.795, "east": -122.385 }, "zoom": 14 },
     { "bounds": { "south": 37.70, "west": -122.52, "north": 37.835, "east": -122.355 }, "zoom": 11 }
   ] }
   ```

3. In `traffic.ts`, change `tilesFor(z)` to `tilesFor(z, b = BOUNDS)` and use `b` inside it.
4. Loop over the areas in order. Keep a line only if its middle point is inside that area and **not** inside an earlier one. That stops SoMa streets being drawn twice.
5. At zoom 11 keep the current `roadTypes=[0,1,2,3]`. At zoom 14 ask for `[0,1,2,3,4,5,6]` to include local streets. **Check** which types TomTom actually returns there.
6. The adapter keeps only the 900 highest-ranked lines. Make sure SoMa's lines are not crowded out: give each area its own share of the 900.
7. Limit the TomTom incidents request to the box that encloses all the areas. It runs every 20 minutes, about 2,160 requests in 30 days against 2,500 free, so do not poll it faster.
8. With no `traffic` setting, behaviour must be identical to today. Test that.
9. Add city source records for `tomtom-flow` and `tomtom-incidents` with San Francisco's coverage and the request numbers above. A city record replaces the engine's.

Colors already run from green (free-flowing) to dark red (under 35% of normal speed). The small cars on the streets are simulated decoration; keep them labelled that way.

TomTom's terms may limit storing its data. The history database saves only moving vehicles, not road segments. Keep it that way.

**Done when:** at a weekday rush hour, SoMa streets and the Bay Bridge approach show slow sections that broadly agree with another live traffic map, and TomTom's dashboard shows 13 tile requests per poll.

### Milestone 4: Muni

**Lines first.** Muni's schedule file contains the route lines. Its download page, https://sfmta.com/GTFS, asks users to accept a license, so **the owner should read and accept it before you download the file.** Then:

1. Add `"https://muni-gtfs.apps.sfmta.com/data/muni_gtfs-current.zip"` as the second entry of `gtfs` in `cities/sfbayarea/bake.json`. Keep the BART entry first.
2. Rebuild only the lines, which avoids a full bake:

   ```sh
   curl -fL -o .geo/sfbayarea/misc/gtfs_1.zip https://muni-gtfs.apps.sfmta.com/data/muni_gtfs-current.zip
   CITY=sfbayarea PYTHONPATH=tools/bake .geo/venv-world/bin/python tools/bake/shapes.py .geo/sfbayarea web/public/city
   ```

   If this shortcut fails, run `npm run bake`. It reuses the large downloads.
3. Hard-refresh the browser. Confirm `shapes.json` still has the BART routes and now has Muni's.

**Then the vehicles.** The engine's built-in transit support sends its key in a header, while 511 expects it in the address, so Muni needs its own adapter. Create `cities/sfbayarea/adapters/transit/muni.ts`:

```ts
import { defineAdapter } from '../../../../server/src/core/adapter.ts';
import { inBounds, type Entity } from '../../../../shared/model.ts';
import { gtfsRoutes, vehiclePositions, type GtfsRoute } from '../../../../server/src/adapters/transit/_gtfs.ts';
import { kindOf } from '../../../../server/src/adapters/transit/gtfs-rt.ts';

const EVERY = 90e3, DAY = 24 * 3600e3;
const GTFS = 'https://muni-gtfs.apps.sfmta.com/data/muni_gtfs-current.zip';

/** One GTFS-realtime message to map entities. Pure, so it can be tested without the network. */
export function muniEntities(buf: Buffer, routes: Record<string, GtfsRoute>, now: number): Entity[] {
  const d = vehiclePositions(buf), out: Entity[] = [];
  for (const v of d.vehicles) {
    const t = v.t ?? d.t ?? now;
    if (!v.id || !v.route || !inBounds(v.lat, v.lon) || now - t > 10 * 60e3) continue;
    const r = routes[v.route], kind = kindOf(r?.type), short = r?.short ?? v.route;
    out.push({
      id: 'muni:' + v.id, kind, source: 'muni', basis: 'observed', label: short, lat: v.lat, lon: v.lon,
      heading: v.bearing, speed: v.speed, t, expires: now + 4 * 60e3,
      // shapes.json keys rail by route_id and buses by short name; props.route must match, or the vehicle leaves its line
      props: { route: kind === 'bus' ? short : v.route, routeName: r?.name, agency: 'Muni', vehicle: v.label ?? v.id, color: r?.color },
    });
  }
  return out;
}

export default defineAdapter({
  id: 'muni',
  intervalMs: EVERY,
  staleAfterMs: 5 * 60e3,
  requires: ['API_511_KEY'],
  async poll(ctx) {
    const now = Date.now(), last = ctx.cacheGet<{ at: number; list: Entity[] }>('last');
    // `npm run dev` restarts the server on every save, and each start polls at once. Without this, editing spends the hourly quota.
    if (last && now - last.at < EVERY - 5e3) return ctx.setEntities(last.list.filter((e) => (e.expires ?? 0) > now));
    let routes = ctx.cacheGet<Record<string, GtfsRoute>>('routes');
    if (!routes) {
      routes = gtfsRoutes(await ctx.buffer(GTFS, { timeoutMs: 60e3, maxBytes: 60e6 }));
      ctx.cacheSet('routes', routes, DAY);
    }
    const key = encodeURIComponent(ctx.secret('API_511_KEY')!);
    const list = muniEntities(await ctx.buffer(`https://api.511.org/transit/vehiclepositions?api_key=${key}&agency=SF`, { timeoutMs: 15e3 }), routes, now);
    ctx.cacheSet('last', { at: now, list }, 10 * 60e3);
    ctx.setEntities(list);
  },
});
```

One request every 90 seconds is 40 an hour, leaving 20 spare for restarts and probes. Do not poll faster unless 511 grants a higher limit.

**Check** with one real response:

- Agency code `SF` is Muni. If not, list the codes with `https://api.511.org/transit/gtfsoperators?api_key=…`.
- Route ids in the live feed match `routes.txt` in the schedule file. If they differ (for example, a prefix), normalize them in one small, tested function.
- 511 returns protobuf. If it returns something else, send `accept: application/x-google-protobuf`.

Add the `muni` source record (`needs-key`), and add the SFMTA disclaimer and attribution its license requires to `text.credits` or `text.standing`. Do not use Muni logos.

**Done when:** buses move along SoMa streets, the N and T lines follow their tracks, and three vehicles match another Muni tracker to within about two minutes.

### Milestone 5: BART

BART publishes predicted arrival times, not train positions. Trains must be placed between stations by calculation and labelled `basis: 'estimated'`.

- Live: `https://api.bart.gov/gtfsrt/tripupdate.aspx` (GTFS-realtime trip updates, no key).
- Schedule: `https://www.bart.gov/dev/schedules/google_transit.zip`.

Create the calculation as a pure helper, `cities/sfbayarea/adapters/transit/_bart.ts`:

```ts
export interface Sched { stop: string; arr: number; dep: number }   // seconds after the service day's midnight
export interface Next { stop: string; t: number }                    // epoch ms, from TripUpdates
export interface Leg { from: string; to: string; u: number; lateMin: number | undefined }

/**
 * Where a train is between two stations, worked out from its predicted arrivals. BART publishes no positions.
 * u runs from 0 (leaving `from`) to 1 (at `to`). Undefined when the trip cannot be placed honestly.
 */
export function legOf(plan: Sched[], next: Next[], now: number, midnight: number): Leg | undefined {
  const n = next.filter((x) => x.t >= now - 20e3).sort((a, b) => a.t - b.t)[0]; if (!n) return undefined;
  const i = plan.findIndex((s) => s.stop === n.stop); if (i < 0) return undefined;
  const lateMin = Math.round((n.t - (midnight + plan[i].arr * 1000)) / 60e3);
  if (i === 0) return n.t - now < 120e3 ? { from: n.stop, to: n.stop, u: 1, lateMin } : undefined;   // not yet departed
  const run = Math.max(30, plan[i].arr - plan[i - 1].dep) * 1000;
  return { from: plan[i - 1].stop, to: n.stop, u: Math.min(1, Math.max(0, 1 - (n.t - now) / run)), lateMin };
}
```

Then create `bart.ts` with `id: 'bart'`, polling every 30 seconds:

1. Once a day, use `unzip()` from `_gtfs.ts` to read `routes`, `trips`, `stops`, `stop_times` and `shapes`. Keep the result in memory, not in the database. `gtfsBundle()` does not include stop times or coordinates.
2. Read the feed with `tripUpdates()` from `_gtfs.ts`. Find each trip's planned stops by trip id, and call `legOf()`.
3. Compute `midnight` for the trip's **service day** in the city's time zone with `localDate()` and `localTime()`. GTFS times can pass 24:00, so a 25:10 train belongs to the previous day. If the lateness comes out beyond two hours either way, try the neighbouring day, and otherwise leave the lateness out.
4. Place the train a fraction `u` of the way along the trip's **shape** between the two stations, not along a straight line. The page snaps a train to its track only within 130 metres, and BART's tunnels curve.
5. Emit `kind: 'subway'`, `props.route` set to the `route_id`, `props.to` from the trip's headsign, `props.stop` for the next station, and `props.status` such as "4 min late" when late by two minutes or more. Set `expires` to two minutes.
6. Skip any trip that is not in the schedule file. BART says trip ids for Pittsburg Center and Antioch do not match, and that the Oakland Airport Connector has no live data. Log how many were skipped, not each one.
7. **Check** that station ids in the live feed match `stop_id`. They may be platforms; if so, map platforms to their parent station.

Do not use the BART logo or name the layer in a way that suggests BART endorses it.

**Done when:** trains move along the Market Street tunnel without jumping backwards at each poll, the card says Estimated, and next-station times agree with BART's own departures to within a minute or two.

### Milestone 6: Closures

Two adapters, each emitting events:

**`caltrans-lcs`** (freeways and ramps, including I-80, I-280 and US-101)

- `https://cwwp2.dot.ca.gov/data/d4/lcs/lcsStatusD04.json`, updated every 5 minutes. Poll every 5 minutes with `maxBytes: 20e6` and `timeoutMs: 40e3`.
- Records are in `data[].lcs`. A working MIT-licensed parser is `caltransClosures` in the npm package `@twinfile/feeds` 0.2.17 (`dist/roads/caltrans.js`). Port the logic, note the source and license in a comment, and do not add the package.
- Drop closures that have ended or start more than two days ahead. A future closure is `basis: 'scheduled'`. A full closure is a `road-closure` with severity 2; other lane closures are `traffic` with severity 1.

**`sf-street-closures`** (city streets)

- DataSF dataset `8x25-yybr`, "Temporary Street Closures", public domain, issued daily: https://data.sf.gov/d/8x25-yybr. Poll once an hour.
- Read the columns first at `https://data.sf.gov/api/views/8x25-yybr/columns.json`. **Check** the names; the source system uses STATUS, TYPE, START_DT, END_DT, STREET, FROM_ST, TO_ST and CASE_NAME.
- Keep permitted closures that are active now or start within two days. Use `localTime()` for dates. Put the street geometry in `props.path` as `[[lat, lon], …]`; GeoJSON gives longitude first.
- Titles read like "Folsom St closed, 7th to 8th". Treat case names as public text: pass them through `plain()` and `redact()`.
- Limit to 300 events, nearest to SoMa first. Shared Spaces closures can recur for months, so give them severity 0.
- State the gap in `limitations`: it covers closures permitted by SFMTA, not those managed by Public Works or the police.

**Done when:** current closures appear on the right blocks, ended ones do not, and one of each is confirmed against its source.

## 6. Tests

Create `cities/sfbayarea/tests/live.test.ts`. It runs automatically with `CITY=sfbayarea npm test`. Cover:

- The Aircraft layer exists for this city.
- Bikes: a station outside the map, or with no status, is dropped.
- Muni: rail uses `route_id`, buses use the short name, and positions over 10 minutes old are dropped.
- Muni: a restart within 90 seconds makes no request (pass a fake `ctx`).
- BART: `legOf()` at half way, just before arrival, before departure, with an unknown station, and after midnight.
- Traffic: 36 tiles by default; 4 for San Francisco at zoom 11; 9 for SoMa at zoom 14; no line drawn twice; a bad `traffic` setting is refused.
- Closures: ended, active, upcoming and far-future records; longitude and latitude in the right order.
- No key value appears in any error message or entity.

Milestone 3 changes the shared engine, so also run every city:

```sh
for c in sfbayarea dc boston seattle; do CITY=$c npm test || break; done
npm run typecheck && CITY=sfbayarea npm run build
```

Before any changes, the `sfbayarea` run was 149 passed and 4 skipped here; the skipped ones may run on a machine with a baked map.

## 7. Final check

1. Run for one hour with `npm run dev`. `http://localhost:8787/api/health` should show `"ok": true`, and `/api/sources` should show each new feed as `ok`. Some unrelated worldwide feeds may fail at times; list them, but do not fix them here.
2. Give one feed at a time a wrong address. The rest of the map must keep working, and the old data must disappear when it expires rather than freeze.
3. Run `npm run registry` and commit the resulting `DATA_SOURCES.md`.
4. Hand over to the owner for the two-week run on a plugged-in Mac with the lid open:

   ```sh
   npm run build
   caffeinate -i npm start      # then open http://localhost:8787
   ```

   Check it every few days: memory in `/api/health` should level off, and request counts should stay within the limits above.

## 8. Report back

Finish with a short report: what works, what each **check** item turned out to be, which keys were missing, requests per hour for 511 and per day for TomTom, test results, and anything you changed outside `cities/sfbayarea/`.

## 9. What was and was not verified

- **Tested on a scratch copy:** the bikes, Muni and BART code samples, the `tilesFor` change and the tile counts, using made-up fixtures. Type checks passed, and so did the tests for all four cities.
- **Not tested:** any live response from TomTom, 511, BART, Lyft, Caltrans or DataSF, because the environment used to write this plan could not reach them. The rebuild shortcut in milestone 4 was read from the code, not run.

## Sources

- 511 transit API and its limit: https://511.org/open-data/transit
- BART live data: https://www.bart.gov/schedules/developers/gtfs-realtime
- BART license: https://www.bart.gov/schedules/developers/developer-license-agreement
- Muni schedule and license: https://sfmta.com/GTFS
- TomTom flow tiles: https://docs.tomtom.com/traffic-api/documentation/tomtom-maps/v1/traffic-flow/vector-flow-tiles
- TomTom free allowance: https://docs.tomtom.com/pricing
- Caltrans closures: https://cwwp2.dot.ca.gov/documentation/lcs/lcs.htm
- City closures: https://catalog.data.gov/dataset/temporary-street-closures
- Another San Francisco version to compare with (MIT): https://github.com/twinfile/living-san-francisco
