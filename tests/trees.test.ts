import { describe, expect, it } from 'vitest';
import { bareGeometry, fineBare, fineLeafy, firGeometry, leafyGeometry, palmGeometry, splitTrees, treesNear } from '../web/src/engine/trees.ts';
import { CITY } from '../shared/city.ts';

const row = (n: number, height: number) => new Int16Array(Array.from({ length: n }, (_, i) => [i * 37 - 9000, 5, i * 91 - 12000, height]).flat());

describe('splitTrees', () => {
  it('draws each kind in its own shape, and marks those that drop their leaves', () => {
    const t = splitTrees(row(7, 100), new Uint8Array([1, 5, 7, 6, 2, 4, 3]));
    expect([...t.fir!.kind]).toEqual([5, 6]); expect([...t.palm!.kind]).toEqual([7]); expect([...t.ever!.kind]).toEqual([2, 3]); expect([...t.fall!.kind]).toEqual([9, 12]);
    expect(t.fir!.inst[0]).toBe(37 - 9000); expect(t.ever!.inst.length).toBe(8);
  });
  it('takes about one in seven unnamed trees over 12 m for a conifer, the same ones every time', () => {
    const a = splitTrees(row(700, 200)), n = a.fir!.kind.length;
    expect(n).toBeGreaterThan(60); expect(n).toBeLessThan(150); expect(splitTrees(row(700, 200))).toEqual(a); expect(splitTrees(row(700, 100)).fir).toBeUndefined();
  });
  it('keeps the share of trees in leaf that the city asks for, tall or short, and loses none', () => {
    for (const h of [100, 200]) { const t = splitTrees(row(4000, h)), n = (k: 'fir' | 'ever' | 'fall') => t[k]?.kind.length ?? 0; expect(n('fir') + n('ever') + n('fall')).toBe(4000); expect((n('fir') + n('ever')) / 4000).toBeCloseTo(CITY.look?.evergreen ?? 0.14, 1); }
  });
});

describe('tree shapes', () => {
  it.each([['leafy', leafyGeometry], ['bare', bareGeometry], ['palm', palmGeometry]] as const)('%s trees are light enough to draw by the thousand, and lighter further off', (_n, make) => {
    [[2, 240], [1, 100], [0, 20]].forEach(([detail, most]) => {
      const g = make(detail), p = g.getAttribute('position'); let top = 0, wide = 0; expect(p.count / 3).toBeLessThanOrEqual(most);
      for (let i = 0; i < p.count; i++) { top = Math.max(top, p.getY(i)); wide = Math.max(wide, Math.hypot(p.getX(i), p.getZ(i))); }
      expect(top).toBeGreaterThan(0.85); expect(top).toBeLessThan(1.25); expect(wide).toBeGreaterThan(0.6); expect(wide).toBeLessThan(1.6);
      expect(Object.keys(g.attributes).sort()).toEqual(['leaf', 'nrm', 'position']);
    });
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

describe('trees beside a visitor on a street', () => {
  it.each([['leafy', fineLeafy], ['bare', fineBare], ['palm', () => palmGeometry(3)]] as const)('%s ones stand as tall and as wide as the ordinary tree they replace', (name, make) => {
    const size = (g: ReturnType<typeof make>) => { const p = g.getAttribute('position'); let top = 0, wide = 0; for (let i = 0; i < p.count; i++) { top = Math.max(top, p.getY(i)); wide = Math.max(wide, Math.hypot(p.getX(i), p.getZ(i))); } return { top, wide, n: p.count / 3 }; };
    const fine = size(make()), plain = size({ leafy: leafyGeometry, bare: bareGeometry, palm: palmGeometry }[name](2));
    expect(Math.abs(fine.top - plain.top)).toBeLessThan(0.1); expect(Math.abs(fine.wide - plain.wide)).toBeLessThan(0.15); expect(fine.n).toBeGreaterThan(plain.n * 1.5); expect(fine.n).toBeLessThan(1000);
  });
  it('are only those close by, and only those the ordinary mesh was drawing', () => {
    const s = { inst: new Int16Array([0, 0, 0, 90, 16 * 50, 0, 0, 80, 16 * 200, 0, 0, 70, 16, 0, 16, 60]), kind: new Uint8Array([1, 2, 3, 4]) };
    expect([...treesNear(s, 4, 0, 0, 80).kind]).toEqual([1, 2, 4]); expect([...treesNear(s, 3, 0, 0, 80).kind]).toEqual([1, 2]); expect([...treesNear(s, 4, 200, 0, 80).inst]).toEqual([3200, 0, 0, 70]);
  });
});
