import { describe, expect, it } from 'vitest';
import { firGeometry, splitFirs } from '../web/src/engine/trees.ts';

const row = (n: number, height: number) => new Int16Array(Array.from({ length: n }, (_, i) => [i * 37 - 9000, 5, i * 91 - 12000, height]).flat());

describe('splitFirs', () => {
  it('sends pointed and flat-topped conifers one way and every other tree the other', () => {
    const { firs, rest } = splitFirs(row(5, 100), new Uint8Array([1, 5, 7, 6, 2]));
    expect([...firs!.kind]).toEqual([5, 6]); expect([...rest!.kind]).toEqual([1, 7, 2]);
    expect(firs!.inst[0]).toBe(37 - 9000); expect(rest!.inst.length).toBe(12);
  });
  it('takes about one in seven unnamed trees over 12 m for a conifer, the same ones every time', () => {
    const a = splitFirs(row(700, 200)), b = splitFirs(row(700, 200)), n = a.firs!.kind.length;
    expect(n).toBeGreaterThan(60); expect(n).toBeLessThan(150); expect(a.firs!.inst).toEqual(b.firs!.inst); expect(n + a.rest!.kind.length).toBe(700);
    expect(splitFirs(row(700, 100)).firs).toBeNull();
  });
});

describe('firGeometry', () => {
  it('stands one unit tall, narrows upward, and is light enough to draw by the thousand', () => {
    for (const [detail, most] of [[1, 220], [0, 50]]) {
      const p = firGeometry(detail).getAttribute('position'), reach = [0, 0]; let top = 0;
      for (let i = 0; i < p.count; i++) { const r = Math.hypot(p.getX(i), p.getZ(i)); top = Math.max(top, p.getY(i)); reach[p.getY(i) > 0.7 ? 1 : 0] = Math.max(reach[p.getY(i) > 0.7 ? 1 : 0], r); }
      expect(top).toBeCloseTo(1.02, 1); expect(reach[1]).toBeLessThan(reach[0] * 0.6); expect(p.count / 3).toBeLessThanOrEqual(most);
    }
  });
});
