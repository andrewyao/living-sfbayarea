import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Batch } from '../web/src/live/models.ts';
import { kerbs, PART, STEP } from '../web/src/engine/kerbs.ts';
import { MATS } from '../web/src/engine/ground.ts';
import { pavement } from '../web/src/engine/roads.ts';
import { curbFrom, dress, type Ground } from '../web/src/live/dressing.ts';
import { FIXTURES, fixtureGeometry, HEADS } from '../web/src/live/street-shapes.ts';
import { nearestOn, type Line } from '../web/src/engine/path.ts';

/** A street along x, 14 m from curb to curb with 4 m of sidewalk each side, crossed at x = 100 by another, with an island in the middle from 40 to 60. */
const cross = (x: number) => Math.abs(x - 100) < 9;
const STREET: Ground = { pavedAt: (x, z) => Math.abs(z) < 7 || cross(x), walkedAt: (x, z) => (Math.abs(z) >= 7 && Math.abs(z) < 11 && !cross(x)) || (Math.abs(z) < 1.5 && x > 40 && x < 60), treesAt: () => [{ x: 20, z: 8.2 }, { x: 28, z: -8.2 }] };
const line: Line = [[-200, 0], [300, 0]], walk = (id: string) => ({ id, line });

describe('what stands beside a walk', () => {
  const all = ['market', 'valencia', 'lombard'].map((id) => dress(STREET, walk(id), 0, 500));
  it('is on the sidewalk, clear of the road, side streets and islands, with drains in the gutter', () => {
    for (const items of all) { expect(items.length).toBeGreaterThan(60); for (const o of items) { expect(STREET.walkedAt(o.x, o.z)).toBe(o.kind !== 'drain'); expect(Math.abs(o.z)).toBeGreaterThan(o.kind === 'drain' ? 6.4 : 7.2); expect(Math.abs(o.x - 100)).toBeGreaterThan(9); } }
  });
  it('faces the road and leaves room between one thing and the next, and round a tree', () => {
    for (const items of all) for (const o of items) {
      expect(o.dz * o.z).toBeLessThan(0); if (o.kind === 'grate') continue;
      for (const q of items) if (q !== o && q.kind !== 'grate') expect(Math.hypot(q.x - o.x, q.z - o.z)).toBeGreaterThan(0.6);
      if (o.kind !== 'drain') for (const t of STREET.treesAt(0, 0, 0)) expect(Math.hypot(t.x - o.x, t.z - o.z)).toBeGreaterThan(0.9);
    }
  });
  it('stays put as the visitor walks on', () => {
    const key = (o: { kind: string; x: number; z: number }) => `${o.kind} ${o.x.toFixed(2)} ${o.z.toFixed(2)}`, inside = (l: ReturnType<typeof dress>) => l.filter((o) => { const s = nearestOn(line, o.x, o.z).s; return s > 130 && s < 270; }).map(key).sort();
    expect(inside(dress(STREET, walk('market'), 100, 300))).toEqual(inside(dress(STREET, walk('market'), 124, 340)));
  });
  it('has globes on Market Street and arms over the road elsewhere, each in reach of the next', () => {
    for (const [i, kind] of (['standard', 'lamp', 'lamp'] as const).entries()) { const x = all[i].filter((o) => HEADS[o.kind]).map((o) => { expect(o.kind).toBe(kind); return o.x; }).sort((a, b) => a - b); for (let k = 1; k < x.length; k++) expect(x[k] - x[k - 1]).toBeLessThan(40); }
  });
  it('looks past an island for the curb, and finds none down a side street', () => { expect(curbFrom(STREET, 50, 0, 0, 1)).toBeCloseTo(7, 1); expect(curbFrom(STREET, 100, 0, 0, 1)).toBeNull(); });
});

describe('the shapes', () => {
  it.each(FIXTURES)('%s stands on the ground, whole, and is simpler from afar', (kind) => {
    const [full, plain] = [fixtureGeometry(kind), fixtureGeometry(kind, true)].map((g) => { g.computeBoundingBox(); return g; }), b = full.boundingBox!; expect(b.min.y).toBeGreaterThan(-0.08); expect(b.min.y).toBeLessThan(0.03); expect(b.max.y).toBeLessThan(9);
    for (const k of ['position', 'normal']) expect(Array.from(full.getAttribute(k).array).every(Number.isFinite)).toBe(true); expect(plain.getAttribute('position').count).toBeLessThanOrEqual(full.getAttribute('position').count);
  });
});

describe('raised sidewalks', () => {
  /** Road for z under 10, sidewalk beyond it to 14, in a tile about the origin. */
  const p: number[] = [], a: number[] = [], idx: number[] = [], quad = (x0: number, z0: number, x1: number, z1: number, at: number[]) => { const n = p.length / 4; for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) { p.push(x * 16, 80, z * 16, 0); a.push(...at); } idx.push(n, n + 1, n + 2, n, n + 2, n + 3); };
  quad(0, 10, 30, 14, [MATS.sidewalk, 128, 0, 0]); quad(30, 10, 60, 14, [MATS.sidewalk, 128, 0, 0]); quad(0, 0, 60, 10, [MATS.street, 128, 0, 240]);
  const P = Int16Array.from(p), A = Uint8Array.from(a), road = pavement(P, A, idx, 0, 0)!, k = kerbs(P, A, idx, 0, 0, road, () => 0)!;
  const rows = Array.from({ length: k.attr.length / 4 }, (_, i) => ({ z: k.pos[i * 4 + 2] / 16, y: k.pos[i * 4 + 1] / 16 - 5, part: k.attr[i * 4 + 2] }));
  it('stand a step above the road', () => { const flags = rows.filter((r) => r.part === PART.flags); expect(flags).toHaveLength(12); for (const r of flags) expect(r.y).toBeCloseTo(STEP); });
  it('have a kerb only where the road is, and not on a seam or at the back', () => { const stone = rows.filter((r) => r.part === PART.stone); expect(stone).toHaveLength(2 * 3 * 4); for (const r of stone) expect(Math.abs(r.z - 10)).toBeLessThan(0.2); });
  it('keep their kerb where rounding left a sliver of paving along it', () => {
    const n = p.length / 4, more = kerbs(Int16Array.from([...p, 0, 80, 160, 0, 480, 80, 160, 0, 240, 80, 161, 0]), Uint8Array.from([...a, ...[0, 1, 2].flatMap(() => [MATS.sidewalk, 128, 0, 0])]), [...idx, n, n + 1, n + 2], 0, 0, road, () => 0)!;
    const stones = (o: typeof k) => Array.from({ length: o.attr.length / 4 }, (_, i) => o.attr[i * 4 + 2]).filter((v) => v === PART.stone).length; expect(stones(more)).toBe(stones(k));
  });
  it('are found under the feet, apart from the road', () => { const walked = pavement(P, A, idx, 0, 0, 'sidewalk')!; expect([walked(20, 12), walked(20, 5), road(20, 5), road(20, 12)]).toEqual([true, false, true, false]); });
});

it('a batch that outgrows its mesh leaves no shadow of the old one behind', () => {
  const casters: THREE.Object3D[] = [], b = new Batch(fixtureGeometry('meter', true), false, new THREE.Group(), (o) => casters.push(o)); for (let i = 0; i < 90; i++) b.add(new THREE.Matrix4(), new THREE.Color(), 0, 0); b.flush();
  expect(casters.filter((o) => o.visible)).toEqual([b.mesh]); expect(b.mesh.count).toBe(90); b.flush(); expect(casters.some((o) => o.visible)).toBe(false);
});

it('no meters stand where there is no room to park', () => {
  const at = (half: number): Ground => ({ pavedAt: (_, z) => Math.abs(z) < half, walkedAt: (_, z) => Math.abs(z) >= half && Math.abs(z) < half + 3, treesAt: () => [] }), kinds = (half: number) => dress(at(half), { id: 'lombard', line: [[0, 0], [300, 0]] }, 0, 300).map((o) => o.kind);
  expect(kinds(7)).toContain('meter'); expect(kinds(5.5)).not.toContain('meter'); expect(kinds(5.5)).toContain('lamp');
});
