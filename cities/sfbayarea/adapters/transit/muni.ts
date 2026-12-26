import { defineAdapter } from '../../../../server/src/core/adapter.ts';
import { inBounds, type Entity } from '../../../../shared/model.ts';
import { gtfsRoutes, vehiclePositions, type GtfsRoute } from '../../../../server/src/adapters/transit/_gtfs.ts';
import { kindOf } from '../../../../server/src/adapters/transit/gtfs-rt.ts';

const EVERY = 90e3, DAY = 24 * 3600e3;
const GTFS = 'https://muni-gtfs.apps.sfmta.com/data/muni_gtfs-current.zip';

/** Route ids in a 511 feed sometimes carry an agency prefix. Keep one tested normalizer. */
export function muniRouteId(id: string, routes: Record<string, GtfsRoute>): string {
  if (routes[id]) return id;
  const bare = id.replace(/^SF[:_-]?/i, '');
  return routes[bare] ? bare : id;
}

/** One GTFS-realtime message to map entities. Pure, so it can be tested without the network. */
export function muniEntities(buf: Buffer, routes: Record<string, GtfsRoute>, now: number): Entity[] {
  const d = vehiclePositions(buf), out: Entity[] = [];
  for (const v of d.vehicles) {
    const t = v.t ?? d.t ?? now;
    if (!v.id || !v.route || !inBounds(v.lat, v.lon) || now - t > 10 * 60e3) continue;
    const rid = muniRouteId(v.route, routes), r = routes[rid], kind = kindOf(r?.type), short = r?.short ?? rid;
    out.push({
      id: 'muni:' + v.id, kind, source: 'muni', basis: 'observed', label: short, lat: v.lat, lon: v.lon,
      heading: v.bearing, speed: v.speed, t, expires: now + 4 * 60e3,
      // shapes.json keys rail by route_id and buses by short name; props.route must match, or the vehicle leaves its line
      props: { route: kind === 'bus' ? short : rid, routeName: r?.name, agency: 'Muni', vehicle: v.label ?? v.id, color: r?.color },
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
    const raw = ctx.secret('API_511_KEY')!, key = encodeURIComponent(raw);
    let feed: Buffer;
    try {
      feed = await ctx.buffer(`https://api.511.org/transit/vehiclepositions?api_key=${key}&agency=SF`, { timeoutMs: 15e3, headers: { accept: 'application/x-google-protobuf' } });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(msg.split(raw).join('***').split(key).join('***'));
    }
    const list = muniEntities(feed, routes, now);
    ctx.cacheSet('last', { at: now, list }, 10 * 60e3);
    ctx.setEntities(list);
  },
});
