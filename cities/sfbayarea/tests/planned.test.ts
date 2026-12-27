import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stateLabel } from '../../../web/src/live/future.ts';

/** The checked lists of planned buildings and works that the bake reads (cities/sfbayarea/bake/planned.py). */
const DIR = join(__dirname, '..', 'planned');
const read = (f: string) => JSON.parse(readFileSync(join(DIR, f), 'utf8'));
const projects: any[] = read('projects.json').projects, works: any[] = read('works.json').works;
const city = JSON.parse(readFileSync(join(__dirname, '..', 'city.json'), 'utf8'));

describe('the city to come', () => {
  it('ships the buildings and the works as products', () => { expect(city.products.future).toBe(true); expect(city.products.overlays).toBe(true); });

  it('never calls a proposed building under construction', () => {
    expect(stateLabel(2)).toBe('Proposed'); expect(stateLabel(1)).toBe('Under construction'); expect(stateLabel(0)).toBe('Approved, not yet built');
  });

  it('gives every building a state, a known height basis and a source for its shape', () => {
    const ids = new Set<string>();
    for (const p of projects) {
      expect(ids.has(p.id), p.id).toBe(false); ids.add(p.id);
      expect(['construction', 'approved', 'proposed']).toContain(p.status);
      expect(['published', 'stories', 'none']).toContain(p.heightFrom);
      expect(['model', 'plans', 'parcel', 'site']).toContain(p.shapeFrom);
      expect(p.parcels.length, p.id).toBeGreaterThan(0);
      if (p.heightFrom === 'published') expect(p.heightFt, p.id).toBeGreaterThan(0);
      if (p.heightFrom === 'stories') expect(p.stories, p.id).toBeGreaterThan(0);
      if (p.shapeFrom === 'plans' || p.shapeFrom === 'model') { expect(existsSync(join(DIR, p.geometry)), p.id).toBe(true); expect(p.geometrySource, p.id).toMatch(/^https:\/\//); expect(p.revision, p.id).toBeTruthy(); }
      else expect(p.geometry, p.id).toBeNull();
      if (p.link) expect(p.link, p.id).toMatch(/^https:\/\//);
      expect(p.checked === null || /^\d{4}-\d{2}-\d{2}$/.test(p.checked), p.id).toBe(true);
    }
  });

  it('gives every work a state, a link, and a source and precision for each line it draws', () => {
    for (const w of works) {
      expect(['construction', 'planned', 'study']).toContain(w.state);
      expect(['extension', 'station', 'existing-line-upgrade', 'service', 'street', 'structure']).toContain(w.kind);
      expect(w.link, w.id).toMatch(/^https:\/\//);
      expect(w.opens, w.id).toBeNull();                    // no agency gives a service opening date for any of these yet
      if (!w.geometry) continue;
      const g = read(w.geometry);
      expect(g.features.length, w.id).toBeGreaterThan(0);
      for (const f of g.features) {
        expect(['design', 'approximate', 'schematic'], w.id).toContain(f.properties.precision);
        expect(f.properties.geometrySource, w.id).toBeTruthy();
        if (f.geometry.type === 'Point') expect(f.properties.name, w.id).toBeTruthy();
        for (const [lon, lat] of (f.geometry.type === 'Point' ? [f.geometry.coordinates] : f.geometry.type === 'LineString' ? f.geometry.coordinates : f.geometry.coordinates.flat()))
          expect(lon < -122.3 && lon > -122.55 && lat > 37.7 && lat < 37.84, `${w.id} ${lon},${lat}`).toBe(true);
      }
      if (w.state === 'study') expect(g.features.every((f: any) => f.properties.role === 'corridor'), w.id).toBe(true);
    }
  });

  it('draws The Portal as a sketch with two stations of its own', () => {
    const g = read(works.find((w) => w.id === 'the-portal').geometry), line = g.features.find((f: any) => f.properties.role === 'corridor'), st = g.features.filter((f: any) => f.properties.role === 'station');
    expect(line.properties.precision).toBe('schematic'); expect(line.geometry.coordinates.length).toBe(7);
    expect(st.map((f: any) => f.properties.name).sort()).toEqual(['Fourth & Townsend', 'Salesforce Transit Center']);
  });

  it('keeps finished work out of what is to come', () => {
    for (const w of works) expect(`${w.id} ${w.name}`).not.toMatch(/folsom/i);
    const t = works.find((w) => w.id === 'transbay-howard'); expect(t.state).toBe('construction'); expect(t.summary).toMatch(/not new stops/);
  });
});
