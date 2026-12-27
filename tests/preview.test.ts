import { describe, expect, it } from 'vitest';
import { seasonSun, withPreview } from '../web/src/engine/preview.ts';
import { sunMoon } from '../web/src/engine/sky.ts';

const rain = { wx: 'rain', text: 'Rain', tempC: 13.2, cloud: 1, precipMmH: 15.6, rainMmH: 15.6, snowMmH: 0, snowDepthM: 0, visibilityM: 1400, windMps: 7.1, windDir: 254 };

describe('season and weather preview', () => {
  it('leaves the live reading alone when nothing is previewed', () => {
    expect(withPreview(rain, null)).toBe(rain);
  });

  it('shows a dry seasonal sky, even while the city is in a storm', () => {
    for (const season of ['spring', 'summer', 'autumn'] as const) {
      const w = withPreview(rain, season)!;
      expect(w.wx, season).toBe('clear');
      expect(w.text, season).toBe('Clear');
      expect(w.precipMmH, season).toBe(0);
      expect(w.rainMmH, season).toBe(0);
      expect(w.snowMmH, season).toBe(0);
      expect(w.cloud, season).toBeLessThan(0.4);
      expect(w.visibilityM, season).toBeGreaterThan(10000);
      expect(w.windMps, season).toBe(rain.windMps);
    }
  });

  it('moves the sun to the season, at the same hour of the day', () => {
    const noon = Date.parse('2026-12-27T12:20:00-08:00'), alt = (p: Parameters<typeof seasonSun>[1]) => sunMoon(seasonSun(noon, p), 37.79, -122.35).sun.alt;
    expect(seasonSun(noon, null)).toBe(noon);
    expect(seasonSun(noon, 'rain')).toBe(noon);
    expect(seasonSun(noon, 'fog')).toBe(noon);
    expect(new Date(seasonSun(noon, 'summer')).toISOString()).toBe('2026-06-21T20:20:00.000Z');
    expect(alt('summer')).toBeGreaterThan(70);
    expect(alt('spring')).toBeGreaterThan(48);
    expect(alt('spring')).toBeLessThan(alt('summer'));
    expect(Math.abs(alt('spring') - alt('autumn'))).toBeLessThan(2);
    expect(alt('snow')).toBeLessThan(32);
  });

  it('lets a weather preview replace the live storm, including the words in the masthead', () => {
    expect(withPreview(rain, 'snow')).toMatchObject({ wx: 'snow', text: 'Snow', snowMmH: 3, precipMmH: 2 });
    expect(withPreview(rain, 'fog')).toMatchObject({ wx: 'fog', text: 'Fog', precipMmH: 0, rainMmH: 0, visibilityM: 700 });
    expect(withPreview(rain, 'rain')).toMatchObject({ wx: 'rain', text: 'Rain', precipMmH: 5 });
  });
});
