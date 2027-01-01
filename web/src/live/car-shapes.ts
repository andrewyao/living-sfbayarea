import * as THREE from 'three';
import { SURFACE } from './models.ts';

/** Present-day cars, drawn as a smooth skin over cross-sections from nose to tail. They resemble cars on the road in 2025 and carry no badges.
 *  Forward is -Z, origin on the ground at the centre, metres; attributes as in models.ts, where SURFACE says what each part is made of. */
export type CarKind = 'fastback' | 'crossover' | 'robotaxi' | 'sedan' | 'suv' | 'van';
type Curve = [at: number, value: number][];
interface Shape {
  L: number; W: number; H: number; /** wheel centres from the nose, and radius */ axles: [number, number]; r: number;
  /** height of the bonnet, the sills of the windows and the boot, by metres from the nose */ belt: Curve;
  /** where the windscreen starts and meets the roof, and where the roof ends and the back window meets the tail */ glass: [number, number, number, number];
  /** height of the roof between them */ roof: Curve; /** roof width as a share of the body's */ narrow: number; /** a roof of dark glass */ sky?: boolean; /** metres from the nose where side windows stop */ windows: number; /** a grille, for a car with an engine */ grille?: boolean; sensors?: boolean;
}
export const SHAPES: Record<CarKind, Shape> = {
  fastback: { L: 4.98, W: 1.96, H: 1.43, axles: [0.93, 3.89], r: 0.355, belt: [[0, 0.6], [0.25, 0.71], [0.9, 0.86], [1.5, 0.95], [3.2, 0.99], [4.3, 1.04], [4.98, 1.0]], glass: [1.42, 2.3, 3.0, 4.52], roof: [[2.3, 1.38], [2.7, 1.43], [3.0, 1.41]], narrow: 0.64, sky: true, windows: 4.1 },
  crossover: { L: 4.75, W: 1.92, H: 1.62, axles: [0.87, 3.76], r: 0.365, belt: [[0, 0.68], [0.22, 0.8], [0.8, 0.97], [1.3, 1.06], [3.2, 1.1], [4.2, 1.16], [4.75, 1.1]], glass: [1.2, 2.1, 3.25, 4.5], roof: [[2.1, 1.57], [2.6, 1.62], [3.25, 1.57]], narrow: 0.66, sky: true, windows: 4.05 },
  robotaxi: { L: 4.68, W: 1.9, H: 1.56, axles: [0.84, 3.83], r: 0.38, belt: [[0, 0.72], [0.2, 0.84], [0.7, 0.97], [1.15, 1.04], [3.2, 1.08], [4.1, 1.14], [4.68, 1.06]], glass: [1.1, 2.0, 3.35, 4.36], roof: [[2.0, 1.52], [2.5, 1.56], [3.35, 1.52]], narrow: 0.67, windows: 4.0, grille: true, sensors: true },
  sedan: { L: 4.92, W: 1.84, H: 1.45, axles: [0.97, 3.8], r: 0.34, belt: [[0, 0.62], [0.22, 0.74], [1.0, 0.9], [1.55, 0.97], [3.2, 1.0], [4.3, 1.07], [4.92, 1.03]], glass: [1.5, 2.32, 3.15, 4.2], roof: [[2.32, 1.4], [2.7, 1.45], [3.15, 1.42]], narrow: 0.65, windows: 3.9, grille: true },
  suv: { L: 4.62, W: 1.88, H: 1.7, axles: [0.9, 3.6], r: 0.37, belt: [[0, 0.78], [0.18, 0.92], [0.8, 1.04], [1.25, 1.1], [3.2, 1.13], [4.1, 1.17], [4.62, 1.12]], glass: [1.2, 1.95, 3.95, 4.42], roof: [[1.95, 1.65], [2.5, 1.7], [3.95, 1.65]], narrow: 0.7, windows: 4.0, grille: true },
  van: { L: 5.6, W: 2.02, H: 2.45, axles: [0.95, 4.35], r: 0.37, belt: [[0, 0.8], [0.16, 0.98], [0.6, 1.15], [0.85, 1.22], [3, 1.24], [5.6, 1.24]], glass: [0.75, 1.55, 5.4, 5.56], roof: [[1.55, 2.38], [2.0, 2.45], [5.4, 2.43]], narrow: 0.82, windows: 1.95, grille: true },
};
export const CAR_LENGTH = Object.fromEntries(Object.entries(SHAPES).map(([k, s]) => [k, s.L])) as Record<CarKind, number>;

export type V = [number, number, number];
/** A smooth line through given points, which never overshoots them. */
function curve(c: Curve, x: number): number {
  if (x <= c[0][0]) return c[0][1]; const n = c.length - 1; if (x >= c[n][0]) return c[n][1]; let i = 1; while (c[i][0] < x) i++;
  const slope = (k: number) => (c[k + 1][1] - c[k][1]) / (c[k + 1][0] - c[k][0]), tan = (k: number) => { if (k === 0) return slope(0); if (k === n) return slope(n - 1); const a = slope(k - 1), b = slope(k); return a * b <= 0 ? 0 : (2 * a * b) / (a + b); };
  const [x0, y0] = c[i - 1], [x1, y1] = c[i], h = x1 - x0, t = (x - x0) / h, a = tan(i - 1) * h, b = tan(i) * h; return y0 + t * (a + t * (3 * (y1 - y0) - 2 * a - b + t * (2 * (y0 - y1) + a + b)));
}
const ease = (t: number) => { const u = Math.min(1, Math.max(0, t)); return u * u * (3 - 2 * u); };

/** Triangles with a colour each; corners that meet at a shallow angle are shaded as one surface. */
export class Skin {
  p: number[] = []; c: number[] = []; g: number[] = [];
  tri(a: V, b: V, c: V, paint: Paint, from: V) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; if (Math.hypot(...n) < 1e-7) return;
    const out = n[0] * (a[0] - from[0]) + n[1] * (a[1] - from[1]) + n[2] * (a[2] - from[2]) >= 0; for (const q of out ? [a, b, c] : [a, c, b]) { this.p.push(...q); this.c.push(...paint.rgb, paint.tint); this.g.push(paint.glow); }
  }
  quad(a: V, b: V, c: V, d: V, paint: Paint, from: V) { this.tri(a, b, c, paint, from); this.tri(a, c, d, paint, from); }
  build(): THREE.BufferGeometry {
    const n = this.p.length / 9, face: V[] = [], at = new Map<string, number[]>(), key = (i: number) => [0, 1, 2].map((k) => Math.round(this.p[i * 3 + k] * 500)).join(), nrm = new Float32Array(this.p.length);
    for (let f = 0; f < n; f++) {
      const q = this.p.slice(f * 9, f * 9 + 9), u = [q[3] - q[0], q[4] - q[1], q[5] - q[2]], v = [q[6] - q[0], q[7] - q[1], q[8] - q[2]]; face.push([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
      for (let k = 0; k < 3; k++) { const s = key(f * 3 + k); at.get(s)?.push(f) ?? at.set(s, [f]); }
    }
    for (let i = 0; i < n * 3; i++) {
      const own = face[Math.floor(i / 3)], lo = Math.hypot(...own), sum = [0, 0, 0]; for (const f of at.get(key(i))!) { const o = face[f], l = Math.hypot(...o); if ((o[0] * own[0] + o[1] * own[1] + o[2] * own[2]) / (l * lo) > 0.72) for (let k = 0; k < 3; k++) sum[k] += o[k]; }
      const l = Math.hypot(...sum) || 1; for (let k = 0; k < 3; k++) nrm[i * 3 + k] = sum[k] / l;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); g.setAttribute('col', new THREE.Float32BufferAttribute(this.c, 4)); g.setAttribute('glow', new THREE.Float32BufferAttribute(this.g, 1)); return g;
  }
}
export interface Paint { rgb: number[]; tint: number; glow: number }
export const paint = (hex: string, tint = 0, glow = 0): Paint => { const k = new THREE.Color(hex); return { rgb: [k.r, k.g, k.b], tint, glow }; };

/** One car. A parked one keeps its lamps off; a plain one, for further away, has fewer sections and a simpler wheel. */
export function carGeometry(kind: CarKind, parked: boolean, plain = false): THREE.BufferGeometry {
  const S = SHAPES[kind], { L, W, H, r, axles, glass } = S, g = new Skin(), half = W / 2, front = -L / 2, Z = (d: number) => front + d;
  const BODY = paint('#ffffff', 1, SURFACE.lacquer), TRIM = paint('#1b1c1e', 0, SURFACE.rubber), GLASS = paint('#0d1115', 0, SURFACE.glass), HEAD = paint('#c9cfd1', 0, parked ? SURFACE.lacquer : 2), TAIL = paint('#a01512', 0, parked ? SURFACE.lacquer : 3), DARK = paint('#0c0d0e', 0, SURFACE.rubber), TYRE = paint('#141516', 0, SURFACE.rubber), RIM = paint('#a4a8ac', 0, SURFACE.metal), GAP = paint('#25272a', 0, SURFACE.rubber);
  const arch = r + 0.055, step = plain ? 0.62 : 0.2, stops = new Set<number>([0, 0.05, 0.16, 0.38, ...glass, S.windows, S.windows + 0.07, L - 0.38, L - 0.16, L - 0.05, L]); if (plain) for (const d of [0.05, S.windows + 0.07, L - 0.05]) stops.delete(d);
  for (let d = 0.5; d < L - 0.4; d += step) stops.add(d); for (const a of axles) { for (const k of plain ? [-1, 0, 1] : [-1, -0.92, -0.7, -0.38, 0, 0.38, 0.7, 0.92, 1]) stops.add(a + k * arch); /* beside a wheel the body drops straight to the sill */ for (const s of [-1, 1]) stops.add(a + s * (arch + 0.016)); }
  const at = [...stops].filter((d) => d >= 0 && d <= L).sort((a, b) => a - b).filter((d, i, all) => !i || d - all[i - 1] > 0.012 || d === L);
  const bottom = (d: number) => { let y = 0.2 + 0.1 * (1 - ease(d / 0.35)) + 0.12 * (1 - ease((L - d) / 0.4)); for (const a of axles) if (Math.abs(d - a) <= arch) y = Math.max(y, r + Math.sqrt(Math.max(0, arch * arch - (d - a) ** 2))); return y; };
  /** Rounded in plan: narrower at the nose and tail. */
  const wide = (d: number) => half * (0.8 + 0.2 * Math.sqrt(1 - (1 - Math.min(1, d / 0.55)) ** 2)) * (0.86 + 0.14 * Math.sqrt(1 - (1 - Math.min(1, (L - d) / 0.5)) ** 2));
  const [cowl, head, rear, deck] = glass, roof = (d: number) => { const b = curve(S.belt, d); if (d <= cowl || d >= deck) return b; if (d < head) { const t = (d - cowl) / (head - cowl); return b + (S.roof[0][1] - b) * (t * (1.18 - 0.18 * t)); } if (d <= rear) return curve(S.roof, d); const t = (d - rear) / (deck - rear), end = curve(S.belt, deck); return end + (S.roof[S.roof.length - 1][1] - end) * (1 - t ** 1.45); };
  // the right half of a section, from the sill up over the shoulder to the middle of the roof
  const ring = (d: number): V[] => {
    const z = Z(d), b = curve(S.belt, d), y = Math.min(bottom(d), b - 0.09), w = wide(d), t = Math.max(b, roof(d)), up = Math.min(1, (t - b) / 0.42), rw = w * (0.9 - (0.9 - S.narrow) * up) - 0.03, low = Math.max(y, 0.3), mid = Math.max(y + 0.01, b * 0.62), crown = 0.035 * (1 - up);
    return [[w * 0.965, y, z], [w * 0.985, Math.max(y + 0.002, low), z], [w, mid, z], [w * 0.975, b - 0.075, z], [w * 0.925, b, z], [rw + 0.02, Math.max(b + 0.004, t - 0.05), z], [rw - 0.05, t + crown * 0.4 + 0.004, z], [rw * 0.5, t + crown + 0.012 * up, z], [0, t + crown + 0.018 * up, z]];
  };
  const mirror = (v: V): V => [-v[0], v[1], v[2]], rings = at.map(ring);
  for (let i = 1; i < at.length; i++) {
    const d = (at[i] + at[i - 1]) / 2, A = rings[i - 1], B = rings[i], from: V = [0, 0.55, Z(d)];
    for (let k = 0; k < 8; k++) {
      let c = BODY; if (k === 0) c = TRIM;
      if (k === 3 && d < 0.4) c = HEAD; if (k === 3 && d > L - 0.36) c = TAIL;
      if (k === 4 && d > cowl + 0.12 && d < S.windows) c = GLASS;
      if (k >= 6 && ((d > cowl && d < head) || (d > rear && d < deck && kind !== 'van'))) c = GLASS; if (k >= 6 && S.sky && d >= head && d <= rear) c = GLASS;
      g.quad(A[k], A[k + 1], B[k + 1], B[k], c, from); g.quad(mirror(A[k]), mirror(A[k + 1]), mirror(B[k + 1]), mirror(B[k]), c, from);
    }
  }
  for (const [q, z] of [[rings[0], 1], [rings[rings.length - 1], -1]] as const) for (let k = 0; k < 8; k++) { const c = k < 1 ? TRIM : k === 3 ? (z > 0 ? HEAD : TAIL) : BODY, from: V = [0, 0.55, q[0][2] + z]; g.quad(q[k], q[k + 1], mirror(q[k + 1]), mirror(q[k]), c, from); }
  const box = (x: number, y: number, z: number, w: number, h: number, l: number, c: Paint, nip = 0) => { const X = w / 2, q = (sx: number, sy: number, sz: number): V => [x + sx * (X - (sy > 0 ? nip : 0)), y + (sy * h) / 2, z + sz * (l / 2 - (sy > 0 ? nip : 0))], m: V = [x, y, z]; for (const s of [-1, 1]) { g.quad(q(s, -1, -1), q(s, 1, -1), q(s, 1, 1), q(s, -1, 1), c, m); g.quad(q(-1, s, -1), q(1, s, -1), q(1, s, 1), q(-1, s, 1), c, m); g.quad(q(-1, -1, s), q(1, -1, s), q(1, 1, s), q(-1, 1, s), c, m); } };
  // the dark well the wheels stand in, and what is on the nose and tail
  box(0, 0.44, 0, W - 0.56, 0.5, L - 0.7, DARK); const nose = curve(S.belt, 0), tail = curve(S.belt, L), wn = wide(0), wt = wide(L);
  box(0, 0.36, front - 0.004, wn * 1.3, 0.13, 0.03, TRIM); if (S.grille) box(0, nose - 0.17, front - 0.004, wn * (kind === 'robotaxi' ? 1.1 : 1.25), 0.13, 0.03, TRIM);
  box(0, tail - 0.045, -front + 0.004, wt * 1.7, 0.035, 0.03, TAIL); box(0, tail - 0.32, -front + 0.004, 0.46, 0.13, 0.03, paint('#d5d8d6', 0, SURFACE.enamel)); box(0, 0.38, -front - 0.01, wt * 1.5, 0.14, 0.05, TRIM);
  if (!plain) {
    for (const s of [-1, 1]) {
      const m = cowl + 0.42, b = curve(S.belt, m), w = wide(m); box(s * (w + 0.06), b + 0.075, Z(m), 0.2, 0.12, 0.13, BODY, 0.03); box(s * (w * 0.95), b + 0.02, Z(m), 0.09, 0.03, 0.06, TRIM);
      // the gaps round the doors
      for (const d of kind === 'van' ? [1.05, 2.0] : [cowl + 0.32, (cowl + S.windows) / 2 + 0.22, S.windows - 0.2]) { const e = curve(S.belt, d), y = Math.max(0.33, bottom(d) + 0.02), x = wide(d) + 0.0015; g.quad([s * x, y, Z(d) - 0.006], [s * x, y, Z(d) + 0.006], [s * x, e * 0.86, Z(d) + 0.006], [s * x, e * 0.86, Z(d) - 0.006], GAP, [0, 0.6, Z(d)]); }
      // a pull on each door, and the lip round each wheel
      for (const d of kind === 'van' ? [1.85] : [(cowl + S.windows) / 2 + 0.02, S.windows - 0.36]) { const y = curve(S.belt, d) * 0.86; box(s * (wide(d) + 0.004), y, Z(d), 0.03, 0.024, 0.17, BODY, 0.006); }
      for (const a of axles) for (let k = 0; k < 14; k++) { const q = (j: number, f: number, o: number): V => { const t = (j / 14) * Math.PI; return [s * (wide(a) * 0.99 + o), r + Math.sin(t) * arch * f, Z(a) + Math.cos(t) * arch * f]; }; g.quad(q(k, 0.985, 0.012), q(k + 1, 0.985, 0.012), q(k + 1, 1.05, 0.006), q(k, 1.05, 0.006), BODY, [0, r, Z(a)]); }
    }
  }
  const drum = (y: number, z: number, x: number, rad: number, h: number, c: Paint, top = c) => { const N = plain ? 8 : 16, q = (k: number, up: number, f = 1): V => { const a = (k / N) * Math.PI * 2; return [x + Math.sin(a) * rad * f, y + up, z + Math.cos(a) * rad * f]; }; for (let k = 0; k < N; k++) { g.quad(q(k, 0), q(k + 1, 0), q(k + 1, h), q(k, h), c, [x, y + h / 2, z]); g.quad(q(k, h), q(k + 1, h), q(k + 1, h * 1.18, 0.55), q(k, h * 1.18, 0.55), top, [x, y, z]); g.tri(q(k, h * 1.18, 0.55), q(k + 1, h * 1.18, 0.55), [x, y + h * 1.2, z], top, [x, y, z]); } };
  // a driverless taxi's roof unit and the smaller sensors at its corners
  if (S.sensors) { box(0, H + 0.05, Z(2.6), 0.78, 0.12, 0.86, BODY, 0.08); drum(H + 0.11, Z(2.55), 0, 0.2, 0.2, DARK, BODY); if (!plain) for (const s of [-1, 1]) { drum(0.86, Z(0.42), s * (wide(0.42) + 0.03), 0.07, 0.14, DARK, BODY); drum(0.92, Z(L - 0.36), s * (wide(L - 0.36) + 0.02), 0.06, 0.12, DARK, BODY); } }
  for (const a of axles) for (const s of [-1, 1]) {
    const N = plain ? 10 : 30, out = s * (wide(a) - 0.015), back = s * (wide(a) - 0.25), z = Z(a), m: V = [s * (half - 0.13), r, z], q = (x: number, k: number, f: number): V => { const t = (k / N) * Math.PI * 2; return [x, r + Math.cos(t) * r * f, z + Math.sin(t) * r * f]; };
    for (let k = 0; k < N; k++) {
      g.quad(q(out, k, 0.97), q(out, k + 1, 0.97), q(back, k + 1, 0.99), q(back, k, 0.99), TYRE, m); g.quad(q(out, k, 0.97), q(out, k + 1, 0.97), q(out, k + 1, 0.76), q(out, k, 0.76), TYRE, m);
      // five spokes over a dark well
      const spoke = plain || k % 6 < 2; g.quad(q(out, k, 0.76), q(out, k + 1, 0.76), q(out, k + 1, 0.7), q(out, k, 0.7), RIM, m); g.tri(q(out - s * (spoke ? 0.012 : 0.06), k, 0.7), q(out - s * (spoke ? 0.012 : 0.06), k + 1, 0.7), [out - s * (spoke ? 0.02 : 0.06), r, z], spoke ? RIM : DARK, m);
    }
  }
  return g.build();
}

/** The same car for a view from above, where hundreds are on screen: one outline drawn over a few sections, with flat windows, lamps at its corners and four plain wheels. */
export function miniature(kind: CarKind): THREE.BufferGeometry {
  const S = SHAPES[kind], { L, W, H, r, axles, glass: [cowl, head, rear, deck] } = S, g = new Skin(), BODY = paint('#ffffff', 1, SURFACE.lacquer), GLASS = paint('#0d1115', 0, SURFACE.glass), TYRE = paint('#141516', 0, SURFACE.rubber), HEAD = paint('#c9cfd1', 0, 2), TAIL = paint('#a01512', 0, 3), DARK = paint('#1b1c1e', 0, SURFACE.rubber);
  const end = Math.min(deck, L - 0.12), at = [0, 0.3, cowl, head, rear, end, L], up = (i: number) => i === 3 || i === 4;
  // half a section, from the sill over the shoulder to the middle of the roof
  const ring = (i: number): V[] => { const d = at[i], z = d - L / 2, w = (W / 2) * (i === 0 || i === 6 ? 0.84 : 1), b = curve(S.belt, d), t = up(i) ? curve(S.roof, d) : b + 0.02, n = up(i) ? w * S.narrow + 0.06 : w * 0.86; return [[w * 0.95, 0.26, z], [w, b * 0.66, z], [w * 0.95, b, z], [n, t, z], [0, t + 0.03, z]]; };
  const rings = at.map((_, i) => ring(i)), flip = (v: V): V => [-v[0], v[1], v[2]];
  for (let i = 1; i < at.length; i++) for (let k = 0; k < 4; k++) {
    const side = k === 2 && i > 2 && i < 6 && !(kind === 'van' && i > 3), pane = k === 3 && (i === 3 || (i === 5 && kind !== 'van')), c = k === 1 && i === 1 ? HEAD : k === 1 && i === 6 ? TAIL : side || pane ? GLASS : k === 0 ? DARK : BODY, A = rings[i - 1], B = rings[i], from: V = [0, 0.5, (at[i] + at[i - 1] - L) / 2];
    for (const m of [(v: V) => v, flip]) g.quad(m(A[k]), m(A[k + 1]), m(B[k + 1]), m(B[k]), c, from);
  }
  for (const [q, s, c] of [[rings[0], 1, HEAD], [rings[6], -1, TAIL]] as const) for (let k = 0; k < 4; k++) g.quad(q[k], q[k + 1], flip(q[k + 1]), flip(q[k]), k === 1 ? c : k ? BODY : DARK, [0, 0.5, q[0][2] + s]);
  for (const a of axles) for (const s of [-1, 1]) { const N = 6, z = a - L / 2, x = s * (W / 2 + 0.015), q = (k: number, o: number): V => { const t = ((k + 0.5) / N) * Math.PI * 2; return [o, r + Math.cos(t) * r * 1.1, z + Math.sin(t) * r * 1.1]; }; for (let k = 0; k < N; k++) { g.tri(q(k, x), q(k + 1, x), [x, r, z], TYRE, [0, r, z]); if (Math.cos(((k + 1) / N) * Math.PI * 2) < 0.1) g.quad(q(k, x), q(k + 1, x), q(k + 1, x - s * 0.24), q(k, x - s * 0.24), TYRE, [x - s * 0.12, r, z]); } }
  if (S.sensors) { const w = 0.34, y = H + 0.02, z = 2.5 - L / 2, c = (x: number, h: number, l: number): V => [x * w, y + h, z + l * w], from: V = [0, y, z]; g.quad(c(-0.7, 0.3, -0.7), c(0.7, 0.3, -0.7), c(0.7, 0.3, 0.7), c(-0.7, 0.3, 0.7), DARK, from); for (const [a, b] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) g.quad(c(a[0], 0, a[1]), c(b[0], 0, b[1]), c(b[0] * 0.7, 0.3, b[1] * 0.7), c(a[0] * 0.7, 0.3, a[1] * 0.7), DARK, from); }
  return g.build();
}
