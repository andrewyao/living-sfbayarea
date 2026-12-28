import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { check } from '../shared/city.ts';
import { ROOT } from '../server/src/core/load.ts';
import { MATS, palette } from '../web/src/engine/ground.ts';
import { STYLES, paint } from '../web/src/engine/buildings.ts';

const city = (id: string) => JSON.parse(readFileSync(join(ROOT, `cities/${id}/city.json`), 'utf8'));
const base = () => ({ ...city('dc'), look: undefined });

describe('city look', () => {
  it('leaves the engine palette alone for a city with no look', () => {
    for (const id of ['boston', 'seattle']) expect(city(id).look, id).toBeUndefined();
    const engine = palette();
    expect(palette({})).toEqual(engine);
    expect(engine.map(([n]) => n)).toEqual(Object.keys(MATS));
  });

  it('lays a city colour over only the materials it names', () => {
    const engine = palette(), over = palette({ park: '#112233' });
    expect(over.find(([n]) => n === 'park')?.[1]).toBe('#112233');
    expect(over.filter(([n]) => n !== 'park')).toEqual(engine.filter(([n]) => n !== 'park'));
  });

  it('names only ground materials the engine draws, in DC', () => {
    const dc = check(city('dc'), 'dc');
    expect(Object.keys(dc.look?.ground ?? {}).filter((k) => !(k in MATS))).toEqual([]);
    expect(dc.look?.ground?.water).not.toBe('#4f7f8e');
  });

  it('refuses a look it cannot draw', () => {
    expect(() => check({ ...base(), look: { ground: { park: 'green' } } }, 'dc')).toThrow(/look.ground.park/);
    expect(() => check({ ...base(), look: { water: ['#000000'] } }, 'dc')).toThrow(/look.water/);
    expect(() => check({ ...base(), look: { grade: { sat: 3 } } }, 'dc')).toThrow(/look.grade.sat/);
    expect(() => check({ ...base(), look: { grade: { warm: [2, 1, 1] } } }, 'dc')).toThrow(/look.grade.warm/);
    expect(() => check({ ...base(), look: { grade: { haze: 0 } } }, 'dc')).toThrow(/look.grade.haze/);
    expect(() => check({ ...base(), look: { evergreen: 75 } }, 'dc')).toThrow(/look.evergreen/);
    expect(check({ ...base(), look: { grade: { sat: 1.1 } } }, 'dc').look?.grade?.sat).toBe(1.1);
  });

  it('takes wall colours for styles the engine draws, and refuses anything else', () => {
    const sf = JSON.parse(readFileSync(new URL('../cities/sfbayarea/city.json', import.meta.url), 'utf8'));
    expect(Object.keys(sf.look.walls).filter((k) => !STYLES.includes(k))).toEqual([]);
    for (const walls of [{ wood: 'cream' }, { wood: [] }, { wood: ['cream'] }, ['#ffffff']]) expect(() => check({ ...base(), look: { walls } }, 'dc')).toThrow(/look.walls/);
    expect(paint()).toBe(''); expect(paint({ brick: ['#ffffff', '#000000'] })).toContain('if(st==1)'); expect(paint({ tin: ['#ffffff'] })).toBe('');
  });
});
