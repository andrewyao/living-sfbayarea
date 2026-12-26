import { describe, expect, it } from 'vitest';
import { CITY, historyExcluded } from '../../../shared/city.ts';
import { LAYERS } from '../../../web/src/live/layers.ts';
import { docks } from '../adapters/transit/bay-wheels.ts';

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

