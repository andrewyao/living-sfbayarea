import { defineAdapter, distM, localTime, plain, redact } from '../../../../server/src/core/adapter.ts';
import { inBounds, type CityEvent } from '../../../../shared/model.ts';

const DAY = 24 * 3600e3;
/** SoMa, the middle of the opening view. */
const SOMA = { lat: 37.7815, lon: -122.4015 };

function when(row: Record<string, unknown>): { start?: number; end?: number } {
  const start = typeof row.start_dt === 'string' ? localTime(row.start_dt) : undefined;
  const end = typeof row.end_dt === 'string' ? localTime(row.end_dt) : undefined;
  return { start, end };
}

function pathOf(shape: unknown): [number, number][] | undefined {
  if (!shape || typeof shape !== 'object') return undefined;
  const coords = (shape as { coordinates?: unknown }).coordinates;
  if (!Array.isArray(coords) || !coords.length) return undefined;
  const path: [number, number][] = [];
  for (const c of coords) {
    if (!Array.isArray(c) || c.length < 2) continue;
    const lon = Number(c[0]), lat = Number(c[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    path.push([lat, lon]);
  }
  return path.length ? path : undefined;
}

function nice(s: string): string {
  return s.toLowerCase().replace(/\b0+(\d)/g, '$1').replace(/\b([a-z])/g, (ch) => ch.toUpperCase())
    .replace(/\bSt\b/g, 'St').replace(/\bAve\b/g, 'Ave').replace(/\bBlvd\b/g, 'Blvd').replace(/\bMc([a-z])/g, (_, ch) => 'Mc' + ch.toUpperCase());
}

/** Permitted street closures from DataSF. Pure, so fixtures need no network. */
export function streetClosures(rows: unknown, now: number): CityEvent[] {
  if (!Array.isArray(rows)) throw new Error('SF street closures: expected a list');
  const kept: { e: CityEvent; d: number }[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const row = raw as Record<string, unknown>;
    if (row.status !== 'Permitted') continue;
    const { start, end } = when(row);
    if (start == null || end == null) continue;
    if (end < now || start > now + 2 * DAY) continue;
    const path = pathOf(row.shape);
    if (!path) continue;
    const lat = path[Math.floor(path.length / 2)][0], lon = path[Math.floor(path.length / 2)][1];
    if (!inBounds(lat, lon)) continue;
    const street = nice(plain(row.street, 60) || 'Street');
    const from = plain(row.from_st, 40), to = plain(row.to_st, 40);
    const span = from && to ? `, ${nice(from)} to ${nice(to)}` : '';
    const shared = row.type === 'Roadway Shared Spaces';
    const closed = row.veh_imp === 'all-lanes-closed' || shared;
    const id = String(row.objectid ?? '');
    if (!id) continue;
    kept.push({
      d: distM(SOMA.lat, SOMA.lon, lat, lon),
      e: {
        id: 'sf-street-closures:' + id,
        kind: closed ? 'road-closure' : 'traffic',
        source: 'sf-street-closures',
        title: `${street} ${closed ? 'closed' : 'restricted'}${span}`,
        detail: redact(plain(row.case_name, 160)) || undefined,
        lat, lon, place: street,
        t: (typeof row.data_as_of === 'string' ? localTime(row.data_as_of) : undefined) ?? now,
        start, end,
        severity: shared ? 0 : closed ? 2 : 1,
        basis: start > now ? 'scheduled' : 'observed',
        expires: now + 2 * 3600e3,
        props: { path, type: row.type },
      },
    });
  }
  kept.sort((a, b) => a.d - b.d);
  return kept.slice(0, 300).map((x) => x.e);
}

export default defineAdapter({
  id: 'sf-street-closures',
  intervalMs: 60 * 60e3,
  staleAfterMs: 6 * 3600e3,
  async poll(ctx) {
    const now = Date.now();
    const until = new Date(now + 2 * DAY).toISOString().slice(0, 19);
    const since = new Date(now - DAY).toISOString().slice(0, 19);
    // SODA compares the stored local timestamps. The window is widened by a day so a UTC cut does not drop a local evening.
    const url = 'https://data.sf.gov/resource/8x25-yybr.json?$limit=5000&$where=' + encodeURIComponent(`status='Permitted' AND end_dt >= '${since}' AND start_dt <= '${until}'`);
    ctx.setEvents(streetClosures(await ctx.json(url, { timeoutMs: 30e3, maxBytes: 20e6 }), now));
  },
});
