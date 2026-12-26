import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CITY, check, historyExcluded } from '../../../shared/city.ts';
import { ROOT } from '../../../server/src/core/load.ts';
import { LAYERS } from '../../../web/src/live/layers.ts';
import { docks } from '../adapters/transit/bay-wheels.ts';
import muni, { muniEntities, muniRouteId } from '../adapters/transit/muni.ts';
import { legOf, scheduleHref } from '../adapters/transit/_bart.ts';
import { localTime } from '../../../server/src/core/adapter.ts';
import { keepFlowLine, tilesFor } from '../../../server/src/adapters/roads/traffic.ts';
import type { AdapterContext } from '../../../server/src/core/adapter.ts';

const varint = (n: number) => {
  const o: number[] = [];
  let x = n;
  do { let b = x & 127; x = Math.floor(x / 128); if (x) b |= 128; o.push(b); } while (x);
  return o;
};
const bytes = (field: number, data: number[]) => [...varint(field * 8 + 2), ...varint(data.length), ...data];
const str = (field: number, s: string) => bytes(field, [...Buffer.from(s)]);
const vint = (field: number, n: number) => [...varint(field * 8), ...varint(n)];
const f32 = (field: number, n: number) => {
  const b = Buffer.alloc(4); b.writeFloatLE(n);
  return [...varint(field * 8 + 5), ...b];
};
/** A vehicle-position feed built in the test. Not a downloaded response. */
function positions(nowSec: number, rows: { id: string; route: string; lat: number; lon: number; t: number }[]): Buffer {
  const ents = rows.flatMap((r) => bytes(2, [
    ...str(1, r.id),
    ...bytes(4, [
      ...bytes(1, str(5, r.route)),
      ...bytes(2, [...f32(1, r.lat), ...f32(2, r.lon)]),
      ...vint(5, r.t),
      ...bytes(8, str(1, r.id)),
    ]),
  ]));
  return Buffer.from([...bytes(1, vint(3, nowSec)), ...ents]);
}

describe('planes', () => {
  it('offers the Aircraft layer for this city', () => {
    expect(CITY.text?.omitLayers ?? []).not.toContain('air');
    expect(LAYERS.some((l) => l.id === 'air')).toBe(true);
  });
});

describe('bikes', () => {
  const now = Date.parse('2026-12-26T15:00:00Z');
  const info = {
    data: {
      stations: [
        { station_id: 'soma', name: 'Folsom St at 3rd St', lat: 37.785, lon: -122.4, capacity: 19 },
        { station_id: 'far', name: 'Outside the map', lat: 36.5, lon: -121.0, capacity: 11 },
        { station_id: 'ghost', name: 'No status', lat: 37.78, lon: -122.41, capacity: 15 },
      ],
    },
  };
  const status = {
    last_updated: now / 1000,
    data: {
      stations: [
        { station_id: 'soma', num_bikes_available: 4, num_ebikes_available: 1, num_docks_available: 14, is_renting: 1, is_returning: 1, last_reported: now / 1000 },
        { station_id: 'far', num_bikes_available: 2, num_ebikes_available: 0, num_docks_available: 9, is_renting: 1, is_returning: 1, last_reported: now / 1000 },
      ],
    },
  };
  it('drops a station outside the map, or with no status', () => {
    const out = docks(info, status, now);
    expect(out.map((e) => e.id)).toEqual(['bay-wheels:soma']);
    expect(out[0].props.bikes).toBe(4);
    expect(CITY.noHistory).toContain('bay-wheels');
    expect(historyExcluded('bay-wheels')).toBe(true);
  });
});

describe('traffic', () => {
  const soma = { south: 37.768, west: -122.418, north: 37.795, east: -122.385 };
  const sf = { south: 37.70, west: -122.52, north: 37.835, east: -122.355 };
  const areas = [{ bounds: soma, zoom: 14 }, { bounds: sf, zoom: 11 }];
  it('counts 36 tiles by default, 4 for San Francisco at zoom 11, and 9 for SoMa at zoom 14', () => {
    expect(tilesFor(11).length).toBe(36);
    expect(tilesFor(11, sf).length).toBe(4);
    expect(tilesFor(14, soma).length).toBe(9);
  });
  it('does not draw a SoMa line twice', () => {
    expect(keepFlowLine(37.78, -122.40, areas, 0)).toBe(true);
    expect(keepFlowLine(37.78, -122.40, areas, 1)).toBe(false);
    expect(keepFlowLine(37.76, -122.45, areas, 1)).toBe(true);
  });
  it('refuses a bad traffic setting', () => {
    const raw = JSON.parse(readFileSync(join(ROOT, 'cities/sfbayarea/city.json'), 'utf8'));
    expect(() => check({ ...raw, traffic: { areas: [{ bounds: { south: 38, west: -122, north: 37, east: -121 }, zoom: 11 }] } }, 'sfbayarea')).toThrow(/traffic/);
    expect(() => check({ ...raw, traffic: { areas: [{ bounds: soma, zoom: 11.5 }] } }, 'sfbayarea')).toThrow(/zoom/);
    expect(() => check({ ...raw, traffic: { areas: [] } }, 'sfbayarea')).toThrow(/traffic/);
  });
});

describe('muni', () => {
  const now = 1_767_000_000_000;
  const routes = {
    N: { name: 'Judah', short: 'N', type: 0, color: '#005b95' },
    '38': { name: 'Geary', short: '38', type: 3 },
  };
  it('uses the rail route id and the bus short name, and drops a stale position', () => {
    const buf = positions(Math.floor(now / 1000), [
      { id: '1401', route: 'N', lat: 37.778, lon: -122.40, t: Math.floor(now / 1000) - 30 },
      { id: '8801', route: '38', lat: 37.777, lon: -122.396, t: Math.floor(now / 1000) - 20 },
      { id: 'old', route: '38', lat: 37.777, lon: -122.396, t: Math.floor(now / 1000) - 11 * 60 },
    ]);
    const out = muniEntities(buf, routes, now);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ kind: 'lightrail', label: 'N', props: { route: 'N' } });
    expect(out[1]).toMatchObject({ kind: 'bus', label: '38', props: { route: '38' } });
  });
  it('strips a prefix when the bare id is in the schedule', () => {
    expect(muniRouteId('SF:38', routes)).toBe('38');
    expect(muniRouteId('N', routes)).toBe('N');
  });
  it('does not request 511 again within 90 seconds, and errors carry no key', async () => {
    const secret = 'fixture-key-not-live';
    const cache = new Map<string, unknown>();
    let calls = 0;
    const list = muniEntities(positions(Math.floor(Date.now() / 1000), [
      { id: '8801', route: '38', lat: 37.777, lon: -122.396, t: Math.floor(Date.now() / 1000) },
    ]), routes, Date.now());
    cache.set('last', { at: Date.now(), list });
    cache.set('routes', routes);
    let shown: unknown;
    const ctx = {
      cacheGet: (k: string) => cache.get(k),
      cacheSet: (k: string, v: unknown) => { cache.set(k, v); },
      secret: () => secret,
      buffer: async (url: string) => { calls++; throw new Error('unexpected fetch ' + url.replace(secret, '***')); },
      setEntities: (e: unknown) => { shown = e; },
      log: () => {},
    } as unknown as AdapterContext;
    await muni.poll!(ctx);
    expect(calls).toBe(0);
    expect(JSON.stringify(shown)).not.toContain(secret);
    cache.delete('last');
    await expect(muni.poll!(ctx)).rejects.toThrow(/511|unexpected/);
    await muni.poll!(ctx).catch((err: Error) => {
      expect(err.message).not.toContain(secret);
    });
  });
});

describe('bart', () => {
  const midnight = localTime('2026-12-26 00:00:00')!;
  const plan = [
    { stop: 'A', arr: 3600, dep: 3600 },
    { stop: 'B', arr: 4200, dep: 4260 },
    { stop: 'C', arr: 4800, dep: 4800 },
  ];
  it('places a train half way, just before arrival, and not before it has left', () => {
    const half = legOf(plan, [{ stop: 'B', t: midnight + 4200_000 }], midnight + 3900_000, midnight);
    expect(half).toMatchObject({ from: 'A', to: 'B', u: 0.5 });
    const near = legOf(plan, [{ stop: 'B', t: midnight + 4200_000 }], midnight + 4140_000, midnight);
    expect(near?.u).toBeCloseTo(0.9, 5);
    expect(legOf(plan, [{ stop: 'A', t: midnight + 3600_000 }], midnight + 3300_000, midnight)).toBeUndefined();
  });
  it('leaves an unknown station unplaced and uses the previous midnight after midnight', () => {
    expect(legOf(plan, [{ stop: 'Z', t: midnight + 4200_000 }], midnight + 3900_000, midnight)).toBeUndefined();
    const late = [{ stop: 'A', arr: 25 * 3600 + 600, dep: 25 * 3600 + 600 }, { stop: 'B', arr: 25 * 3600 + 1200, dep: 25 * 3600 + 1200 }];
    const prev = localTime('2026-12-25 00:00:00')!;
    const now = localTime('2026-12-26 01:15:00')!;
    const leg = legOf(late, [{ stop: 'B', t: localTime('2026-12-26 01:20:00')! }], now, prev);
    expect(leg).toMatchObject({ from: 'A', to: 'B' });
    expect(leg!.u).toBeGreaterThan(0);
    expect(leg!.u).toBeLessThan(1);
  });
  it('chooses the dated schedule that covers today', () => {
    const html = '<a href="/dev/schedules/google_transit.zip">latest</a><a href="/sites/default/files/2026-12/google_transit_20260810-20270108_v06.zip">now</a><a href="/sites/default/files/2026-12/google_transit_20270111-20270806_v01.zip">next</a>';
    expect(scheduleHref(html, '20261226')).toBe('https://www.bart.gov/sites/default/files/2026-12/google_transit_20260810-20270108_v06.zip');
  });
});


