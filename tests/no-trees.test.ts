import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../server/src/core/load.ts';
import { check } from '../shared/city.ts';

const dc = () => JSON.parse(readFileSync(join(ROOT, 'cities/dc/city.json'), 'utf8'));

describe('noTrees', () => {
  it('keeps the White House and its North Portico drive clear in DC', () => {
    const boxes = check(dc(), 'dc').noTrees ?? [];
    const inside = (e: number, n: number) => boxes.some(([w, nn, ee, s]) => e > w && e < ee && n < nn && n > s);
    expect(inside(-117.1, 941.8)).toBe(true); // the scatter tree on the North Portico drive
    expect(inside(-137, 910)).toBe(true); // the residence itself
    expect(inside(-140.6, 954.0)).toBe(false); // the elm on the North Lawn stays
    expect(inside(-88.8, 861.2)).toBe(false); // the willow oak by the South Portico stays
  });

  it('refuses boxes the shader cannot use', () => {
    const bad = (noTrees: unknown) => () => check({ ...dc(), noTrees }, 'dc');
    expect(bad([[0, 0, 0, 0]])).toThrow(/noTrees/); // empty
    expect(bad([[10, 0, 0, 10]])).toThrow(/noTrees/); // west past east, south past north
    expect(bad(Array.from({ length: 17 }, () => [0, 1, 1, 0]))).toThrow(/noTrees/); // more than the shader holds
    expect(check({ ...dc(), noTrees: undefined }, 'dc').noTrees).toBeUndefined();
  });
  it('keeps downtown San Francisco clear and leaves its parks alone', () => {
    const boxes = check(JSON.parse(readFileSync('cities/sfbayarea/city.json', 'utf8')), 'sfbayarea').noTrees ?? [];
    const clear = (x: number, n: number) => boxes.some(([w, north, e, s]) => x > w && x < e && n < north && n > s);
    expect(clear(-4316, 277)).toBe(true); // Mechanics Monument, Market Street
    expect(clear(-6782, -3219)).toBe(false); // Mission Dolores Park
    expect(clear(-5290, 1210)).toBe(false); // Washington Square
  });
});
