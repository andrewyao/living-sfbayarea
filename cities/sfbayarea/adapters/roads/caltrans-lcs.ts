import { defineAdapter, localTime } from '../../../../server/src/core/adapter.ts';
import { inBounds, type CityEvent } from '../../../../shared/model.ts';

const URL = 'https://cwwp2.dot.ca.gov/data/d4/lcs/lcsStatusD04.json';
const DAY = 24 * 3600e3;

/** Epoch seconds when the feed gives them, otherwise the local date and time. */
function when(epoch: unknown, date: unknown, time: unknown): number | undefined {
  const n = typeof epoch === 'string' || typeof epoch === 'number' ? Number(epoch) : NaN;
  if (Number.isFinite(n) && n > 0) return n * 1000;
  if (typeof date !== 'string' || !date) return undefined;
  const clock = typeof time === 'string' && time ? time.slice(0, 8) : '00:00:00';
  return localTime(`${date} ${clock}`);
}

/**
 * District 4 lane closures. Ported from caltransClosures in @twinfile/feeds 0.2.17
 * (dist/roads/caltrans.js), MIT. The package is not a dependency. Live rows repeat
 * closureID, so each occurrence is keyed by the unique `index`.
 */
export function caltransEvents(body: unknown, now: number): CityEvent[] {
  const rows = body && typeof body === 'object' && Array.isArray((body as { data?: unknown }).data) ? (body as { data: unknown[] }).data : undefined;
  if (!rows) throw new Error('Caltrans lane closures: expected data[]');
  const out: CityEvent[] = [];
  for (const wrap of rows) {
    if (!wrap || typeof wrap !== 'object') continue;
    const r = ((wrap as { lcs?: unknown }).lcs ?? wrap) as Record<string, any>;
    const begin = r.location?.begin ?? {}, closure = r.closure ?? {}, stamp = closure.closureTimestamp ?? {}, rec = r.recordTimestamp ?? {};
    const lat = Number(begin.beginLatitude), lon = Number(begin.beginLongitude);
    const id = String(r.index ?? '');
    if (!id || !Number.isFinite(lat) || !Number.isFinite(lon) || !inBounds(lat, lon)) continue;
    const start = when(stamp.closureStartEpoch, stamp.closureStartDate, stamp.closureStartTime);
    const indefinite = String(stamp.isClosureEndIndefinite) === 'true';
    const end = indefinite ? undefined : when(stamp.closureEndEpoch, stamp.closureEndDate, stamp.closureEndTime);
    if (end != null && end < now) continue;
    if (start != null && start > now + 2 * DAY) continue;
    const full = String(closure.typeOfClosure ?? '') === 'Full';
    const route = begin.beginRoute ? String(begin.beginRoute) : 'Freeway';
    const place = begin.beginLocationName ? String(begin.beginLocationName) : undefined;
    const work = closure.typeOfWork ? String(closure.typeOfWork) : undefined;
    out.push({
      id: 'caltrans-lcs:' + id,
      kind: full ? 'road-closure' : 'traffic',
      source: 'caltrans-lcs',
      title: `${route} ${full ? 'closed' : 'lane closure'}${place ? ', ' + place : ''}`,
      detail: [closure.typeOfClosure, work, closure.lanesClosed ? 'lanes ' + closure.lanesClosed : ''].filter(Boolean).join(' · ') || undefined,
      lat, lon, place,
      t: when(rec.recordEpoch, rec.recordDate, rec.recordTime) ?? now,
      start, end,
      severity: full ? 2 : 1,
      basis: start != null && start > now ? 'scheduled' : 'observed',
      expires: now + 15 * 60e3,
      props: { direction: r.location?.travelFlowDirection, facility: closure.facility },
    });
  }
  return out;
}

export default defineAdapter({
  id: 'caltrans-lcs',
  intervalMs: 5 * 60e3,
  staleAfterMs: 20 * 60e3,
  async poll(ctx) {
    ctx.setEvents(caltransEvents(await ctx.json(URL, { timeoutMs: 40e3, maxBytes: 20e6 }), Date.now()));
  },
});
