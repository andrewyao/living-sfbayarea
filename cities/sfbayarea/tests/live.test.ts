import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CITY, check, historyExcluded } from '../../../shared/city.ts';
import { ROOT } from '../../../server/src/core/load.ts';
import { LAYERS } from '../../../web/src/live/layers.ts';
import { docks } from '../adapters/transit/bay-wheels.ts';
import { keepFlowLine, tilesFor } from '../../../server/src/adapters/roads/traffic.ts';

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


