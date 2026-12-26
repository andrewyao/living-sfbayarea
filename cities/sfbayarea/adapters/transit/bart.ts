import { defineAdapter, csv, localDate, localTime } from '../../../../server/src/core/adapter.ts';
import { inBounds, type Entity } from '../../../../shared/model.ts';
import { gtfsRoutes, gtfsTrips, unzip, tripUpdates, type GtfsRoute, type GtfsTrip } from '../../../../server/src/adapters/transit/_gtfs.ts';
import { alongShape, gtfsSeconds, legOf, scheduleHref, type Sched, type ShapePt } from './_bart.ts';

const PAGE = 'https://www.bart.gov/schedules/developers/gtfs';
const LIVE = 'https://api.bart.gov/gtfsrt/tripupdate.aspx';
const DAY = 24 * 3600e3;

interface Stop { name: string; lat: number; lon: number }
interface Schedule {
  day: string;
  routes: Record<string, GtfsRoute>;
  trips: Record<string, GtfsTrip>;
  stops: Record<string, Stop>;
  plans: Record<string, Sched[]>;
  shapes: Record<string, ShapePt[]>;
}

let mem: { at: number; sched: Schedule } | undefined;

function midnightOf(day: string): number {
  const t = localTime(day + ' 00:00:00');
  if (t == null) throw new Error('bad service day ' + day);
  return t;
}

function shiftDay(day: string, delta: number): string {
  const t = midnightOf(day) + delta * DAY + 12 * 3600e3;
  return localDate(t);
}

function readSchedule(zip: Buffer, day: string): Schedule {
  const f = unzip(zip, ['routes.txt', 'trips.txt', 'stops.txt', 'stop_times.txt', 'shapes.txt']);
  if (!f['trips.txt'] || !f['stops.txt'] || !f['stop_times.txt']) throw new Error('BART schedule zip is missing trips, stops or stop times');
  const stops: Record<string, Stop> = {};
  for (const r of csv(f['stops.txt'])) {
    const lat = +r.stop_lat, lon = +r.stop_lon;
    if (!r.stop_id || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    stops[r.stop_id] = { name: r.stop_name || r.stop_id, lat, lon };
  }
  const plans: Record<string, Sched[]> = {};
  for (const r of csv(f['stop_times.txt'])) {
    const arr = gtfsSeconds(r.arrival_time || ''), dep = gtfsSeconds(r.departure_time || r.arrival_time || '');
    if (!r.trip_id || !r.stop_id || arr == null || dep == null) continue;
    (plans[r.trip_id] ??= []).push({ stop: r.stop_id, arr, dep });
  }
  const shapes: Record<string, ShapePt[]> = {};
  if (f['shapes.txt']) {
    const rows: { id: string; seq: number; lat: number; lon: number }[] = [];
    for (const r of csv(f['shapes.txt'])) {
      const lat = +r.shape_pt_lat, lon = +r.shape_pt_lon, seq = +r.shape_pt_sequence;
      if (!r.shape_id || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      rows.push({ id: r.shape_id, seq: Number.isFinite(seq) ? seq : rows.length, lat, lon });
    }
    rows.sort((a, b) => a.id.localeCompare(b.id) || a.seq - b.seq);
    for (const r of rows) (shapes[r.id] ??= []).push({ lat: r.lat, lon: r.lon });
  }
  return { day, routes: gtfsRoutes(zip), trips: gtfsTrips(f['trips.txt']), stops, plans, shapes };
}

/** Place one live trip. Exported so a fixture can be checked without the network. */
export function bartTrain(sched: Schedule, tripId: string, stops: { stop?: string; t?: number }[], now: number, feedT: number): Entity | undefined {
  const trip = sched.trips[tripId], plan = sched.plans[tripId];
  if (!trip || !plan?.length) return undefined;
  const next = stops.filter((s) => s.stop && s.t != null).map((s) => ({ stop: s.stop!, t: s.t! }));
  const today = localDate(now);
  let best: { leg: NonNullable<ReturnType<typeof legOf>>; midnight: number } | undefined;
  for (const day of [today, shiftDay(today, -1), shiftDay(today, 1)]) {
    const midnight = midnightOf(day);
    const leg = legOf(plan, next, now, midnight);
    if (!leg) continue;
    const late = leg.lateMin;
    if (late != null && Math.abs(late) > 120) continue;
    best = { leg, midnight };
    break;
  }
  if (!best) {
    const leg = legOf(plan, next, now, midnightOf(today));
    if (!leg) return undefined;
    best = { leg: { ...leg, lateMin: undefined }, midnight: midnightOf(today) };
  }
  const a = sched.stops[best.leg.from], b = sched.stops[best.leg.to];
  if (!a || !b) return undefined;
  const shape = trip.shape ? sched.shapes[trip.shape] ?? [] : [];
  const at = alongShape(shape, a, b, best.leg.u);
  if (!inBounds(at.lat, at.lon)) return undefined;
  const route = trip.route ?? '', r = sched.routes[route];
  const late = best.leg.lateMin;
  const status = late != null && late >= 2 ? `${late} min late` : late != null && late <= -2 ? `${-late} min early` : undefined;
  return {
    id: 'bart:' + tripId, kind: 'subway', source: 'bart', basis: 'estimated',
    label: r?.short?.replace(/-[NS]$/, '') || route || 'Train',
    lat: at.lat, lon: at.lon, heading: at.heading, t: feedT, expires: now + 2 * 60e3,
    props: {
      route, to: trip.headsign, stop: b.name, routeName: r?.name, agency: 'Train',
      color: r?.color, status, vehicle: tripId,
    },
  };
}

export default defineAdapter({
  id: 'bart',
  intervalMs: 30e3,
  staleAfterMs: 2 * 60e3,
  async poll(ctx) {
    const now = Date.now(), day = localDate(now).replace(/-/g, '');
    if (!mem || now - mem.at > DAY || mem.sched.day !== day) {
      const href = scheduleHref(await ctx.text(PAGE, { timeoutMs: 20e3 }), day);
      if (!href) throw new Error('BART schedule page has no zip covering ' + day);
      mem = { at: now, sched: readSchedule(await ctx.buffer(href, { timeoutMs: 60e3, maxBytes: 20e6 }), day) };
    }
    const feed = tripUpdates(await ctx.buffer(LIVE, { timeoutMs: 20e3, maxBytes: 5e6 }));
    const feedT = feed.t ?? now, out: Entity[] = [];
    let skipped = 0;
    for (const trip of feed.trips) {
      if (!trip.trip) { skipped++; continue; }
      const ent = bartTrain(mem.sched, trip.trip, trip.stops, now, feedT);
      if (!ent) { skipped++; continue; }
      out.push(ent);
    }
    if (skipped) ctx.log(`bart skipped ${skipped} trips that are not in the current schedule or cannot be placed`);
    ctx.setEntities(out);
  },
});
