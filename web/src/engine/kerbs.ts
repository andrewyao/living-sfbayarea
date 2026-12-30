import { MATS } from './ground.ts';

/** Sidewalks raised over the road, with a kerbstone and a gutter along every edge where the road begins. Made in the page from the flat ones
 *  in the ground tile (tools/bake/bake.py lay()), and shown only on a street walk: from above the step is smaller than a pixel. */
export const STEP = 0.15;
/** What a piece is, in the byte that holds a road's width: the paving itself, the kerbstone, the gutter (ground.ts). */
export const PART = { flags: 0, stone: 4, gutter: 8 } as const;
/** The kerb in section: metres out from the edge toward the road, height over the road, and what the stretch up to there is made of. */
const PROFILE: [out: number, up: number, part: number][] = [[-0.16, STEP + 0.004, PART.stone], [-0.03, STEP + 0.004, PART.stone], [-0.004, STEP - 0.022, PART.stone], [0.015, -0.08, PART.stone]];
const GUTTER: [number, number][] = [[0.012, 0.006], [0.36, 0.003]];

type Spot = (x: number, z: number) => boolean;
export interface Kerbs { pos: Float32Array; attr: Uint8Array; index: Uint32Array }

/** `pos` is in the tile's own sixteenths of a metre, like the arrays it is made from. `grain` is the way the nearest street runs, in radians. */
export function kerbs(p: Int16Array, a: Uint8Array, idx: ArrayLike<number>, ox: number, oz: number, paved: Spot, grain: (x: number, z: number) => number | null): Kerbs | null {
  const pos: number[] = [], attr: number[] = [], index: number[] = [], edges = new Map<string, { a: number; b: number; c: number; n: number }>();
  const key = (i: number) => `${p[i * 4]},${p[i * 4 + 2]}`, put = (x: number, y: number, z: number, part: number, info: number) => { pos.push(x, y, z, 0); attr.push(MATS.sidewalk, 128, part, info); return pos.length / 4 - 1; };
  // a sidewalk drawn as an area has 128 across; one drawn as a ribbon under a road has 0 and 255
  const flat = (i: number) => a[i * 4] === MATS.sidewalk && a[i * 4 + 1] === 128 && a[i * 4 + 2] === 0;
  for (let t = 0; t + 2 < idx.length; t += 3) {
    const q = [idx[t], idx[t + 1], idx[t + 2]]; if (!q.every(flat)) continue;
    const cx = q.reduce((n, i) => n + p[i * 4], 0) / 48 + ox, cz = q.reduce((n, i) => n + p[i * 4 + 2], 0) / 48 + oz, quarter = Math.PI / 2, g = (((grain(cx, cz) ?? 0) % quarter) + quarter) % quarter, info = Math.round(Math.round((g / quarter) * 45) * 5.6);
    for (const i of q) index.push(put(p[i * 4], p[i * 4 + 1] + STEP * 16, p[i * 4 + 2], PART.flags, info));
    // a sliver no wider than the tile's rounding lies along an edge that another triangle has already, and would hide it
    const [u, v, w] = q.map((i) => i * 4), side = (i: number, j: number) => Math.hypot(p[j] - p[i], p[j + 2] - p[i + 2]);
    if (Math.abs((p[v] - p[u]) * (p[w + 2] - p[u + 2]) - (p[v + 2] - p[u + 2]) * (p[w] - p[u])) <= 2 * Math.max(side(u, v), side(v, w), side(w, u))) continue;
    for (const [i, j, k] of [[q[0], q[1], q[2]], [q[1], q[2], q[0]], [q[2], q[0], q[1]]]) { const u = key(i), v = key(j); if (u === v) continue; const e = u < v ? `${u}|${v}` : `${v}|${u}`, o = edges.get(e); if (o) o.n++; else edges.set(e, { a: i, b: j, c: k, n: 1 }); }
  }
  if (!index.length) return null;
  // an edge of one triangle alone is an edge of the sidewalk, or a seam; it has a kerb where the road is just beyond it
  const rim: { a: number; b: number; ox: number; oz: number }[] = [], out = new Map<string, [number, number]>();
  for (const e of edges.values()) {
    if (e.n > 1) continue; const ax = p[e.a * 4], az = p[e.a * 4 + 2], bx = p[e.b * 4], bz = p[e.b * 4 + 2], l = Math.hypot(bx - ax, bz - az); let nx = (bz - az) / l, nz = (ax - bx) / l;
    if ((p[e.c * 4] - ax) * nx + (p[e.c * 4 + 2] - az) * nz > 0) { nx = -nx; nz = -nz; }
    if (!paved((ax + bx) / 32 + nx * 0.3 + ox, (az + bz) / 32 + nz * 0.3 + oz)) continue;
    rim.push({ a: e.a, b: e.b, ox: nx, oz: nz }); for (const i of [e.a, e.b]) { const o = out.get(key(i)); if (o) { o[0] += nx; o[1] += nz; } else out.set(key(i), [nx, nz]); }
  }
  for (const e of rim) {
    // stones meet along the line that halves a corner
    const miter = (i: number) => { const [x, z] = out.get(key(i))!, l = Math.hypot(x, z) || 1, k = 1 / Math.max(0.6, (x * e.ox + z * e.oz) / l); return [(x / l) * k, (z / l) * k]; }, ends = [e.a, e.b].map((i) => ({ i, m: miter(i) }));
    const strip = (from: readonly [number, number], to: readonly [number, number], part: number) => { const v = [from, to].flatMap(([o, up]) => ends.map(({ i, m }) => put(p[i * 4] + m[0] * o * 16, p[i * 4 + 1] + up * 16, p[i * 4 + 2] + m[1] * o * 16, part, 0))); index.push(v[0], v[1], v[2], v[1], v[3], v[2]); };
    for (let k = 1; k < PROFILE.length; k++) strip([PROFILE[k - 1][0], PROFILE[k - 1][1]], [PROFILE[k][0], PROFILE[k][1]], PROFILE[k][2]);
    strip(GUTTER[0], GUTTER[1], PART.gutter);
  }
  return { pos: Float32Array.from(pos), attr: Uint8Array.from(attr), index: Uint32Array.from(index) };
}
