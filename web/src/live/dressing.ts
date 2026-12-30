import * as THREE from 'three';
import type { Engine } from '../engine/engine.ts';
import { LAMPS, POSTS, U } from '../engine/env.ts';
import { STEP } from '../engine/kerbs.ts';
import { headingAt, nearestOn, pathLength, pointAt, type Line, type Walk } from '../engine/path.ts';
import { Batch } from './models.ts';
import { fixtureGeometry, HEADS, type Fixture } from './street-shapes.ts';

/** What the street knows of itself (engine/tiles.ts City). */
export interface Ground { pavedAt(x: number, z: number): boolean; walkedAt(x: number, z: number): boolean; treesAt(x: number, z: number, r: number): { x: number; z: number }[] }
/** `dx`, `dz` point from the thing to the road. */
export interface Placed { kind: Fixture; x: number; z: number; dx: number; dz: number }

/** Where each thing goes: one every so many metres along the walk, starting `from` metres in, its middle so far behind the edge of the curb, with the
 *  clear space it needs round it and the share of places that have one. All of it is invented. Earlier lines take their places first. */
interface Rule { kind: Fixture; every: number; from: number; back: number; room: number; share: number; only?: string[]; not?: string[]; parking?: boolean }
const PLAN: Rule[] = [
  { kind: 'standard', every: 34, from: 9, back: 0.65, room: 0.7, share: 1, only: ['market'] },
  { kind: 'lamp', every: 34, from: 9, back: 0.6, room: 0.6, share: 1, not: ['market'] },
  { kind: 'hydrant', every: 92, from: 21, back: 0.6, room: 1, share: 0.9 },
  { kind: 'drain', every: 71, from: 33, back: -0.24, room: 0.2, share: 0.9 },
  { kind: 'news', every: 118, from: 47, back: 0.75, room: 1.4, share: 0.7, only: ['market'] },
  { kind: 'cabinet', every: 131, from: 61, back: 0.7, room: 0.9, share: 0.8 },
  { kind: 'bench', every: 83, from: 39, back: 0.85, room: 1.4, share: 0.6, not: ['lombard'] },
  { kind: 'bin', every: 57, from: 14, back: 0.65, room: 0.7, share: 0.8 },
  { kind: 'rack', every: 41, from: 27, back: 0.75, room: 0.8, share: 0.7, not: ['lombard'] },
  { kind: 'bollard', every: 2.2, from: 0, back: 0.45, room: 0.5, share: 0.06, only: ['market'] },
  { kind: 'sign', every: 39, from: 18, back: 0.4, room: 0.5, share: 0.75 },
  { kind: 'meter', every: 6.4, from: 3, back: 0.42, room: 0.5, share: 0.85, parking: true },
];
/** Metres from the middle of the walk within which a curb is looked for, and the walk between them and the buildings. */
const WIDEST = 24, SIDEWALK = 1.7;
/** A curb nearer the middle of the street than this leaves no room to park. */
const PARKED = 5.7;
const chance = (a: number, b: number, k: number) => { const h = Math.sin(a * 12.9898 + b * 78.233 + k * 37.719) * 43758.5453; return h - Math.floor(h); };

/** Metres from a point to the far curb in one direction, or null where there is none: a side street, or a stretch nobody has mapped. The islands on the way are passed over. */
export function curbFrom(g: Ground, x: number, z: number, dx: number, dz: number): number | null {
  const road = (d: number) => g.pavedAt(x + dx * d, z + dz * d), walk = (d: number) => g.walkedAt(x + dx * d, z + dz * d); let last = 0;
  for (let d = 0.5; d <= WIDEST; d += 0.5) if (road(d) && !walk(d)) last = d;
  if (!last || last > WIDEST - 1) return null; let lo = last, hi = last + 0.5; for (let i = 0; i < 4; i++) { const m = (lo + hi) / 2; if (road(m) && !walk(m)) lo = m; else hi = m; }
  return walk(hi + 0.3) && walk(hi + SIDEWALK) ? hi : null;
}

/** Everything standing beside a walk between two points along it. It hangs only on the place, so it is the same on every visit. */
export function dress(g: Ground, walk: Pick<Walk, 'id' | 'line'>, from: number, to: number): Placed[] {
  const out: Placed[] = [], L = pathLength(walk.line), mid = pointAt(walk.line, (from + to) / 2), trees = g.treesAt(mid.x, mid.z, (to - from) / 2 + WIDEST), seen = new Map<number, { x: number; z: number; dx: number; dz: number } | null>();
  /** The edge of the curb s metres along, on one side, or null at a corner, where the curb bends away. */
  const edge = (s: number, side: 1 | -1) => {
    const k = Math.round(s * 5) * 2 + (side > 0 ? 1 : 0), had = seen.get(k); if (had !== undefined) return had;
    const a = (headingAt(walk.line, s, 14) * Math.PI) / 180, dx = -Math.cos(a) * side, dz = -Math.sin(a) * side, at = [-2.5, 0, 2.5].map((d) => { const p = pointAt(walk.line, s + d); return curbFrom(g, p.x, p.z, -dx, -dz); }), p = pointAt(walk.line, s), c = at[1];
    const e = c != null && at.every((v) => v != null && Math.abs(v - c) < 0.7) ? { x: p.x - dx * c, z: p.z - dz * c, dx, dz } : null; seen.set(k, e); return e;
  };
  for (const r of PLAN) {
    if (r.only?.includes(walk.id) === false || r.not?.includes(walk.id)) continue;
    for (const side of [1, -1] as const) {
      // the two sides are set out of step, as they are where one crew did each
      const start = r.from + (side < 0 ? r.every * 0.45 : 0);
      for (let i = Math.max(0, Math.ceil((from - start) / r.every)); start + i * r.every <= Math.min(to, L - 3); i++) {
        const s = start + i * r.every; if (s < 3 || chance(i, side, r.every) > r.share) continue; const e = edge(s, side); if (!e || (r.parking && Math.hypot(e.x - pointAt(walk.line, s).x, e.z - pointAt(walk.line, s).z) < PARKED)) continue;
        const x = e.x - e.dx * r.back, z = e.z - e.dz * r.back; if (out.some((o) => Math.hypot(o.x - x, o.z - z) < r.room + 0.45) || (r.back > 0 && trees.some((t) => Math.hypot(t.x - x, t.z - z) < r.room + 0.5))) continue;
        out.push({ kind: r.kind, x, z, dx: e.dx, dz: e.dz });
      }
    }
  }
  for (const t of trees) {
    const n = nearestOn(walk.line, t.x, t.z); if (n.s < from || n.s > to || n.off > WIDEST) continue; const p = pointAt(walk.line, n.s), d = n.off || 1, dx = (p.x - t.x) / d, dz = (p.z - t.z) / d, on = (u: number, v: number) => g.walkedAt(t.x + dx * u - dz * v, t.z + dz * u + dx * v);
    if ([[0.7, 0.7], [0.7, -0.7], [-0.7, 0.7], [-0.7, -0.7]].every(([u, v]) => on(u, v))) out.push({ kind: 'grate', x: t.x, z: t.z, dx, dz });
  }
  return out;
}

/** Metres within which a thing is drawn in full. */
const DETAIL = 32;
/** Draws what stands beside the walk near the visitor, and lights the street from its lamps. */
export class Dressing {
  private group = new THREE.Group(); private batch = new Map<string, Batch>(); private items: (Placed & { y: number })[] = []; private at = { x: Infinity, z: Infinity, built: -1, id: '' }; private m = new THREE.Matrix4(); private white = new THREE.Color(1, 1, 1);
  constructor(private en: Engine, private reach: number, private lamps: number) { en.scene.add(this.group); }
  get count() { return this.items.length; }
  update(v: { x: number; z: number; walk: Walk } | null) {
    if (!v) { if (this.at.id) { this.at.id = ''; this.items = []; U.uLampN.value = U.uPostN.value = 0; this.draw(0, 0); } return; }
    const a = this.at, c = this.en.city, moved = Math.hypot(v.x - a.x, v.z - a.z), fresh = moved > 30 || c.built !== a.built || v.walk.id !== a.id;
    if (fresh) {
      this.at = { x: v.x, z: v.z, built: c.built, id: v.walk.id }; const s = nearestOn(v.walk.line, v.x, v.z).s, h = (headingAt(v.walk.line, s, 60) * Math.PI) / 180;
      this.items = dress(c, v.walk, s - this.reach, s + this.reach).map((o) => ({ ...o, y: c.surface(o.x, o.z) + 0.05 + (o.kind === 'drain' ? 0 : o.kind === 'grate' ? STEP + 0.02 : STEP) /* the tiles round heights to 6 cm, so what lies flat is laid a little proud */ })); U.uStreet.value.set(v.x, v.z, Math.sin(h), -Math.cos(h));
    }
    this.draw(v.x, v.z); this.light(v.x, v.z);
  }
  private draw(x: number, z: number) {
    for (const o of this.items) {
      const plain = Math.hypot(o.x - x, o.z - z) > DETAIL, k = o.kind + (plain ? ' plain' : ''); let b = this.batch.get(k); if (!b) this.batch.set(k, (b = new Batch(fixtureGeometry(o.kind, plain), false, this.group, (q) => this.en.casters.push(q))));
      this.m.set(-o.dz, 0, -o.dx, o.x, 0, 1, 0, o.y, o.dx, 0, -o.dz, o.z, 0, 0, 0, 1); b.add(this.m, this.white, 0, 0);
    }
    for (const b of this.batch.values()) b.flush();
  }
  /** The nearest lamps, each fading in before it is one of them, so that none comes on with a jump. */
  private light(x: number, z: number) {
    const near = this.items.flatMap((o) => { const h = HEADS[o.kind]; return h ? [{ o, h, d: Math.hypot(o.x - x, o.z - z) }] : []; }).sort((a, b) => a.d - b.d), n = Math.min(this.lamps, near.length, LAMPS), far = near[n]?.d ?? this.reach, posts = Math.min(POSTS, near.length);
    for (let i = 0; i < n; i++) { const { o, h, d } = near[i]; U.uLampAt.value[i].set(o.x + o.dx * h.out, o.y + h.up, o.z + o.dz * h.out, Math.min(1, Math.max(0, (far - d) / 14))); }
    for (let i = 0; i < posts; i++) U.uPost.value[i].set(near[i].o.x, near[i].o.z); U.uLampN.value = n; U.uPostN.value = posts;
  }
}
