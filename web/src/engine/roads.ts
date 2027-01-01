/** The roads of a ground tile, read back out of what is drawn. Free of three.js, so that the tile worker can do it. */
/** The ground's materials that matter here (PAL in ground.ts). */
export const STREET = 30, HIGHWAY = 32, SIDEWALK = 27;

/** One road as it is drawn in one tile: its middle line, how far along each point is, its width in metres and its lanes. */
export interface Strip { x: number[]; z: number[]; s: number[]; w: number; lanes: number; one: boolean; link: boolean; mat: number; box: [number, number, number, number]; /** heights, for a bridge; any other road lies on the ground */ y?: number[]; /** for each lane, how far right a car must move over to miss a median or a sidewalk, every ROOM metres */ over?: Float32Array[] }
/** Which stretch of a road, by the point it ends at, lies s metres along. */
export const stretch = (q: Strip, s: number) => { let a = 1, b = q.s.length - 1; while (a < b) { const m = (a + b) >> 1; if (q.s[m] < s) a = m + 1; else b = m; } return a; };
const ROOM = 8, EDGE: Record<number, number> = { 30: 2, 31: 1.6, 32: 2.4 };
/** How far right of the middle a lane lies, counting lanes from the left (as the ground shader has it, but never too narrow for two cars to pass if the road has the room). */
export const laneAt = (q: Strip, lane: number) => { const w = Math.max((q.w - EDGE[q.mat]) / q.lanes, Math.min(2.3, q.w / q.lanes)); return (lane + 0.5) * w - (q.lanes * w) / 2; };
/** How far over from its lane a car is, that far along. */
export const overAt = (q: Strip, lane: number, s: number) => { const o = q.over?.[lane]; if (!o) return 0; const t = Math.min(o.length - 1, Math.max(0, s / ROOM)), i = Math.min(o.length - 2, t | 0); return o[i] + (o[i + 1] - o[i]) * (t - i); };
/** A road's lanes are drawn by its width alone, and the real one may have an island in them or be narrower: finds where, and the way round. */
export function findRoom(q: Strip, road: (x: number, z: number) => boolean, walk: (x: number, z: number) => boolean) {
  const L = q.s[q.s.length - 1], n = Math.max(2, Math.ceil(L / ROOM) + 1), over = Array.from({ length: q.lanes }, () => new Float32Array(n)); let any = false;
  for (let k = 0, i = 1; k < n; k++) {
    const s = Math.min(L, k * ROOM); while (i < q.s.length - 1 && q.s[i] < s) i++; const d = q.s[i] - q.s[i - 1] || 1, t = (s - q.s[i - 1]) / d, dx = (q.x[i] - q.x[i - 1]) / d, dz = (q.z[i] - q.z[i - 1]) / d, x = q.x[i - 1] + dx * d * t, z = q.z[i - 1] + dz * d * t;
    const on = (o: number) => { const X = x - dz * o, Z = z + dx * o; return road(X, Z) && !walk(X, Z); }, fits = (o: number) => on(o) && on(o - 1) && on(o + 1), mine = (o: number, to: number) => q.one || to * Math.sign(o) > 1.05;
    for (let l = 0; l < q.lanes; l++) { const o = laneAt(q, l); if (fits(o)) continue; for (let e = 0.4; e < 3.7; e += 0.4) { const side = mine(o, o + e) && fits(o + e) ? e : mine(o, o - e) && fits(o - e) ? -e : 0; if (side) { over[l][k] = side; any = true; break; } } }
  }
  // over before what is in the way, and back after it
  if (any) q.over = over.map((o) => o.map((v, k) => { const a = o[k - 1] ?? v, b = o[k + 1] ?? v; return v || (Math.abs(a) > Math.abs(b) ? a : b); }));
}
/** Added to a road's lane count where its lines break, as at a junction (tools/bake/markings.py PAINTED). It is the same road there. */
const PAINTED = 64;
/** Reads the roads back out of the ground overlay, where each is a ribbon of vertices in pairs, left then right. */
export function roadStrips(p: Int16Array, a: Uint8Array, ox: number, oz: number, raised = false): Strip[] {
  const out: Strip[] = [], n = p.length / 4, pair = (i: number) => i + 1 < n && a[i * 4] >= STREET && a[i * 4] <= HIGHWAY && a[i * 4 + 1] === 0 && a[i * 4 + 5] === 255 && a[i * 4 + 4] === a[i * 4];
  const same = (i: number, j: number) => [0, 2, 3, 4, 6].every((k) => Math.abs(p[i * 4 + k] - p[j * 4 + k]) <= 1);
  for (let i = 0; i < n;) {
    if (!pair(i) || !pair(i + 2)) { i++; continue; }
    const mat = a[i * 4], w = a[i * 4 + 2], info = a[i * 4 + 3], q: Strip = { x: [], z: [], s: [], w: w / 4, lanes: Math.max(1, info & 15), one: (info & 16) > 0, link: (info & 32) > 0, mat, box: [Infinity, Infinity, -Infinity, -Infinity], ...(raised ? { y: [] } : {}) };
    // the length along the road only grows within one ribbon, so a step back is the start of the next
    for (let along = -Infinity; pair(i) && a[i * 4] === mat && a[i * 4 + 2] === w && ((a[i * 4 + 3] ^ info) & ~PAINTED) === 0 && (p[i * 4 + 3] > along || same(i, i - 2)); i += 2) {
      if (along > -Infinity && same(i, i - 2)) continue; // where the lines break the ribbon is cut, and the next one begins on the same spot
      along = p[i * 4 + 3]; const x = (p[i * 4] + p[i * 4 + 4]) / 32 + ox, z = (p[i * 4 + 2] + p[i * 4 + 6]) / 32 + oz, k = q.x.length;
      q.s.push(k ? q.s[k - 1] + Math.hypot(x - q.x[k - 1], z - q.z[k - 1]) : 0); q.x.push(x); q.z.push(z); q.y?.push((p[i * 4 + 1] + p[i * 4 + 5]) / 32); const b = q.box; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], z); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], z);
    }
    if (q.x.length > 1 && q.s[q.s.length - 1] > 1) out.push(q);
  }
  return out;
}
/** A filled road surface with no lanes of its own, between mapped curbs (tools/bake/bake.py PAVED). */
const PAVED = 240, YARD = 16;
/** Whether any street of a tile runs between mapped curbs. */
export const curbed = (a: Uint8Array) => { for (let i = 0; i < a.length; i += 4) if (a[i] === STREET && a[i + 3] === PAVED) return true; return false; };
/** The road surface between mapped curbs in one tile, or the sidewalks beside it; null where none is mapped. */
export function pavement(p: Int16Array, a: Uint8Array, idx: ArrayLike<number>, ox: number, oz: number, what: 'road' | 'sidewalk' = 'road'): ((x: number, z: number) => boolean) | null {
  const yards = new Map<number, number[]>(), key = (i: number, j: number) => i * 4096 + j;
  for (let t = 0; t + 2 < idx.length; t += 3) {
    const o = idx[t] * 4; if (what === 'road' ? a[o + 3] !== PAVED || a[o] !== STREET : a[o] !== SIDEWALK || a[o + 1] !== 128 || a[o + 2] !== 0) continue; const q = [0, 1, 2].flatMap((k) => [p[idx[t + k] * 4] / 16 + ox, p[idx[t + k] * 4 + 2] / 16 + oz]), X = [q[0], q[2], q[4]], Z = [q[1], q[3], q[5]];
    for (let i = Math.floor((Math.min(...X) - ox) / YARD); i <= Math.floor((Math.max(...X) - ox) / YARD); i++) for (let j = Math.floor((Math.min(...Z) - oz) / YARD); j <= Math.floor((Math.max(...Z) - oz) / YARD); j++) yards.get(key(i, j))?.push(...q) ?? yards.set(key(i, j), [...q]);
  }
  if (!yards.size) return null;
  return (x, z) => {
    const l = yards.get(key(Math.floor((x - ox) / YARD), Math.floor((z - oz) / YARD))); if (!l) return false;
    for (let t = 0; t < l.length; t += 6) { const s = (i: number, j: number) => (l[t + j] - l[t + i]) * (z - l[t + i + 1]) - (l[t + j + 1] - l[t + i + 1]) * (x - l[t + i]), u = s(0, 2), v = s(2, 4), w = s(4, 0); if ((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0)) return true; }
    return false;
  };
}
/** What the page keeps of a tile's roads: those on the ground, with the way round anything in a lane, and the bridges. */
export interface Roads { roads?: Strip[]; decks?: Strip[]; /** some run between mapped curbs */ curbed: boolean }
export function readRoads(s: Record<string, any>, x: number, z: number): Roads {
  const roads = s.op && roadStrips(s.op, s.oa, x, z), decks = [['sp', 'sa'], ['dp', 'da']].flatMap(([p, a]) => (s[p] ? roadStrips(s[p], s[a], x, z, true) : [])), out: Roads = { roads, decks, curbed: !!s.op && curbed(s.oa) };
  if (out.curbed) { const road = pavement(s.op, s.oa, s.oi, x, z), walk = pavement(s.op, s.oa, s.oi, x, z, 'sidewalk'); if (road && walk) for (const q of roads) findRoom(q, road, walk); }
  return out;
}
