import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { onCity } from '../../../web/src/engine/camera.ts';
import { pathLength, type Walk } from '../../../web/src/engine/path.ts';
import { walkNear } from '../../../web/src/ui/walk.ts';

const walks: Walk[] = JSON.parse(readFileSync(join(__dirname, '..', 'walks.json'), 'utf8'));
const LENGTH: Record<string, number> = { market: 5009, valencia: 3011, lombard: 4080 };

describe('the streets to walk', () => {
  it('has the three streets', () => { expect(walks.map((w) => w.id).sort()).toEqual(Object.keys(LENGTH).sort()); });
  it.each(walks.map((w) => [w.id, w] as const))('%s runs the length of the street on the map without doubling back', (id, w) => {
    expect(w.line.every(([x, z]) => onCity(x, z))).toBe(true);
    expect(Math.abs(pathLength(w.line) / LENGTH[id] - 1)).toBeLessThan(0.05);
    const way = w.line.slice(1).map(([x, z], i) => Math.atan2(z - w.line[i][1], x - w.line[i][0]) * (180 / Math.PI));
    const turns = way.slice(1).map((a, i) => Math.abs(((((a - way[i]) % 360) + 540) % 360) - 180));
    expect(Math.max(...turns)).toBeLessThan(90);   // the crooked block, simplified, turns 55 at most
  });
  it('is offered beside its street, and not by a Market Street in another city', () => {
    const market = walks.find((w) => w.id === 'market')!, [x, z] = market.line[5];
    expect(walkNear(x, z, walks)?.walk.id).toBe('market');
    expect(walkNear(35425, 49484, walks)).toBeNull();
  });
});
