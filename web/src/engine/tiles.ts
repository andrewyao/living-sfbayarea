import { fetchBin, rooted } from '../site.ts';
import * as THREE from 'three';
import { CITY, hasProduct } from '../../../shared/city.ts';
import { landmarkIsInjected, repairLandmarkTile, suppressLandmarkOverlaps, tilesKeptNear, keepFootprints, raiseReflectingPool } from './landmarks.ts';
import { U } from './env.ts';
import { groundMaterial, MATS, forWalk } from './ground.ts';
import { Photo } from './photo.ts';
import { buildingMaterial, depthMaterial, farDepthMaterial } from './buildings.ts';
import { waterMaterial, shore } from './water.ts';
import type { Sections } from './codec.ts';
import { kerbs } from './kerbs.ts';
import { bareGeometry, firDepth, firGeometry, firMaterial, lampMaterial, fineBare, fineLeafy, fineTreeMaterial, fineTrees, leafyGeometry, palmGeometry, splitTrees, treeDepth, treeMaterial, treeUniforms, treesNear, type Shape, type Stand } from './trees.ts';

export interface CityMeta {
  lat0: number; lon0: number; tile: number; cell: number; gx0: number; gn0: number; gw: number; gh: number; built: string; v?: string;
  /** a lighter terrain grid for the first view, when the bake made one */ coarse?: Grid;
  tiles: Record<'g' | 'f' | 'b' | 'm' | 'l' | 't', [number, number][]>; hoods: { n: string; x: number; y: number; a: number; r: [number, number][] }[]; styles: string[];
}
interface Grid { gw: number; gh: number; cell: number }
type Decoded = { head: any; s: Sections; bytes: number };
interface Tile { key: string; kind: string; tx: number; ty: number; cx: number; cz: number; state: 0 | 1 | 2 | 3; objs: THREE.Object3D[]; used: number; info?: Int16Array; names?: string[]; bytes: number; wantT: number; fails: number; roads?: Strip[]; decks?: Strip[]; paved?: ((x: number, z: number) => boolean) | null; walked?: ((x: number, z: number) => boolean) | null; /** its curbs are mapped, and its sidewalks still lie flat */ curbed?: boolean; stands?: THREE.Mesh[] }

/** normalized int16 -> metres */
const SC = 32767 / 16;
/** Distant ground and skyline fetched ahead of need, in metres around where the camera is headed. */
const AHEAD = 16000;
/** Metres round a visitor on a street within which trees are drawn finely. */
const FINE = 80;
/** The visitor's browser asks sites to go easy on data: fetch only what is on screen. */
const SPARING = typeof navigator !== 'undefined' && (navigator as any).connection?.saveData === true;
/** Free the CPU copy once the GPU has it; a lost context reloads the page. */
function once<T extends THREE.BufferAttribute>(a: T): T { a.onUpload(function (this: any) { this.array = null; } as any); return a; }
export function geom(p: Int16Array, a: Uint8Array, i: Uint16Array | Uint32Array, r: number, roof?: Uint8Array, wall?: Int16Array): THREE.BufferGeometry {
  // normalized formats only: SSCALED/USCALED have no native D3D/Metal equivalent and get converted on the CPU
  const g = new THREE.BufferGeometry();
  g.setAttribute('pos4', once(new THREE.BufferAttribute(p, 4, true)));
  g.setAttribute('attr', once(new THREE.BufferAttribute(a, 4, true))); g.setIndex(once(new THREE.BufferAttribute(i, 1)));
  if (roof) g.setAttribute('roof4', once(new THREE.BufferAttribute(roof, 4, true)));
  if (wall) g.setAttribute('wall4', once(new THREE.BufferAttribute(wall, 4, true)));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 40 / SC, 0), r / SC);
  return g;
}

/** One road as it is drawn in one tile: its middle line, how far along each point is, its width in metres and its lanes. */
export interface Strip { x: number[]; z: number[]; s: number[]; w: number; lanes: number; one: boolean; link: boolean; mat: number; box: [number, number, number, number]; /** heights, for a bridge; any other road lies on the ground */ y?: number[]; /** for each lane, how far right a car must move over to miss a median or a sidewalk, every ROOM metres */ over?: Float32Array[] }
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
  const out: Strip[] = [], n = p.length / 4, pair = (i: number) => i + 1 < n && a[i * 4] >= MATS.street && a[i * 4] <= MATS.highway && a[i * 4 + 1] === 0 && a[i * 4 + 5] === 255 && a[i * 4 + 4] === a[i * 4];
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
/** Metres from a walk to the middle of a tile whose sidewalks are raised for it: a step is too small to see much further. */
const CURBS_IN = 1100;
/** Whether any street of a tile runs between mapped curbs. */
const curbed = (a: Uint8Array) => { for (let i = 0; i < a.length; i += 4) if (a[i] === MATS.street && a[i + 3] === PAVED) return true; return false; };
/** The road surface between mapped curbs in one tile, or the sidewalks beside it; null where none is mapped. */
export function pavement(p: Int16Array, a: Uint8Array, idx: ArrayLike<number>, ox: number, oz: number, what: 'road' | 'sidewalk' = 'road'): ((x: number, z: number) => boolean) | null {
  const yards = new Map<number, number[]>(), key = (i: number, j: number) => i * 4096 + j;
  for (let t = 0; t + 2 < idx.length; t += 3) {
    const o = idx[t] * 4; if (what === 'road' ? a[o + 3] !== PAVED || a[o] !== MATS.street : a[o] !== MATS.sidewalk || a[o + 1] !== 128 || a[o + 2] !== 0) continue; const q = [0, 1, 2].flatMap((k) => [p[idx[t + k] * 4] / 16 + ox, p[idx[t + k] * 4 + 2] / 16 + oz]), X = [q[0], q[2], q[4]], Z = [q[1], q[3], q[5]];
    for (let i = Math.floor((Math.min(...X) - ox) / YARD); i <= Math.floor((Math.max(...X) - ox) / YARD); i++) for (let j = Math.floor((Math.min(...Z) - oz) / YARD); j <= Math.floor((Math.max(...Z) - oz) / YARD); j++) yards.get(key(i, j))?.push(...q) ?? yards.set(key(i, j), [...q]);
  }
  if (!yards.size) return null;
  return (x, z) => {
    const l = yards.get(key(Math.floor((x - ox) / YARD), Math.floor((z - oz) / YARD))); if (!l) return false;
    for (let t = 0; t < l.length; t += 6) { const s = (i: number, j: number) => (l[t + j] - l[t + i]) * (z - l[t + i + 1]) - (l[t + j + 1] - l[t + i + 1]) * (x - l[t + i]), u = s(0, 2), v = s(2, 4), w = s(4, 0); if ((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0)) return true; }
    return false;
  };
}
/** Streams and level-of-details the baked city. */
export class City {
  group = new THREE.Group();
  heightData!: Float32Array; private grid!: Grid; private fullTerrain: (() => Promise<void>) | null = null; meta!: CityMeta; version = '';
  private have: Record<string, Set<string>> = {};
  private tiles = new Map<string, Tile>();
  private queue: Tile[] = []; private inflight = 0; private ready: (() => void)[] = [];
  private keepVec = keepFootprints(CITY.models ?? []).map(([x, z, hx, hz]) => new THREE.Vector4(x, z, hx, hz));
  private mats = { base: groundMaterial('base'), overlay: groundMaterial('overlay'), structure: groundMaterial('structure'), kerb: groundMaterial('kerb'), raised: groundMaterial('raised'), farRaised: groundMaterial('farraised'), far: groundMaterial('far'), farov: groundMaterial('faroverlay'), bld: buildingMaterial(false, this.keepVec), bldFar: buildingMaterial(true, this.keepVec), water: waterMaterial('inland'), waterFar: waterMaterial('far'), sea: waterMaterial('sea') };
  /** aerial photographs over the ground, when switched on */ photo = new Photo();
  /** each shape of tree close by, further off and far */ private treeGeo = { ever: [2, 1, 0].map(leafyGeometry), bare: [2, 1, 0].map(bareGeometry), palm: [2, 1, 0].map(palmGeometry), fir: [1, 1, 0].map(firGeometry) };
  quality = 1; showTrees = true; frame = 0; /** counts tiles built, so dependants know the city changed */ built = 0; sea!: THREE.Mesh; loadedOnce = false; pending = 0;
  casters: THREE.Object3D[] = []; /** street lamps, for the water to reflect */ lights: THREE.Object3D[] = [];
  /** bytes of decoded tiles kept on the GPU */
  budget = 260e6;
  /** Named landmarks stay on the full mesh. The mid and far tiles are flat windowed hulls. */
  private keptNear = tilesKeptNear(CITY.models ?? []);
  /** the far tiles' shadow caster: same cell mask and landmark cut-outs as the visible pass (buildings.ts farDepthMaterial) */
  private farDepth = farDepthMaterial(this.keepVec);

  private workers: Worker[] = []; private jobs = new Map<number, { ok: (d: any) => void; no: (e: unknown) => void }>(); private jid = 0;
  private decode(url: string, grid?: Grid): Promise<any> {
    if (!this.workers.length) for (let i = 0; i < Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 4) - 1)); i++) { const w = new Worker(new URL('./tile.worker.ts', import.meta.url), { type: 'module' }); w.onmessage = (e) => { const j = this.jobs.get(e.data.id); this.jobs.delete(e.data.id); if (e.data.error) j?.no(e.data.error); else j?.ok(e.data); }; this.workers.push(w); }
    return new Promise((ok, no) => { const id = ++this.jid; this.jobs.set(id, { ok, no }); this.workers[id % this.workers.length].postMessage({ id, url, grid }); });
  }
  private async loadTerrain(file: string, g: Grid) {
    const { metres, tex } = (await this.decode(`/city/${file}.bin?v=${this.version}`, { gw: g.gw, gh: g.gh, cell: g.cell })) as { metres: Float32Array; tex: Uint16Array }, m = this.meta;
    const t = new THREE.DataTexture(tex, g.gw, g.gh, THREE.RedFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
    this.heightData = metres; this.grid = g; U.uHeight.value?.dispose(); U.uHeight.value = t;
    U.uHeightBox.value.set(m.gx0 - g.cell / 2, -(m.gn0 + (g.gh - 1) * g.cell) - g.cell / 2, g.gw * g.cell, g.gh * g.cell);
  }
  async init(onProgress: (s: string) => void) {
    this.meta = await (await fetch(rooted('/city/meta.json'), { cache: 'no-cache' })).json(); this.version = this.meta.v ?? this.meta.built;
    for (const [k, v] of Object.entries(this.meta.tiles)) this.have[k] = new Set(v.map(([x, y]) => `${x}_${y}`));
    onProgress('terrain');
    if (this.meta.coarse) { await this.loadTerrain('height-coarse', this.meta.coarse); this.fullTerrain = () => this.loadTerrain('height', this.meta); } else await this.loadTerrain('height', this.meta);
    try {
      const b = await (await fetchBin('/city/shore.bin?v=' + this.version)).arrayBuffer(), dv = new Float32Array(b, 0, 6), [x, z, w, hh, nw, nh] = dv; this.shoreData = new Uint8Array(b, 24); this.shoreBox = [x, z, w, hh, nw, nh];
      const st = new THREE.DataTexture(new Uint8Array(b, 24), nw, nh, THREE.RedFormat); st.minFilter = st.magFilter = THREE.LinearFilter; st.wrapS = st.wrapT = THREE.ClampToEdgeWrapping; st.needsUpdate = true;
      shore.uShore.value = st; shore.uShoreBox.value.set(x, z, w, hh);
    } catch { /* sea still renders, without depth tint */ }
    const sg = new THREE.PlaneGeometry(260000, 260000, 1, 1); sg.rotateX(-Math.PI / 2); { const a = sg.getAttribute('position'), q = new Float32Array(a.count * 4); for (let i = 0; i < a.count; i++) q.set([a.getX(i), a.getY(i), a.getZ(i), 0], i * 4); sg.setAttribute('pos4', new THREE.BufferAttribute(q, 4)); }
    this.sea = new THREE.Mesh(sg, this.mats.sea); this.sea.frustumCulled = false; this.sea.renderOrder = 9; /* after the land, so hidden water costs nothing */ this.group.add(this.sea);
  }
  height(x: number, z: number): number {
    const m = this.meta, { gw, gh, cell } = this.grid, fx = Math.min(Math.max((x - m.gx0) / cell, 0), gw - 1.001), fn = Math.min(Math.max((-z - m.gn0) / cell, 0), gh - 1.001), i = fx | 0, j = fn | 0, a = fx - i, b = fn - j, H = this.heightData, o = j * gw + i;
    return (H[o] * (1 - a) + H[o + 1] * a) * (1 - b) + (H[o + gw] * (1 - a) + H[o + gw + 1] * a) * b;
  }
  /** The height of the ground as drawn: each cell is two flat triangles, which height() smooths over. */
  surface(x: number, z: number): number {
    const m = this.meta, { gw, gh, cell } = this.grid, fx = Math.min(Math.max((x - m.gx0) / cell, 0), gw - 1.001), fn = Math.min(Math.max((-z - m.gn0) / cell, 0), gh - 1.001), i = fx | 0, j = fn | 0, a = fx - i, b = fn - j, H = this.heightData, o = j * gw + i, sw = H[o], se = H[o + 1], nw = H[o + gw], ne = H[o + gw + 1];
    return a + b > 1 ? ne + (nw - ne) * (1 - a) + (se - ne) * (1 - b) : sw + (se - sw) * a + (nw - sw) * b;
  }
  waterInView = true; private shoreData: Uint8Array | null = null; private shoreBox = [0, 0, 1, 1, 1, 1]; private ray = new THREE.Raycaster();
  /** Is open sea on screen? Tested at a few points against the shore raster. */
  private seaInView(cam: THREE.PerspectiveCamera) {
    const d = this.shoreData; if (!d) return true; const [x0, z0, w, h, nw, nh] = this.shoreBox, v = new THREE.Vector2(), p = new THREE.Vector3();
    for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) { this.ray.setFromCamera(v.set((i + 0.5) / 3 - 1, (j + 0.5) / 2 - 1), cam); const r = this.ray.ray; if (r.direction.y > -0.02) continue; p.copy(r.origin).addScaledVector(r.direction, -r.origin.y / r.direction.y); const u = Math.floor(((p.x - x0) / w) * nw), q = Math.floor(((p.z - z0) / h) * nh); if (u < 0 || q < 0 || u >= nw || q >= nh || d[q * nw + u] > 0) return true; }
    return false;
  }
  private stands = new Map<Tile, THREE.Mesh>();
  /** Plain land in place of a distant tile still on its way, from the terrain and shore already here, so a long flight never crosses open sea where a town should be. */
  private standIn(t: Tile): THREE.Mesh | null {
    const d = this.shoreData; if (!d) return null; const [x0, z0, w, h, nw, nh] = this.shoreBox, N = 32, step = 4000 / N, p: number[] = [], a: number[] = [], idx: number[] = [], hs = new Float32Array((N + 1) ** 2);
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) hs[j * (N + 1) + i] = this.height(t.cx - 2000 + i * step, t.cz - 2000 + j * step);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = -2000 + i * step, z = -2000 + j * step, u = Math.floor(((t.cx + x + step / 2 - x0) / w) * nw), v = Math.floor(((t.cz + z + step / 2 - z0) / h) * nh); if (u < 0 || v < 0 || u >= nw || v >= nh || d[v * nw + u] > 0) continue;
      const o = j * (N + 1) + i, y = [hs[o], hs[o + 1], hs[o + N + 2], hs[o + N + 1]], n = p.length / 4, mat = Math.max(...y) > 90 ? MATS.scrub : MATS.residential;
      [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([e, s], k) => { p.push((x + e * step) * 16, Math.round(y[k] * 16), (z + s * step) * 16, 0); a.push(mat, 128, 0, 0); }); idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
    const o = new THREE.Mesh(geom(Int16Array.from(p), Uint8Array.from(a), Uint16Array.from(idx), 2900), this.mats.far);
    this.masked(o, t, 'gmask'); o.position.set(t.cx, 0, t.cz); o.scale.setScalar(SC); o.matrixAutoUpdate = false; o.updateMatrix(); this.group.add(o); o.updateMatrixWorld(true); this.stands.set(t, o); return o;
  }
  private masked(o: THREE.Mesh, t: Tile, which: 'gmask' | 'bmask') { o.onBeforeRender = (_r, _s, _c, _g, mat: any) => { if (!mat.uniforms?.uMaskLo) return; mat.uniforms.uMaskLo.value = (t as any)[which] ?? 0; if (mat.uniforms.uPhoto) this.photo.bind(mat.uniforms, t.cx, t.cz); mat.uniformsNeedUpdate = true; }; }
  /** Near ground and buildings take their photograph as they are drawn: every tile shares one material. */
  private pictured(o: THREE.Mesh, t: Tile) { o.onBeforeRender = (_r, _s, _c, _g, mat: any) => { if (!mat.uniforms?.uPhoto) return; this.photo.bind(mat.uniforms, t.cx, t.cz); mat.uniformsNeedUpdate = true; }; return o; }
  private place(t: Tile, o: THREE.Mesh, order: number, cast = false) {
    o.position.set(t.cx, 0, t.cz); o.scale.setScalar(SC); o.renderOrder = order; o.matrixAutoUpdate = false; o.updateMatrix(); o.visible = false; if (cast) { o.userData.cast = true; o.userData.depth = depthMaterial; }
    this.group.add(o); t.objs.push(o); o.updateMatrixWorld(true);
  }
  /** Scene objects for a loaded tile, hidden until chosen. */
  private build(t: Tile, d: Decoded) {
    const { head, s } = d; t.bytes = d.bytes;
    const add = (o: THREE.Mesh, order: number, cast = false) => this.place(t, o, order, cast);
    const masked = (o: THREE.Mesh, which: 'gmask' | 'bmask') => this.masked(o, t, which);
    const stand = this.stands.get(t); if (stand) { this.group.remove(stand); stand.geometry.dispose(); this.stands.delete(t); }
    const R = t.kind === 'f' || t.kind === 'l' ? 2900 : 740;
    if (t.kind === 'g') {
      if (s.bp) add(this.pictured(new THREE.Mesh(geom(s.bp, s.ba, s.bi, R), this.mats.base), t), 0);
      if (s.wp) { raiseReflectingPool(s.wp, t.cx, -t.cz, (e, n) => this.height(e, -n)); add(new THREE.Mesh(geom(s.wp, s.wa, s.wi, R), this.mats.water), 4); (t as any).wet = Math.abs(this.height(t.cx, t.cz) - 2) < 6; }
      if (s.op) { add(this.pictured(new THREE.Mesh(geom(s.op, s.oa, s.oi, R), this.mats.overlay), t), 1); this.learnStreets(t, s.op, s.oa); t.roads = roadStrips(s.op, s.oa, t.cx, t.cz); t.curbed = curbed(s.oa); if (t.curbed) { const road = pavement(s.op, s.oa, s.oi, t.cx, t.cz), walk = pavement(s.op, s.oa, s.oi, t.cx, t.cz, 'sidewalk'); if (road && walk) for (const q of t.roads) findRoom(q, road, walk); } }
      if (s.sp) { add(new THREE.Mesh(geom(s.sp, s.sa, s.si, R + 500), this.mats.structure), 6, true); t.decks = roadStrips(s.sp, s.sa, t.cx, t.cz, true); }
      if (s.dp) { add(new THREE.Mesh(geom(s.dp, s.da, s.di, R + 500), this.mats.raised), 6, true); t.decks = [...(t.decks ?? []), ...roadStrips(s.dp, s.da, t.cx, t.cz, true)]; }
    } else if (t.kind === 'f') {
      if (s.bp) { const o = new THREE.Mesh(geom(s.bp, s.ba, s.bi, R), this.mats.far); masked(o, 'gmask'); add(o, 0); }
      if (s.wp) { raiseReflectingPool(s.wp, t.cx, -t.cz, (e, n) => this.height(e, -n)); const o = new THREE.Mesh(geom(s.wp, s.wa, s.wi, R), this.mats.waterFar); masked(o, 'gmask'); add(o, 4); }
      if (s.op) { const o = new THREE.Mesh(geom(s.op, s.oa, s.oi, R), this.mats.farov); masked(o, 'gmask'); add(o, 1); }
      // a solid, unlike the roads above: they leave no depth, and the sea drawn after them would cover a bridge
      if (s.dp) { const o = new THREE.Mesh(geom(s.dp, s.da, s.di, R), this.mats.farRaised); masked(o, 'gmask'); add(o, 6); }
    } else if (t.kind === 'b' || t.kind === 'm') {
      if (t.kind === 'b') {
        repairLandmarkTile(head, s, t.tx, t.ty, (e, n) => this.height(e, -n));
        suppressLandmarkOverlaps(head, s, t.tx, t.ty);
      }
      const o = this.pictured(new THREE.Mesh(geom(s.p, s.a, s.i, R + 200, s.c, s.w), this.mats.bld), t); add(o, 7, true); if (t.kind === 'b') { t.info = s.info.slice(); t.names = head.names; } (t as any).bmesh = o; (t as any).dated = false; if (this.yearOn) void this.dated(t);
    } else if (t.kind === 'l') { const o = new THREE.Mesh(geom(s.p, s.a, s.i, R, s.c), this.mats.bldFar); masked(o, 'bmask'); add(o, 7, true); o.userData.depth = this.farDepth; (t as any).bmesh = o; (t as any).dated = false; if (this.yearOn) void this.dated(t); }
    else if (t.kind === 't') {
      if (s.t) {
        for (const [shape, part] of Object.entries(splitTrees(s.t, s.k)) as [Shape, { inst: Int16Array; kind: Uint8Array }][]) {
          const [mat, depth] = shape === 'fir' ? [firMaterial, firDepth] : [treeMaterial, treeDepth], geo = this.treeGeo[shape === 'fall' ? 'ever' : shape], g = new THREE.InstancedBufferGeometry(), n = part.kind.length; for (const [k, v] of Object.entries(geo[0].attributes)) g.setAttribute(k, v);
          g.setAttribute('inst', once(new THREE.InstancedBufferAttribute(part.inst, 4, true))); g.setAttribute('kind', once(new THREE.InstancedBufferAttribute(part.kind, 1))); g.instanceCount = n; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 20, 0), R);
          const o = new THREE.Mesh(g, mat); o.position.set(t.cx, 0, t.cz); o.renderOrder = 8; o.visible = false; o.matrixAutoUpdate = false; o.updateMatrix(); o.userData.cast = true; o.userData.depth = depth; o.userData.n = n; o.userData.shape = shape; if (shape !== 'fir') { o.userData.stand = part; (t.stands ??= []).push(o); } this.group.add(o); t.objs.push(o); o.updateMatrixWorld(true);
        }
      }
      if (s.l) {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', once(new THREE.BufferAttribute(s.l, 4, true))); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 20 / SC, 0), R / SC);
        const o = new THREE.Points(g, lampMaterial); o.position.set(t.cx, 0, t.cz); o.scale.setScalar(SC); o.renderOrder = 30; o.visible = false; o.matrixAutoUpdate = false; o.updateMatrix(); o.userData.lamp = true; this.group.add(o); t.objs.push(o); o.updateMatrixWorld(true);
      }
    }
  }
  private raising = false;
  /** Nobody sees a curb from above, so a tile whose curbs are mapped raises its sidewalks when a walk comes near, one tile at a time. It is read again then: a city of them is too much to keep at hand. */
  private raiseNear(v: { x: number; z: number }) {
    if (this.raising) return; let t: Tile | undefined, d = CURBS_IN; for (const q of this.tiles.values()) { const e = q.curbed && q.state === 2 ? Math.hypot(q.cx - v.x, q.cz - v.z) : Infinity; if (e < d) { t = q; d = e; } }
    if (!t) return; const q = t; this.raising = true;
    this.decode(this.url(q)).then(({ s }: Decoded) => this.ready.push(() => { this.raising = false; if (q.state !== 2 || !q.curbed) return; q.curbed = false; this.raise(q, s.op, s.oa, s.oi); this.built++; })).catch(() => setTimeout(() => { this.raising = false; }, 3000));
  }
  private raise(t: Tile, p: Int16Array, a: Uint8Array, idx: Uint16Array | Uint32Array) {
    t.paved = pavement(p, a, idx, t.cx, t.cz); t.walked = pavement(p, a, idx, t.cx, t.cz, 'sidewalk'); const k = kerbs(p, a, idx, t.cx, t.cz, t.paved!, (x, z) => this.streetAngle(x, z)); if (!k) return;
    const g = new THREE.BufferGeometry(); for (let i = 0; i < k.pos.length; i++) k.pos[i] /= 32767;
    g.setAttribute('pos4', once(new THREE.BufferAttribute(k.pos, 4))); g.setAttribute('attr', once(new THREE.BufferAttribute(k.attr, 4, true))); g.setIndex(once(new THREE.BufferAttribute(k.index, 1))); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 40 / SC, 0), 740 / SC);
    const o = new THREE.Mesh(g, this.mats.kerb); this.place(t, o, 2); o.userData.walk = true; t.bytes += k.pos.byteLength + k.attr.byteLength + k.index.byteLength;
  }
  private get(kind: string, tx: number, ty: number): Tile | null {
    const k = `${tx}_${ty}`; if (!this.have[kind]?.has(k)) return null;
    const key = kind + k; let t = this.tiles.get(key);
    if (!t) { const S = kind === 'f' || kind === 'l' ? 4000 : 1000; t = { key, kind, tx, ty, cx: tx * S + S / 2, cz: -(ty * S + S / 2), state: 0, objs: [], used: 0, bytes: 0, wantT: 0, fails: 0 }; this.tiles.set(key, t); }
    return t;
  }
  private want(t: Tile | null, pri: number) { if (!t) return; t.used = this.frame; t.wantT = pri; if (t.state === 0) { t.state = 1; this.queue.push(t); } }
  private url(t: Tile) { return `/city/${t.kind}/${t.tx}_${t.ty}.bin?v=${this.version}`; }
  private pump() {
    if (this.queue.length > 1) this.queue.sort((a, b) => a.wantT - b.wantT);
    while (this.inflight < 10 && this.queue.length) {
      const t = this.queue.shift()!;
      if (this.frame - t.used > 90) { t.state = 0; continue; }
      this.inflight++;
      this.decode(this.url(t))
        .then((d) => this.ready.push(() => { this.build(t, d); t.state = 2; this.built++; }))
        .catch(() => { t.fails++; setTimeout(() => { t.state = 0; }, Math.min(30000, 1000 * 2 ** t.fails)); })
        .finally(() => { this.inflight--; });
    }
  }
  private show(t: Tile | null, on: boolean) { if (t && t.state === 2) for (const o of t.objs) o.visible = on && (!o.userData.walk || !!this.visitor); }

  /** Choose levels for this frame. `dist` is camera distance to each tile in metres. */
  update(cam: THREE.PerspectiveCamera, frustum: THREE.Frustum, focus: THREE.Vector3, goal: { x: number; z: number }, budgetMs = 5) {
    this.frame++; if (!!this.visitor !== this.walking) { this.walking = !!this.visitor; for (const m of [this.mats.base, this.mats.overlay, this.mats.bld]) forWalk(m, this.walking); }
    if (this.visitor) this.raiseNear(this.visitor);
    const end = performance.now() + budgetMs; while (this.ready.length && performance.now() < end) this.ready.shift()!();
    const pxScale = Math.tan((cam.fov * Math.PI) / 360) * 2, q = this.quality, sph = new THREE.Sphere();
    const NEAR_G = (3300 * q) / pxScale, FULL = (2100 * q) / pxScale, MID = (6400 * q) / pxScale, TREE = (2700 * q) / pxScale, TREE1 = (850 * q) / pxScale, TREE0 = (80 * q) / pxScale; let water = false;
    for (const t of this.tiles.values()) if (t.state === 2) for (const o of t.objs) o.visible = false;
    for (const o of this.stands.values()) o.visible = false;
    const gmask = new Map<string, number>(), bmask = new Map<string, number>(); this.casters.length = 0; this.lights.length = 0;
    const cp = cam.position; let miss = 0;
    const X0 = this.meta.gx0 / 1000, X1 = X0 + (this.meta.gw - 1) / 32, Y0 = this.meta.gn0 / 1000, Y1 = Y0 + (this.meta.gh - 1) / 32;
    // near tiles in a window around the focus
    const reach = Math.ceil(Math.min(MID, cp.distanceTo(focus) * 2.2) / 1000) + 1, fx = Math.floor(focus.x / 1000), fy = Math.floor(-focus.z / 1000), rr = Math.min(reach, 20);
    for (let ty = Math.max(Y0, fy - rr); ty <= Math.min(Y1 - 1, fy + rr); ty++) for (let tx = Math.max(X0, fx - rr); tx <= Math.min(X1 - 1, fx + rr); tx++) {
      const cx = tx * 1000 + 500, cz = -(ty * 1000 + 500), d = Math.max(1, Math.hypot(cp.x - cx, cp.y, cp.z - cz) - 500);
      const keep = this.keptNear.has(`${tx}_${ty}`);
      if (d > MID && !keep) continue;
      sph.center.set(cx, 60, cz); sph.radius = 800; const vis = frustum.intersectsSphere(sph); sph.radius = 1500; const nearVis = vis || frustum.intersectsSphere(sph);
      if (!nearVis) continue;
      const pk = `${Math.floor(tx / 4)}_${Math.floor(ty / 4)}`, bit = 2 ** ((((ty % 4) + 4) % 4) * 4 + (((tx % 4) + 4) % 4)), pri = d + (vis ? 0 : 1e5);
      if (d < NEAR_G) { const g = this.get('g', tx, ty); if (g) { this.want(g, pri); if (g.state === 2) { if (vis) { this.show(g, true); if ((g as any).wet) water = true; } gmask.set(pk, (gmask.get(pk) ?? 0) + bit); } else if (vis) miss++; } }
      const full = d < FULL || keep, b = full ? this.get('b', tx, ty) : null, m = this.get('m', tx, ty); this.want(b, pri + 50); let shown: Tile | null = null;
      if (b && b.state === 2) shown = b; else { this.want(m, pri + 20); if (m && m.state === 2) shown = m; else if (full === false) { const b2 = this.tiles.get(`b${tx}_${ty}`); if (b2?.state === 2) shown = b2; } if (vis && (full ? b : m && !shown)) miss++; }
      if (shown) { shown.used = this.frame; bmask.set(pk, (bmask.get(pk) ?? 0) + bit); for (const o of shown.objs) { o.visible = vis; this.casters.push(o); } }
      const gt = this.tiles.get(`g${tx}_${ty}`); if (gt?.state === 2 && d < NEAR_G) for (const o of gt.objs) if (o.userData.cast) this.casters.push(o);
      if (d < TREE && this.showTrees) { const t = this.get('t', tx, ty); this.want(t, pri + 400); if (t?.state === 2) for (const o of t.objs) { if (o.userData.lamp) { o.visible = vis && U.uLamps.value > 0.02; if (U.uLamps.value > 0.02) this.lights.push(o); } else { o.visible = vis; const g = (o as THREE.Mesh).geometry as THREE.InstancedBufferGeometry, shape: Shape = o.userData.shape, src = this.treeGeo[shape === 'fall' ? (U.uLeaf.value < 0.45 ? 'bare' : 'ever') : shape][d < TREE0 ? 0 : d < TREE1 * (shape === 'fir' ? 0.55 : 1) ? 1 : 2].attributes; if (g.getAttribute('position') !== src.position) for (const k in src) g.setAttribute(k, src[k]); const k = Math.min(1, Math.max(0.22, 1.25 - d / TREE)); g.instanceCount = Math.round(o.userData.n * k * (0.4 + 0.6 * Math.min(1, q))); if (d < TREE * 0.6) this.casters.push(o); } } }
    }
    for (const kind of ['f', 'l'] as const) for (const k of this.have[kind] ?? []) {
      const [tx, ty] = k.split('_').map(Number), cx = tx * 4000 + 2000, cz = -(ty * 4000 + 2000); sph.center.set(cx, 60, cz); sph.radius = 3000;
      const full = (kind === 'f' ? gmask : bmask).get(k) ?? 0; if (!frustum.intersectsSphere(sph)) continue;
      const d = Math.hypot(cp.x - cx, cp.y, cp.z - cz), t = this.get(kind, tx, ty)!; this.want(t, d * 0.5 + (kind === 'l' ? 3000 : 0)); (t as any).gmask = (t as any).bmask = full;
      if (t.state === 2 && full < 65535) { for (const o of t.objs) { o.visible = true; if (kind === 'l' && d < MID * 1.6) this.casters.push(o); } } else if (t.state !== 2) { miss++; if (kind === 'f' && full < 65535) { const o = this.stands.get(t) ?? this.standIn(t); if (o) o.visible = true; } }
    }
    // Once the first view is in: the full terrain, then distant ground and skyline around where the camera is headed, nearest first.
    if (this.loadedOnce && !SPARING && this.queue.length === 0 && this.inflight < 3) {
      if (this.fullTerrain) { const load = this.fullTerrain; this.fullTerrain = null; void load().catch(() => { /* the coarse grid stays */ }); }
      if (q >= 0.7) for (const kind of ['f', 'l'] as const) {
        const near: [number, Tile][] = [];
        for (const k of this.have[kind]) { const [tx, ty] = k.split('_').map(Number), t = this.get(kind, tx, ty)!; if (t.state !== 0) { t.used = this.frame; continue; } const d = Math.hypot(t.cx - goal.x, t.cz - goal.z); if (d < AHEAD) near.push([d, t]); }
        near.sort((a, b) => a[0] - b[0]); for (const [d, t] of near.slice(0, 2)) this.want(t, 9e5 + d);
      }
    }
    this.finely(q); this.waterInView = water || this.seaInView(cam);
    this.photo.update(cp, frustum, q);
    this.pending = miss + this.ready.length + this.photo.busy; if (!this.loadedOnce && miss === 0 && this.frame > 5) this.loadedOnce = true;
    this.pump(); if (this.frame % 120 === 0) this.evict();
    this.sea.position.set(0, U.uTide.value, 0);
    treeUniforms.uKeep.value = 1;
  }
  private evict() {
    const list = [...this.tiles.values()].filter((t) => t.state === 2 && t.kind !== 'f' && t.kind !== 'l').sort((a, b) => a.used - b.used); let bytes = list.reduce((s, t) => s + t.bytes, 0); const cap = this.budget * Math.min(1, this.quality);
    for (const t of list) { if (bytes < cap || this.frame - t.used < 240) break; bytes -= t.bytes; for (const o of t.objs) { this.group.remove(o); (o as THREE.Mesh).geometry.dispose(); } t.objs = []; t.state = 0; t.info = undefined; t.roads = t.decks = undefined; t.paved = t.walked = t.curbed = undefined; t.stands = undefined; }
  }
  /** March a ray through building boxes of loaded tiles. Returns the first building hit; its id is the tile and the record's place in it. */
  // ---- the city in a chosen year. A city may bake, beside its tiles, the year of the building each vertex belongs to
  // (years/meta.json and years/<kind>/<tx>_<ty>.bin, runs of [count, year] as uint16 pairs). Nothing is fetched until asked for.
  private yearOn = false; private yearMeta: { v: string; from: number; to: number; tiles: Record<string, string[]> } | null | undefined; private yearHas = new Set<string>();
  /** The span of years this city can show, or null when it has none baked. */
  async yearSpan(): Promise<{ from: number; to: number } | null> {
    if (!hasProduct('years')) { this.yearMeta = null; return null; }
    if (this.yearMeta === undefined) { try { const r = await fetch(rooted('/city/years/meta.json'), { priority: 'low' }); this.yearMeta = r.ok ? await r.json() : null; } catch { this.yearMeta = null; } for (const [k, l] of Object.entries(this.yearMeta?.tiles ?? {})) for (const key of l) this.yearHas.add(k + key); }
    return this.yearMeta ? { from: this.yearMeta.from, to: this.yearMeta.to } : null;
  }
  /** Show only what stood in a year; null for the city as it is. Buildings of unknown age always show. */
  async showYear(y: number | null) {
    if (y != null && !(await this.yearSpan())) return; U.uYear.value = y ?? 9999; if (y == null || this.yearOn) return;
    this.yearOn = true; for (const t of this.tiles.values()) if ((t as any).bmesh) void this.dated(t);
  }
  private async dated(t: Tile) {
    const m = (t as any).bmesh as THREE.Mesh | undefined, key = `${t.tx}_${t.ty}`; if (!m || (t as any).dated || !this.yearHas.has(t.kind + key)) return; (t as any).dated = true;
    try {
      const r = await fetchBin(`/city/years/${t.kind}/${key}.bin?v=${this.yearMeta!.v}`); if (!r.ok) return; const runs = new Uint16Array(await r.arrayBuffer()), n = m.geometry.getAttribute('pos4')?.count ?? 0, a = new Uint8Array(n * 4); let v = 0;
      for (let i = 0; i + 1 < runs.length && v < n; i += 2) { const y = runs[i + 1], end = Math.min(n, v + runs[i]); if (y) for (; v < end; v++) { a[v * 4] = y & 255; a[v * 4 + 1] = y >> 8; } else v = end; }
      if ((t as any).bmesh === m) m.geometry.setAttribute('yr4', once(new THREE.BufferAttribute(a, 4, true)));
    } catch { (t as any).dated = false; }
  }
  /**
   * Which way the street runs, near each point: the ground overlay's road ribbons come in pairs of vertices across the
   * road (left, right), so each pair is a cross-section and the gap from one pair to the next is the road's direction.
   * Kept per 16 m cell, the widest road winning, for whatever a city stands beside a kerb (a bike share rack).
   */
  private streetDir = new Map<number, { a: number; w: number }>();
  private learnStreets(t: Tile, p: Int16Array, a: Uint8Array) {
    const CELL = 16, n = p.length / 4, k = 1 / SC;
    for (let i = 0; i + 3 < n; i += 2) {
      const m = a[i * 4], w = a[i * 4 + 2];
      if (m < 29 || m > 32 || a[(i + 2) * 4] !== m || a[i * 4 + 1] !== 0 || a[(i + 1) * 4 + 1] !== 255) continue;
      const cx = (p[i * 4] + p[(i + 1) * 4]) * 0.5 * k + t.cx, cz = (p[i * 4 + 2] + p[(i + 1) * 4 + 2]) * 0.5 * k + t.cz;
      const nx = (p[(i + 2) * 4] + p[(i + 3) * 4]) * 0.5 * k + t.cx, nz = (p[(i + 2) * 4 + 2] + p[(i + 3) * 4 + 2]) * 0.5 * k + t.cz;
      const dx = nx - cx, dz = nz - cz; if (dx * dx + dz * dz < 1 || dx * dx + dz * dz > 400 * 400) continue;
      const ang = Math.atan2(dz, dx);
      for (let f = 0; f <= 1; f += 0.25) {
        const key = Math.round((cx + dx * f) / CELL) * 65536 + Math.round((cz + dz * f) / CELL), o = this.streetDir.get(key);
        if (!o || w > o.w) this.streetDir.set(key, { a: ang, w });
      }
    }
  }
  /** Set while a visitor is down on a street: trees round them are drawn finely. */
  visitor: { x: number; z: number } | null = null; private walking = false; private fine = new THREE.Group(); private fineGeo: Record<'ever' | 'bare' | 'palm', THREE.BufferGeometry> | null = null; private fineAt = { x: Infinity, z: Infinity, built: -1, bare: false };
  private finely(q: number) {
    const v = q >= 0.7 && this.showTrees ? this.visitor : null, u = fineTrees.value; if (!v) { if (u.z) { u.z = 0; this.fell(); } return; }
    u.set(v.x, v.z, FINE); const at = this.fineAt, bare = U.uLeaf.value < 0.45; if (Math.hypot(v.x - at.x, v.z - at.z) < 5 && at.built === this.built && at.bare === bare) return;
    this.fell(); this.fineAt = { ...v, built: this.built, bare }; this.fineGeo ??= { ever: fineLeafy(), bare: fineBare(), palm: palmGeometry(3) }; if (!this.fine.parent) this.group.add(this.fine);
    for (const t of this.tiles.values()) if (t.stands && Math.abs(t.cx - v.x) < 500 + FINE && Math.abs(t.cz - v.z) < 500 + FINE) for (const o of t.stands) {
      const near = treesNear(o.userData.stand as Stand, ((o as THREE.Mesh).geometry as THREE.InstancedBufferGeometry).instanceCount, v.x - t.cx, v.z - t.cz, FINE + 5), n = near.kind.length; if (!n) continue;
      const shape = o.userData.shape as Shape, g = new THREE.InstancedBufferGeometry(); for (const [k, a] of Object.entries(this.fineGeo[shape === 'fall' ? (bare ? 'bare' : 'ever') : shape === 'palm' ? 'palm' : 'ever'].attributes)) g.setAttribute(k, a);
      g.setAttribute('inst', new THREE.InstancedBufferAttribute(near.inst, 4, true)); g.setAttribute('kind', new THREE.InstancedBufferAttribute(near.kind, 1)); g.instanceCount = n;
      const m = new THREE.Mesh(g, fineTreeMaterial); m.position.copy(o.position); m.frustumCulled = false; m.renderOrder = 8; this.fine.add(m);
    }
  }
  /** The shapes are shared, so only what is this mesh's own is let go. */
  private fell() { for (const m of this.fine.children as THREE.Mesh[]) { for (const k of ['position', 'nrm', 'leaf']) m.geometry.deleteAttribute(k); m.geometry.dispose(); } this.fine.clear(); this.fineAt.x = Infinity; }
  /** Is this spot in a neighborhood where nobody parks along the street (city.json noParking)? Its outline is rough, so a street that runs along the edge is not counted. */
  keptClear(x: number, z: number): boolean {
    return this.meta.hoods.some((h) => { if (!CITY.noParking?.includes(h.n)) return false; let odd = false; for (let i = 0, j = h.r.length - 1; i < h.r.length; j = i++) { const [ax, an] = h.r[i], [bx, bn] = h.r[j], l = (bx - ax) ** 2 + (bn - an) ** 2 || 1, t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (-z - an) * (bn - an)) / l)); if (Math.hypot(ax + (bx - ax) * t - x, an + (bn - an) * t + z) < 30) return false; if (an > -z !== bn > -z && x < ax + ((bx - ax) * (-z - an)) / (bn - an)) odd = !odd; } return odd; });
  }
  /** Is this spot on a road between mapped curbs? */
  pavedAt(x: number, z: number): boolean { return !!this.tiles.get(`g${Math.floor(x / 1000)}_${Math.floor(-z / 1000)}`)?.paved?.(x, z); }
  /** Is this spot on a sidewalk beside a mapped curb? */
  walkedAt(x: number, z: number): boolean { return !!this.tiles.get(`g${Math.floor(x / 1000)}_${Math.floor(-z / 1000)}`)?.walked?.(x, z); }
  /** Where the trees that are drawn stand within r metres of a point, but for conifers. */
  treesAt(x: number, z: number, r: number): { x: number; z: number }[] {
    const out: { x: number; z: number }[] = []; if (this.showTrees) for (const t of this.tiles.values()) if (t.stands && Math.abs(t.cx - x) < 500 + r && Math.abs(t.cz - z) < 500 + r) for (const o of t.stands) { const s = treesNear(o.userData.stand as Stand, (o.geometry as THREE.InstancedBufferGeometry).instanceCount, x - t.cx, z - t.cz, r); for (let i = 0; i < s.kind.length; i++) out.push({ x: s.inst[i * 4] / 16 + t.cx, z: s.inst[i * 4 + 2] / 16 + t.cz }); }
    return out;
  }
  /** The roads of the loaded ground tiles that come within r metres of a point. */
  roadsNear(x: number, z: number, r: number, decks = false): Strip[] {
    const out: Strip[] = []; for (const t of this.tiles.values()) if (Math.abs(t.cx - x) < 500 + r && Math.abs(t.cz - z) < 500 + r) for (const l of decks ? [t.roads, t.decks] : [t.roads]) for (const q of l ?? []) if (q.box[0] < x + r && q.box[2] > x - r && q.box[1] < z + r && q.box[3] > z - r) out.push(q);
    return out;
  }
  /** The direction (radians, scene x/z) of the street nearest a point within about 40 m, or null. */
  streetAngle(x: number, z: number): number | null {
    const CELL = 16, cx = Math.round(x / CELL), cz = Math.round(z / CELL); let best: { a: number; w: number } | null = null, bd = 1e9;
    for (let r = 0; r <= 2; r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
      const o = this.streetDir.get((cx + i) * 65536 + (cz + j)); if (!o) continue;
      const d = i * i + j * j - o.w / 400; if (d < bd) { bd = d; best = o; }
    }
    return best ? best.a : null;
  }
  pick(ray: THREE.Ray): { id: string; name: string; x: number; z: number; base: number; top: number; box: [number, number, number, number]; point: THREE.Vector3 } | null {
    // A few models are whole complexes or bridges, with boxes hundreds of metres wide that a ray enters long before it
    // reaches anything. One of those is only the answer when no ordinary building is hit.
    const o = ray.origin, d = ray.direction;
    type Cand = { lo: number; wide: boolean; inj: boolean; hit: { id: string; name: string; x: number; z: number; base: number; top: number; box: [number, number, number, number]; point: THREE.Vector3 }; };
    const cands: Cand[] = [];
    const overlap = (a: [number, number, number, number], b: [number, number, number, number]) => {
      const x0 = Math.max(a[0], b[0]), x1 = Math.min(a[2], b[2]), z0 = Math.max(a[1], b[1]), z1 = Math.min(a[3], b[3]);
      return x1 > x0 && z1 > z0 ? (x1 - x0) * (z1 - z0) : 0;
    };
    for (const t of this.tiles.values()) {
      if (!t.info || t.state !== 2 || this.frame - t.used > 5) continue;
      const hit = new THREE.Sphere(new THREE.Vector3(t.cx, 60, t.cz), 820); if (!ray.intersectsSphere(hit)) continue;
      const I = t.info; const injBoxes: [number, number, number, number][] = [];
      for (let k = 0; k < I.length; k += 7) {
        const nm = t.names?.[I[k + 6]] ?? '';
        if (!landmarkIsInjected(nm)) continue;
        injBoxes.push([t.cx + I[k] / 4, t.cz - I[k + 3] / 4, t.cx + I[k + 2] / 4, t.cz - I[k + 1] / 4]);
      }
      for (let k = 0; k < I.length; k += 7) {
        const x0 = t.cx + I[k] / 4, z1 = t.cz - I[k + 1] / 4, x1 = t.cx + I[k + 2] / 4, z0 = t.cz - I[k + 3] / 4, y0 = I[k + 4] / 4, y1 = I[k + 5] / 4;
        const nm = t.names?.[I[k + 6]] ?? '';
        const box: [number, number, number, number] = [x0, z0, x1, z1];
        if (!landmarkIsInjected(nm) && injBoxes.some((b) => overlap(box, b) > 0.25)) continue;
        const big = !nm.includes('©') && (x1 - x0 > 250 || z0 - z1 > 250 || z1 - z0 > 250);
        let lo = 0, hi = 1e12;
        let a = (x0 - o.x) / d.x, b = (x1 - o.x) / d.x; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
        a = (z0 - o.z) / d.z; b = (z1 - o.z) / d.z; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
        a = (y0 - o.y) / d.y; b = (y1 - o.y) / d.y; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
        if (lo > hi) continue;
        cands.push({
          lo, wide: big, inj: landmarkIsInjected(nm),
          hit: { id: `${t.key}:${k / 7}`, name: nm, x: (x0 + x1) / 2, z: (z0 + z1) / 2, base: y0, top: y1, box, point: o.clone().addScaledVector(d, lo) },
        });
      }
    }
    const narrow = cands.filter((c) => !c.wide);
    const pool = narrow.length ? narrow : cands;
    pool.sort((p, q) => {
      if (p.inj !== q.inj) return p.inj ? -1 : 1;
      if (p.inj && q.inj) {
        const pc = p.hit.name.includes('©') ? 0 : 1;
        const qc = q.hit.name.includes('©') ? 0 : 1;
        if (pc !== qc) return pc - qc;
      }
      return p.lo - q.lo;
    });
    return pool[0]?.hit ?? null;
  }
  /** Where a ray meets the ground (or water). */
  ground(ray: THREE.Ray, out = new THREE.Vector3()): THREE.Vector3 | null {
    if (ray.direction.y > -0.01) return null; let y = 10;
    for (let i = 0; i < 5; i++) { const t = (y - ray.origin.y) / ray.direction.y; out.copy(ray.origin).addScaledVector(ray.direction, t); y = Math.max(0, this.height(out.x, out.z)); }
    return out;
  }
  stats() { let n = 0, b = 0; for (const t of this.tiles.values()) if (t.state === 2) { n++; b += t.bytes; } return { tiles: n, mb: Math.round(b / 1e6), queue: this.queue.length, pending: this.pending }; }
}
