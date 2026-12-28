import { describe, expect, it } from 'vitest';
import { spreadWalls } from '../web/src/engine/walls.ts';

/** A box 8 m by 20 m and 9 m tall, as tools/bake/facade.py writes it: the short wall faces the street, and the roof has corners of its own. */
function box(codes = [128 + 16, 40, 16, 40]) {
  const at = [[0, 0], [8, 0], [8, -20], [0, -20]], p: number[] = [], c: number[] = [], i: number[] = [];
  for (const [y, k] of [[0, null], [9, codes], [9, null]] as const) at.forEach(([x, z], n) => { p.push(x * 16, y * 16, z * 16, y * 8); c.push(90, 80, 70, k ? k[n] : 0); });
  for (let a = 0; a < 4; a++) { const j = (a + 1) % 4; i.push(a, j, 4 + a, j, 4 + j, 4 + a); } i.push(8, 9, 10, 8, 10, 11);
  return { p: Int16Array.from(p), a: new Uint8Array(48).fill(7), c: Uint8Array.from(c), i: Uint16Array.from(i) } as Record<string, any>;
}
/** The four numbers at each corner of triangle t. */
const corners = (s: Record<string, any>, t: number) => [0, 1, 2].map((k) => [...s.w.slice(s.i[t * 3 + k] * 4, s.i[t * 3 + k] * 4 + 4)]);

describe('spreadWalls', () => {
  it('measures every wall from its own corner, and moves nothing', () => {
    const before = box(), s = box(); spreadWalls(s);
    [8, 20, 8, 20].forEach((width, a) => { const seen = [...corners(s, a * 2), ...corners(s, a * 2 + 1)]; expect(seen.map((v) => v[0] / 16)).toEqual([0, width, 0, width, width, 0]); for (const v of seen) { expect(v[2] / 8).toBe(9); expect(v[3]).toBe([144, 40, 16, 40][a]); } expect(new Set(seen.map((v) => v[1])).size).toBe(1); });
    for (let k = 0; k < s.i.length; k++) expect([...s.p.slice(s.i[k] * 4, s.i[k] * 4 + 4)]).toEqual([...before.p.slice(before.i[k] * 4, before.i[k] * 4 + 4)]);
    expect([s.a, s.c, s.w].map((x) => x.length)).toEqual([s.p.length, s.p.length, s.p.length]); expect(s.p.length / 4).toBe(20);
  });
  it('leaves the roof alone, and a tile without codes', () => {
    const s = box(); spreadWalls(s); for (const v of [...corners(s, 8), ...corners(s, 9)]) expect(v).toEqual([0, 0, 0, 0]);
    const plain = box([0, 0, 0, 0]), p = plain.p; spreadWalls(plain); expect(plain.p).toBe(p); expect(plain.w).toBeUndefined();
  });
  it('measures the end of a pitched roof to either side of its peak', () => {
    const s: Record<string, any> = { p: Int16Array.from([0, 96, 0, 48, 128, 96, 0, 48, 64, 128, 0, 64]), a: new Uint8Array(12), c: Uint8Array.from([1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 129]), i: Uint16Array.from([0, 1, 2]) };
    spreadWalls(s); expect(corners(s, 0).map((v) => Math.abs(v[0]))).toEqual([64, 64, 0]); expect(corners(s, 0)[0][0]).toBe(-corners(s, 0)[1][0]);
  });
});
