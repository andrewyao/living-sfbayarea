import { describe, expect, it } from 'vitest';
import { MATS } from '../web/src/engine/ground.ts';
import { HIGHWAY, readRoads, SIDEWALK, STREET, stretch } from '../web/src/engine/roads.ts';

/** A road 100 m long and 12 m wide from west to east, as a ribbon. */
const ribbon = (mat: number, y = 0) => { const p: number[] = [], a: number[] = []; for (const x of [0, 50, 100]) for (const e of [-1, 1]) { p.push(x * 16, y * 16, e * 96, x * 4); a.push(mat, e < 0 ? 0 : 255, 48, 16 + 3); } return { p, a }; };
const box = (x0: number, z0: number, x1: number, z1: number, mat: number, info: number) => ({ p: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].flatMap(([x, z]) => [x * 16, 0, z * 16, 0]), a: [0, 1, 2, 3].flatMap(() => [mat, 128, 0, info]) });

describe('the roads of a tile', () => {
  it('are told by the ground’s own materials', () => expect([STREET, HIGHWAY, SIDEWALK]).toEqual([MATS.street, MATS.highway, MATS.sidewalk]));
  it('are read from the ground and from both kinds of bridge, each with its height', () => {
    const g = ribbon(STREET), s = ribbon(HIGHWAY, 9), d = ribbon(HIGHWAY, 60), out = readRoads({ op: Int16Array.from(g.p), oa: Uint8Array.from(g.a), sp: Int16Array.from(s.p), sa: Uint8Array.from(s.a), dp: Int16Array.from(d.p), da: Uint8Array.from(d.a) }, 1000, 0);
    expect(out.curbed).toBe(false); expect(out.roads!.map((q) => [q.x[0], q.y])).toEqual([[1000, undefined]]); expect(out.decks!.map((q) => q.y![1])).toEqual([9, 60]);
  });
  it('know the way round a median where the curbs are mapped', () => {
    const r = ribbon(STREET), road = box(0, -8, 100, 8, STREET, 240), isle = box(40, -6, 60, -3, SIDEWALK, 0), quad = (n: number) => [n, n + 1, n + 2, n, n + 2, n + 3];
    const out = readRoads({ op: Int16Array.from([...r.p, ...road.p, ...isle.p]), oa: Uint8Array.from([...r.a, ...road.a, ...isle.a]), oi: [...quad(6), ...quad(10)] }, 0, 0), [q] = out.roads!; expect(out.curbed).toBe(true);
    expect(q.over![0][6]).toBeGreaterThan(0.5); expect(q.over![0][0]).toBe(0); expect(Math.max(...q.over![2])).toBe(0);
  });
  it('are found by the distance along them', () => { const q = { s: [0, 10, 20, 40] } as any; expect([-5, 0, 10, 10.1, 25, 99].map((s) => stretch(q, s))).toEqual([1, 1, 1, 2, 3, 3]); });
});
