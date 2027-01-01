import { describe, expect, it } from 'vitest';
import { carGeometry, miniature, SHAPES, type CarKind } from '../web/src/live/car-shapes.ts';

describe.each(Object.keys(SHAPES) as CarKind[])('the %s', (kind) => {
  const S = SHAPES[kind], size = (plain: boolean, parked = false) => { const g = carGeometry(kind, parked, plain); g.computeBoundingBox(); return { g, b: g.boundingBox!, tris: g.getAttribute('position').count / 3 }; };
  it('stands on its wheels at its stated size, near and far alike', () => {
    for (const plain of [false, true]) { const { b } = size(plain); expect(b.min.y).toBeGreaterThan(-0.01); expect(b.min.y).toBeLessThan(0.02); expect(b.max.z - b.min.z).toBeCloseTo(S.L, 0); expect(b.max.y).toBeGreaterThan(S.H - 0.03); expect(b.max.y).toBeLessThan(S.H + (S.sensors ? 0.45 : 0.1)); expect(b.max.x).toBeCloseTo(-b.min.x, 2); }
  });
  it('is lighter from afar, and shades every corner', () => { const full = size(false), plain = size(true); expect(full.tris).toBeLessThan(3200); expect(plain.tris).toBeLessThan(full.tris / 2); const n = full.g.getAttribute('normal'); for (let i = 0; i < n.count; i++) expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 2); });
  it('lights its lamps only when driving', () => { const lit = (parked: boolean) => [...(size(false, parked).g.getAttribute('glow').array as Float32Array)].filter((g) => g === 2 || g === 3).length; expect(lit(false)).toBeGreaterThan(0); expect(lit(true)).toBe(0); });
  it('is far lighter from above, the same size, and keeps its lamps', () => { const g = miniature(kind); g.computeBoundingBox(); const b = g.boundingBox!; expect(g.getAttribute('position').count / 3).toBeLessThan(240); expect(b.max.z - b.min.z).toBeCloseTo(S.L, 1); expect(b.min.y).toBeGreaterThan(-0.06); expect(b.max.y).toBeGreaterThan(S.H - 0.05); expect(b.max.y).toBeLessThan(S.H + (S.sensors ? 0.45 : 0.1)); expect(new Set(g.getAttribute('glow').array)).toContain(2); expect(new Set(g.getAttribute('glow').array)).toContain(3); });
});
