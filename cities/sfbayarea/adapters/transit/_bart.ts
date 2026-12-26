import { bearing, distM } from '../../../../server/src/core/adapter.ts';

export interface Sched { stop: string; arr: number; dep: number }   // seconds after the service day's midnight
export interface Next { stop: string; t: number }                    // epoch ms, from TripUpdates
export interface Leg { from: string; to: string; u: number; lateMin: number | undefined }
export interface ShapePt { lat: number; lon: number }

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

/** GTFS clock, including hours past 24, as seconds after the service day's midnight. */
export function gtfsSeconds(hms: string): number | undefined {
  const m = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec(hms.trim());
  if (!m) return undefined;
  return +m[1] * 3600 + +m[2] * 60 + +(m[3] ?? 0);
}

/** Href of the dated zip that covers `day` (YYYYMMDD). The permalink can point at the next schedule before it starts. */
export function scheduleHref(html: string, day: string): string | undefined {
  const links = [...html.matchAll(/href="([^"]*google_transit_(\d{8})-(\d{8})[^"]*\.zip)"/g)];
  const hit = links.find((m) => m[2] <= day && day <= m[3]);
  if (!hit) return undefined;
  return hit[1].startsWith('http') ? hit[1] : 'https://www.bart.gov' + hit[1];
}

/** A point a fraction `u` of the way along the shape between the two stations. */
export function alongShape(shape: ShapePt[], from: ShapePt, to: ShapePt, u: number): { lat: number; lon: number; heading?: number } {
  if (shape.length < 2) {
    const lat = from.lat + (to.lat - from.lat) * u, lon = from.lon + (to.lon - from.lon) * u;
    return { lat, lon, heading: bearing(from.lat, from.lon, to.lat, to.lon) };
  }
  const nearest = (p: ShapePt) => {
    let best = 0, d = Infinity;
    for (let i = 0; i < shape.length; i++) {
      const n = distM(p.lat, p.lon, shape[i].lat, shape[i].lon);
      if (n < d) { d = n; best = i; }
    }
    return best;
  };
  let i = nearest(from), j = nearest(to);
  if (j < i) [i, j] = [j, i];
  if (i === j) return { lat: shape[i].lat, lon: shape[i].lon, heading: i + 1 < shape.length ? bearing(shape[i].lat, shape[i].lon, shape[i + 1].lat, shape[i + 1].lon) : undefined };
  const seg: number[] = [0];
  for (let k = i; k < j; k++) seg.push(seg[seg.length - 1] + distM(shape[k].lat, shape[k].lon, shape[k + 1].lat, shape[k + 1].lon));
  const want = seg[seg.length - 1] * Math.min(1, Math.max(0, u));
  let k = 0;
  while (k < seg.length - 2 && seg[k + 1] < want) k++;
  const span = seg[k + 1] - seg[k] || 1, f = (want - seg[k]) / span;
  const a = shape[i + k], b = shape[i + k + 1];
  return { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, heading: bearing(a.lat, a.lon, b.lat, b.lon) };
}
