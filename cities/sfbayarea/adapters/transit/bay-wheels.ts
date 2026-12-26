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
