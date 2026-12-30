import type * as THREE from 'three';
import { paint, Skin, type Paint, type V } from './car-shapes.ts';
import { SURFACE } from './models.ts';

/** What stands on a sidewalk, modeled in metres with its foot at the origin and its face to the road, which lies toward -Z.
 *  Edges are chamfered, because a real edge is never sharp and the chamfer is what catches the light. Nothing carries a name or a badge. */
export type Fixture = 'lamp' | 'standard' | 'meter' | 'hydrant' | 'bin' | 'bench' | 'rack' | 'news' | 'cabinet' | 'sign' | 'bollard' | 'grate' | 'drain';

const S = SURFACE, GREEN = paint('#1f3a2e', 0, S.enamel), GREY = paint('#5c6165', 0, S.enamel), STEEL = paint('#8b8f92', 0, S.metal), IRON = paint('#2b2a29', 0, S.metal), CONCRETE = paint('#8f8b82', 0, S.chalk), BLACK = paint('#101112', 0, S.enamel), WHITE = paint('#d9d8d2', 0, S.enamel), BRONZE = paint('#5d4a26', 0, S.metal), WOOD = paint('#6d4a2c', 0, S.chalk), SOIL = paint('#3a2f25', 0, S.chalk), GLOBE = paint('#f3ead6', 0, S.lamp), LENS = paint('#dfe3e2', 0, S.lamp), PANE = paint('#0d1115', 0, S.glass), HOLE = paint('#050505', 0, S.chalk);

class Shape extends Skin {
  /** Turned on a lathe: [radius, height] from the foot up, about an upright axis. */
  turn(x: number, z: number, rings: [r: number, y: number][], n: number, c: Paint) {
    const at = (r: number, y: number, k: number): V => { const t = (k / n) * Math.PI * 2; return [x + Math.sin(t) * r, y, z + Math.cos(t) * r]; };
    for (let i = 1; i < rings.length; i++) for (let k = 0; k < n; k++) { const [r0, y0] = rings[i - 1], [r1, y1] = rings[i], flat = Math.abs(y1 - y0) < 1e-4; this.quad(at(r0, y0, k), at(r0, y0, k + 1), at(r1, y1, k + 1), at(r1, y1, k), c, [x, flat ? y0 - (r1 < r0 ? 1 : -1) : (y0 + y1) / 2, z]); }
    return this;
  }
  /** A round bar through points. */
  bar(pts: V[], r: number, n: number, c: Paint, end = r) {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], d = b.map((v, k) => v - a[k]), l = Math.hypot(...d), u = d.map((v) => v / l), s = Math.abs(u[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], p = [u[1] * s[2] - u[2] * s[1], u[2] * s[0] - u[0] * s[2], u[0] * s[1] - u[1] * s[0]], m = Math.hypot(...p), e = p.map((v) => v / m), f = [u[1] * e[2] - u[2] * e[1], u[2] * e[0] - u[0] * e[2], u[0] * e[1] - u[1] * e[0]];
      const rad = (j: number) => r + ((end - r) * j) / (pts.length - 1), at = (q: V, k: number, j: number): V => { const t = (k / n) * Math.PI * 2, x = Math.cos(t) * rad(j), y = Math.sin(t) * rad(j); return [q[0] + e[0] * x + f[0] * y, q[1] + e[1] * x + f[1] * y, q[2] + e[2] * x + f[2] * y]; }, mid = a.map((v, k) => (v + b[k]) / 2) as V;
      for (let k = 0; k < n; k++) this.quad(at(a, k, i - 1), at(a, k + 1, i - 1), at(b, k + 1, i), at(b, k, i), c, mid);
      if (i === pts.length - 1) for (let k = 0; k < n; k++) this.tri(at(b, k, i), at(b, k + 1, i), b, c, a);
    }
    return this;
  }
  /** A box with its twelve edges cut back by `cut`, standing on y. */
  block(x: number, y: number, z: number, w: number, h: number, l: number, c: Paint, cut = 0.012) {
    const H = [w / 2, h / 2, l / 2], o: V = [x, y + h / 2, z], k = Math.min(cut, ...H.map((v) => v * 0.9));
    // each corner of the box is three points, one drawn in from each of the other two faces
    const pt = (s: number[], face: number): V => [0, 1, 2].map((i) => o[i] + s[i] * (i === face ? H[i] : H[i] - k)) as V;
    for (let f = 0; f < 3; f++) for (const s of [-1, 1]) { const [u, v] = [(f + 1) % 3, (f + 2) % 3], q = (a: number, b: number) => { const n = [0, 0, 0]; n[f] = s; n[u] = a; n[v] = b; return pt(n, f); }; this.quad(q(-1, -1), q(1, -1), q(1, 1), q(-1, 1), c, o); }
    for (let f = 0; f < 3; f++) for (const a of [-1, 1]) for (const b of [-1, 1]) { const [u, v] = [(f + 1) % 3, (f + 2) % 3], n = (e: number) => { const q = [0, 0, 0]; q[f] = e; q[u] = a; q[v] = b; return q; }; this.quad(pt(n(-1), u), pt(n(1), u), pt(n(1), v), pt(n(-1), v), c, o); }
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (const e of [-1, 1]) this.tri(pt([a, b, e], 0), pt([a, b, e], 1), pt([a, b, e], 2), c, o);
    return this;
  }
}
/** Where a lamp's light comes from: height, and metres out toward the road. */
export const HEADS: Partial<Record<Fixture, { up: number; out: number }>> = { lamp: { up: 8.35, out: 2.2 }, standard: { up: 6.5, out: 0 } };

const MAKE: Record<Fixture, (g: Shape, plain: boolean) => void> = {
  /** A steel pole with an arm over the road. */
  lamp(g, plain) {
    const n = plain ? 6 : 12; g.turn(0, 0, [[0.2, 0], [0.2, 0.05], [0.15, 0.08], [0.13, 0.5], [0.11, 0.55], [0.068, 8]], n, GREY); if (!plain) for (const x of [-0.14, 0.14]) for (const z of [-0.14, 0.14]) g.turn(x, z, [[0.022, 0.05], [0.022, 0.09], [0, 0.1]], 6, STEEL);
    g.bar([[0, 7.75, 0], [0, 8.2, -0.45], [0, 8.42, -1.1], [0, 8.46, -1.85]], 0.045, plain ? 5 : 8, GREY, 0.034);
    g.block(0, 8.38, -2.2, 0.3, 0.11, 0.72, GREY, 0.04); g.block(0, 8.35, -2.24, 0.21, 0.035, 0.44, LENS, 0.01); if (!plain) { g.block(0, 0.75, -0.128, 0.11, 0.2, 0.02, GREY, 0.006); g.turn(0, -2.05, [[0.045, 8.48], [0.045, 8.55], [0, 8.57]], 8, BLACK); }
  },
  /** Three globes on a turned post, in the manner of Market Street's. */
  standard(g, plain) {
    const n = plain ? 8 : 16; g.turn(0, 0, [[0.34, 0], [0.34, 0.16], [0.27, 0.22], [0.25, 0.7], [0.28, 0.76], [0.2, 0.86], [0.145, 1.2], [0.16, 1.27], [0.12, 1.36], [0.078, 5.1], [0.11, 5.18], [0.11, 5.28], [0.07, 5.36], [0.055, 6.05]], n, BRONZE);
    const globe = (x: number, y: number, r: number) => { g.turn(x, 0, [[0.05, y - r - 0.16], [0.09, y - r - 0.1], [0.07, y - r + 0.03]], n, BRONZE); g.turn(x, 0, Array.from({ length: plain ? 5 : 9 }, (_, i, a = Math.PI * (0.1 + (0.9 * i) / (plain ? 4 : 8))): [number, number] => [Math.sin(a) * r, y - Math.cos(a) * r]), n, GLOBE); g.turn(x, 0, [[0.06, y + r * 0.96], [0.035, y + r + 0.05], [0, y + r + 0.16]], n, BRONZE); };
    globe(0, 6.45, 0.23); for (const s of [-1, 1]) { g.bar([[0, 5.2, 0], [s * 0.3, 5.12, 0], [s * 0.58, 5.24, 0], [s * 0.66, 5.48, 0]], 0.034, plain ? 5 : 8, BRONZE); globe(s * 0.66, 5.86, 0.2); if (!plain) g.bar([[s * 0.09, 5.75, 0], [s * 0.34, 5.6, 0], [s * 0.44, 5.24, 0]], 0.016, 6, BRONZE); }
    if (!plain) for (let k = 0; k < 8; k++) { const t = (k / 8) * Math.PI * 2; g.bar([[Math.sin(t) * 0.119, 1.4, Math.cos(t) * 0.119], [Math.sin(t) * 0.08, 5.05, Math.cos(t) * 0.08]], 0.011, 4, BRONZE); }
  },
  meter(g, plain) {
    const n = plain ? 6 : 10; g.turn(0, 0, [[0.055, 0], [0.055, 0.02], [0.03, 0.03], [0.03, 1.06], [0.045, 1.07], [0.045, 1.11]], n, STEEL); g.block(0, 1.1, 0, 0.17, 0.2, 0.11, GREY, 0.025);
    // a domed head: slices of a half circle, front to back
    const N = plain ? 5 : 10, q = (k: number, z: number): V => { const t = (k / N) * Math.PI; return [Math.cos(t) * 0.08, 1.29 + Math.sin(t) * 0.1, z]; }; for (let k = 0; k < N; k++) { g.quad(q(k, -0.045), q(k + 1, -0.045), q(k + 1, 0.045), q(k, 0.045), GREY, [0, 1.29, 0]); for (const z of [-0.045, 0.045]) g.tri(q(k, z), q(k + 1, z), [0, 1.29, z], GREY, [0, 1.29, 0]); }
    if (!plain) for (const s of [-1, 1]) { g.block(0, 1.285, s * 0.046, 0.1, 0.055, 0.008, PANE, 0.002); g.block(-0.035, 1.17, s * 0.057, 0.05, 0.06, 0.008, BLACK, 0.002); g.block(0.045, 1.17, s * 0.057, 0.03, 0.03, 0.01, STEEL, 0.003); }
  },
  hydrant(g, plain) {
    const n = plain ? 8 : 16; g.turn(0, 0, [[0.17, 0], [0.17, 0.035], [0.115, 0.05], [0.1, 0.12], [0.1, 0.44], [0.145, 0.46], [0.145, 0.5], [0.125, 0.52], [0.115, 0.6], [0.075, 0.67], [0.03, 0.7], [0.03, 0.745], [0, 0.75]], n, WHITE); if (plain) return;
    const cap = (x: number, z: number, y: number, r: number, l: number) => { const u: V = [x, 0, z], at = (d: number): V => [u[0] * d, y, u[2] * d]; g.bar([at(0.09), at(0.09 + l)], r, 12, WHITE); g.bar([at(0.09 + l), at(0.12 + l)], r * 1.25, 6, STEEL); g.bar([at(0.12 + l), at(0.15 + l)], 0.02, 5, STEEL); }; cap(0, -1, 0.34, 0.07, 0.07); for (const s of [-1, 1]) cap(s, 0, 0.38, 0.048, 0.06);
    for (let k = 0; k < 8; k++) { const t = ((k + 0.5) / 8) * Math.PI * 2; g.turn(Math.sin(t) * 0.142, Math.cos(t) * 0.142, [[0.014, 0.03], [0.014, 0.06], [0, 0.062]], 6, STEEL); }
  },
  bin(g, plain) {
    const n = plain ? 8 : 16; g.turn(0, 0, [[0.24, 0.02], [0.26, 0.06], [0.27, 0.86], [0.3, 0.88], [0.3, 0.94], [0.27, 0.96], [0.17, 0.965]], n, GREEN); g.turn(0, 0, [[0.17, 0.965], [0.165, 0.8], [0, 0.79]], n, HOLE); if (plain) return;
    for (let k = 0; k < 20; k++) { const t = (k / 20) * Math.PI * 2; g.bar([[Math.sin(t) * 0.272, 0.08, Math.cos(t) * 0.272], [Math.sin(t) * 0.284, 0.85, Math.cos(t) * 0.284]], 0.013, 4, GREEN); }
    g.turn(0, 0, [[0.29, 0.44], [0.296, 0.45], [0.296, 0.49], [0.29, 0.5]], n, STEEL);
  },
  bench(g, plain) {
    for (const s of plain ? [-1, 1] : [-1, 0, 1]) { g.block(s * 0.72, 0, 0, 0.06, 0.42, 0.42, IRON, 0.012); g.bar([[s * 0.72, 0.4, 0.17], [s * 0.72, 0.62, 0.21], [s * 0.72, 0.86, 0.27]], 0.022, 6, IRON); }
    for (let k = 0; k < 4; k++) g.block(0, 0.42, -0.165 + k * 0.105, 1.7, 0.035, 0.085, WOOD, 0.008); for (let k = 0; k < 3; k++) g.block(0, 0.54 + k * 0.115, 0.155 + k * 0.028, 1.7, 0.085, 0.032, WOOD, 0.008);
  },
  /** A hoop to lock a bicycle to. */
  rack(g, plain) { const n = plain ? 8 : 18; g.bar(Array.from({ length: n + 1 }, (_, k): V => { const t = -0.22 * Math.PI + (k / n) * 1.44 * Math.PI; return [Math.cos(t) * 0.34, 0.52 + Math.sin(t) * 0.34, 0]; }), 0.026, plain ? 5 : 8, STEEL); for (const s of [-1, 1]) { g.bar([[s * 0.262, 0, 0], [s * 0.262, 0.31, 0]], 0.026, plain ? 5 : 8, STEEL); g.block(s * 0.262, 0, 0, 0.13, 0.012, 0.09, STEEL, 0.003); } g.bar([[-0.34, 0.5, 0], [0.34, 0.5, 0]], 0.018, 6, STEEL); },
  news(g, plain) {
    g.block(0, 0, 0, 1.5, 0.14, 0.42, BLACK, 0.01); g.block(0, 0.14, 0, 1.62, 1.02, 0.5, GREEN, 0.03); g.block(0, 1.16, 0, 1.7, 0.06, 0.56, GREEN, 0.02); if (plain) return;
    // the doors open on the sidewalk, away from the traffic
    for (let i = 0; i < 4; i++) for (const y of [0.2, 0.68]) { const x = -0.585 + i * 0.39; g.block(x, y, 0.252, 0.35, 0.42, 0.02, GREY, 0.006); g.block(x, y + 0.12, 0.264, 0.28, 0.26, 0.008, PANE, 0.002); g.block(x, y + 0.045, 0.27, 0.12, 0.025, 0.025, STEEL, 0.006); }
  },
  /** The box that runs a set of signals. */
  cabinet(g, plain) { g.block(0, 0, 0, 0.72, 0.1, 0.52, CONCRETE, 0.015); g.block(0, 0.1, 0, 0.62, 1.3, 0.42, GREY, 0.02); g.block(0, 1.4, 0, 0.68, 0.045, 0.48, GREY, 0.018); if (plain) return; g.block(0, 0.16, 0.213, 0.54, 1.16, 0.014, GREY, 0.005); g.block(0.2, 0.76, 0.228, 0.03, 0.13, 0.03, STEEL, 0.008); for (let k = 0; k < 5; k++) g.block(-0.02, 0.24 + k * 0.04, 0.222, 0.34, 0.016, 0.01, BLACK, 0.003); },
  /** Parking rules, too far off to read. */
  sign(g, plain) { g.bar([[0, 0, 0], [0, 2.75, 0]], 0.026, plain ? 5 : 8, STEEL); g.block(0, 2.18, -0.034, 0.3, 0.46, 0.006, WHITE, 0.002); if (plain) return; const RED = paint('#8f1f1c', 0, S.enamel); for (const s of [-1, 1]) g.block(s * 0.142, 2.19, -0.0385, 0.008, 0.44, 0.003, RED, 0.001); for (const [y, h] of [[2.52, 0.075], [2.44, 0.03], [2.38, 0.03], [2.23, 0.05]]) g.block(0, y, -0.0385, 0.2, h, 0.003, RED, 0.001); },
  bollard(g, plain) { g.turn(0, 0, [[0.11, 0], [0.11, 0.05], [0.08, 0.07], [0.075, 0.78], [0.095, 0.8], [0.095, 0.85], [0.07, 0.92], [0, 0.95]], plain ? 7 : 14, IRON); },
  /** Earth round a street tree, in an iron frame. */
  grate(g, plain) { g.block(0, -0.04, 0, 1.12, 0.05, 1.12, SOIL, 0.002); for (const s of [-1, 1]) { g.block(s * 0.58, -0.04, 0, 0.05, 0.062, 1.21, IRON, 0.008); g.block(0, -0.04, s * 0.58, 1.11, 0.062, 0.05, IRON, 0.008); } if (!plain) for (let k = 0; k < 9; k++) for (const s of [-1, 1]) g.block(s * 0.4, -0.03, -0.48 + k * 0.12, 0.32, 0.05, 0.035, IRON, 0.006); },
  /** A storm drain in the gutter. */
  drain(g, plain) { g.block(0, -0.06, 0, 0.92, 0.075, 0.42, HOLE, 0.002); for (const s of [-1, 1]) { g.block(s * 0.47, -0.05, 0, 0.05, 0.078, 0.5, IRON, 0.008); g.block(0, -0.05, s * 0.225, 0.89, 0.078, 0.05, IRON, 0.008); } if (!plain) for (let k = 0; k < 10; k++) g.block(-0.4 + k * 0.089, -0.045, 0, 0.032, 0.07, 0.41, IRON, 0.006); },
};
export const FIXTURES = Object.keys(MAKE) as Fixture[];
/** One thing on the sidewalk. The plain one is for further away. */
export function fixtureGeometry(kind: Fixture, plain = false): THREE.BufferGeometry { const g = new Shape(); MAKE[kind](g, plain); return g.build(); }
