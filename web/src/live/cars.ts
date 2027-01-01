import * as THREE from 'three';
import type { Engine } from '../engine/engine.ts';
import { U } from '../engine/env.ts';
import { isPhone } from '../engine/device.ts';
import { groundSpan } from '../engine/camera.ts';
import { headingAt, nearestOn, pointAt, type Line } from '../engine/path.ts';
import { laneAt, overAt, stretch, type Strip } from '../engine/roads.ts';
import { CAR_LENGTH, carGeometry, miniature, type CarKind } from './car-shapes.ts';
import { Batch, underCar, underCarGeometry } from './models.ts';

/** The ground's own numbers (ground.ts), so painted and solid cars agree: metres a second, metres a car, and the share of those places filled. */
const FLOW: Record<number, { speed: number; gap: number; fill: number }> = { 30: { speed: 7.5, gap: 74, fill: 0.42 }, 31: { speed: 10, gap: 38, fill: 0.7 }, 32: { speed: 24, gap: 42, fill: 0.95 } };
/** How near its own path something is in a car's way, and part of the room a walk needs from the parked ones. */
export const CLEAR = 2.1;
/** The share of the distance to the last car over which the farthest ones shrink away, and the seconds one takes to come or go with nowhere to do it out of sight. */
const FADE = 0.12, FADES = 1.2;
/** Metres within which a car looks out for others crossing its way, and the seconds it will stand for them. */
const BLOCK = 20, PATIENCE = 4;
/** Metres between the two halves of a street, at most: past that it is another street. */
const STREET = 14;
/** Parked cars: one place every so many metres, how many are taken, and the room left at a corner. */
const PLACE = 6.4, TAKEN = 0.72, CORNER = 7;
export interface Spot { x: number; z: number; dx: number; dz: number }
export interface Car extends Spot { on: Strip; lane: number; way: 1 | -1; s: number; v: number; off: number; pace: number; kind: CarKind; colour: number; gone: boolean; /** how far it is shown from where it drives, wearing off after a turn */ ex: number; ez: number; /** 0 before it has come, 1 when it is there */ here: number; /** it has nowhere to go on to */ leaving: boolean; /** seconds it has stood giving way; once its patience is out, and below nought, it goes first */ wait: number }
export interface Parked extends Spot { kind: CarKind; colour: number }
export interface Walker { x: number; z: number; line: Line; /** at eye level the visitor is one more car in the lane */ low: boolean; /** the way they go, and the metres a second they would like to */ dx?: number; dz?: number; v?: number; /** set down here, not driven */ moved?: boolean }

/** The ground a view from above looks at: the middle of it, and how far round that cars are wanted. */
export interface View { x: number; z: number; r: number }

const len = (q: Strip) => q.s[q.s.length - 1], keyAt = (x: number, z: number) => `${Math.round(x / 2)},${Math.round(z / 2)}`;
const COLOURS = ['#eceeee', '#eceeee', '#eceeee', '#b9bdc1', '#7f8489', '#4b4f54', '#2a2c30', '#121315', '#121315', '#7d1218', '#16305a', '#3b5a78'].map((c) => new THREE.Color(c));
/** What a San Francisco street might hold today. The mix is a guess; robotaxis are only ever seen driving. */
const kindOf = (r: number, driving = false): CarKind => (driving && r > 0.88 ? 'robotaxi' : r < 0.14 ? 'fastback' : r < 0.42 ? 'crossover' : r < 0.64 ? 'sedan' : r < 0.94 ? 'suv' : 'van');
const WHITE = 0;
/** The middle of a strip s metres along it, and the way it runs there. */
export function along(q: Strip, s: number): Spot {
  const i = stretch(q, s), d = q.s[i] - q.s[i - 1] || 1, t = (s - q.s[i - 1]) / d, dx = (q.x[i] - q.x[i - 1]) / d, dz = (q.z[i] - q.z[i - 1]) / d;
  return { x: q.x[i - 1] + dx * d * t, z: q.z[i - 1] + dz * d * t, dx, dz };
}
/** The height of a bridge s metres along it. */
const heightOn = (q: Strip, s: number) => { const y = q.y!, i = stretch(q, s), t = Math.min(1, Math.max(0, (s - q.s[i - 1]) / (q.s[i] - q.s[i - 1] || 1))); return y[i - 1] + (y[i] - y[i - 1]) * t; };
export { laneAt };
/** Traffic keeps right: on a two-way road the right-hand half runs with the strip and the rest against it. */
export const wayOf = (q: Strip, lane: number): 1 | -1 => (q.one || lane >= q.lanes * 0.5 ? 1 : -1);
/** The same place always gets the same car. */
const chance = (x: number, z: number, k: number) => { const h = Math.sin(Math.round(x) * 12.9898 + Math.round(z) * 78.233 + k * 37.719) * 43758.5453; return h - Math.floor(h); };

/** Cars standing along both sides of the ordinary streets near a point. They are invented: nobody publishes who is parked where. `kept` is ground where none may stand. */
export function parkCars(strips: Strip[], x: number, z: number, r: number, walk?: Line, paved: (x: number, z: number) => boolean = () => false, kept: (x: number, z: number) => boolean = () => false): Parked[] {
  const out: Parked[] = [];
  for (const q of strips) {
    if (q.mat > 31 || q.link || len(q) < 20) continue;
    for (let s = PLACE; s < len(q) - PLACE / 2; s += PLACE) {
      const m = along(q, s); if (Math.hypot(m.x - x, m.z - z) > r) continue;
      const a = along(q, Math.max(0, s - 6)), b = along(q, Math.min(len(q), s + 6)); if (a.dx * b.dx + a.dz * b.dz < 0.97) continue;
      for (const side of [1, -1]) {
        // beside a mapped curb where there is one, if the lanes leave room; else at the edge of the lanes
        const edge = q.w / 2, on = (d: number) => paved(m.x - m.dz * side * d, m.z + m.dx * side * d); let curb = 0; if (on(edge + 0.3)) { curb = edge + 0.3; while (curb < edge + 9 && on(curb + 0.4)) curb += 0.4; if (curb < edge + 1.8) continue; } else if (on(0)) continue;
        const off = side * (curb ? curb - 1.15 : edge + 0.2), px = m.x - m.dz * off, pz = m.z + m.dx * off;
        if (chance(px, pz, 1) > TAKEN || kept(px, pz) || (walk && nearestOn(walk, px, pz).off < CLEAR + 1.1) || strips.some((o) => o !== q && inTheWay(o, px, pz, m)) || (q.one && side < 0 && strips.some((o) => o !== q && facing(o, m)))) continue;
        if (out.some((o) => Math.hypot(o.x - px, o.z - pz) < PLACE * 0.85)) continue;
        const f = q.one ? 1 : side; out.push({ x: px, z: pz, dx: m.dx * f, dz: m.dz * f, kind: kindOf(chance(px, pz, 2)), colour: Math.floor(chance(px, pz, 3) * COLOURS.length) });
      }
    }
  }
  return out;
}
/** Is this the other half of a divided road, running back along the left of m? */
function facing(o: Strip, m: Spot): boolean {
  if (!o.one) return false; const { x, z, dx, dz } = m; if (x < o.box[0] - 25 || x > o.box[2] + 25 || z < o.box[1] - 25 || z > o.box[3] + 25) return false;
  for (let i = 1; i < o.x.length; i++) { const ax = o.x[i - 1], az = o.z[i - 1], bx = o.x[i] - ax, bz = o.z[i] - az, d = Math.hypot(bx, bz) || 1; if ((bx * dx + bz * dz) / d > -0.9) continue; const t = Math.min(1, Math.max(0, ((x - ax) * bx + (z - az) * bz) / (d * d))), rx = ax + bx * t - x, rz = az + bz * t - z, left = rx * dz - rz * dx; if (left > 0 && Math.hypot(rx, rz) < 25) return true; }
  return false;
}
/** Would a car here stand on another road, or in the mouth of one? */
function inTheWay(o: Strip, x: number, z: number, m: Spot): boolean {
  const R = o.w / 2 + CORNER; if (x < o.box[0] - R || x > o.box[2] + R || z < o.box[1] - R || z > o.box[3] + R) return false;
  for (let i = 1; i < o.x.length; i++) {
    const ax = o.x[i - 1], az = o.z[i - 1], bx = o.x[i] - ax, bz = o.z[i] - az, d = Math.hypot(bx, bz); if (!d) continue;
    const t = Math.min(1, Math.max(0, ((x - ax) * bx + (z - az) * bz) / (d * d))), off = Math.hypot(x - ax - bx * t, z - az - bz * t), level = Math.abs((bx * m.dx + bz * m.dz) / d) > 0.9;
    if (off < o.w / 2 + (level ? 0 : CORNER)) return true;
  }
  return false;
}

/** Cars driving the streets round a visitor. Each keeps to its lane, holds back from the one in front and goes on along the straightest road ahead. */
export class Traffic {
  cars: Car[] = []; private strips: Strip[] = []; private have = new Set<Strip>(); private ends = new Map<string, [Strip, 0 | 1][]>(); private was: { x: number; z: number; low: boolean } | null = null; private seen: View | null = null; private full = 0; private hour = 1; private turning = false;
  constructor(private rnd: () => number = Math.random) {}
  setRoads(strips: Strip[]) {
    this.strips = strips; this.have = new Set(strips); this.ends.clear(); this.exits.clear();
    for (const q of strips) for (const e of [0, 1] as const) { const i = e ? q.x.length - 1 : 0, k = keyAt(q.x[i], q.z[i]); this.ends.get(k)?.push([q, e]) ?? this.ends.set(k, [[q, e]]); }
    for (const c of this.cars) if (!this.have.has(c.on)) c.gone = true;
  }
  clear() { this.cars = []; this.strips = []; this.have.clear(); this.ends.clear(); this.exits.clear(); this.was = this.seen = null; }
  /** Metres to the nearest car in the way of someone at a point going a way, Infinity when it is clear. One coming the other way counts only for a step `back`, toward those waiting behind. */
  room(x: number, z: number, dx: number, dz: number, back = false): number {
    let far = Infinity; for (const c of this.cars) { const rx = c.x - x, rz = c.z - z, front = rx * dx + rz * dz; if (front > 0 && front < 60 && Math.abs(rz * dx - rx * dz) < CLEAR && (back || c.dx * dx + c.dz * dz > -0.5)) far = Math.min(far, front - CAR_LENGTH[c.kind] / 2); }
    return far;
  }
  private want(r: number, volume: number, x: number, z: number) { let n = 0; for (const q of this.strips) { const f = FLOW[q.mat]; n += (within(q, x, z, r) * q.lanes * f.fill * volume) / f.gap; } return Math.round(n); }

  step(dt: number, w: Walker, r: number, volume: number, most: number) {
    // set down somewhere else, as by the slider: the street there is as full as this one was
    const moved = this.was ? Math.hypot(w.x - this.was.x, w.z - this.was.z) : 0; if (moved > 60) this.cars = []; else if (w.moved || moved > 12 || (w.low && this.was && !this.was.low)) this.cars = this.cars.filter((c) => Math.hypot(c.x - w.x, c.z - w.z) > 8); this.was = { x: w.x, z: w.z, low: w.low };
    const fresh = !this.cars.length, target = Math.min(most, this.want(r, Math.min(1.1, volume), w.x, w.z));
    // a full street from the first frame; after that newcomers arrive in the distance
    for (let k = fresh ? target * 6 : 4; k > 0 && this.cars.length < target; k--) this.arrive(w, r, fresh ? 12 : r * 0.7, fresh ? 1 : 0);
    this.advance(dt, w, r);
  }
  /** The roads under a view from above, filled where it did not reach before. Cars already there drive on. */
  cover(v: View, strips: Strip[], volume: number, most: number) {
    this.squares.clear(); const old = this.seen, had = this.have, fill = Math.min(1.1, volume); this.setRoads(strips); this.cars = this.cars.filter((c) => !c.gone && Math.hypot(c.x - v.x, c.z - v.z) < v.r * 1.1); this.seen = { ...v }; this.full = this.want(v.r, 1, v.x, v.z); if (!old) this.hour = fill;
    const share = Math.min(1, most / (this.full * fill || 1)), cell = (a: number) => Math.floor(a / 8), taken = new Map<string, Car[]>(), note = (c: Car) => { const k = `${cell(c.x)},${cell(c.z)}`; taken.get(k)?.push(c) ?? taken.set(k, [c]); }; for (const c of this.cars) note(c);
    const free = (x: number, z: number, dx: number, dz: number) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const c of taken.get(`${cell(x) + i},${cell(z) + j}`) ?? []) if (Math.hypot(c.x - x, c.z - z) < (c.dx * dx + c.dz * dz > 0.5 && Math.abs((c.x - x) * dz - (c.z - z) * dx) < 2 ? 8 : 2.6)) return false; return true; };
    for (const q of strips) {
      const f = FLOW[q.mat], kept = old && had.has(q), L = len(q), n = Math.floor(L / f.gap + this.rnd());
      for (let lane = 0; lane < q.lanes; lane++) for (let k = 0; k < n; k++) {
        if (this.rnd() > f.fill * fill * share) continue; const s = ((k + 0.2 + 0.6 * this.rnd()) * L) / n, m = along(q, s), o = laneAt(q, lane), u = wayOf(q, lane), x = m.x - m.dz * o, z = m.z + m.dx * o;
        if (Math.hypot(x - v.x, z - v.z) > v.r || (kept && Math.hypot(x - old.x, z - old.z) < old.r) || !free(x, z, m.dx * u, m.dz * u)) continue; note(this.join(q, lane, s, 1));
      }
    }
  }
  /** Drives the cars under a view from above. Newcomers arrive at its rim, unless the hour has changed and the streets with it. */
  flow(dt: number, volume: number, most: number) {
    const v = this.seen; if (!v) return; const w: Walker = { x: v.x, z: v.z, line: [], low: false }, now = Math.min(1.1, volume), target = Math.min(most, Math.round(this.full * now));
    if (Math.abs(now / this.hour - 1) > 0.15) { this.hour = now; this.turning = true; } else if (Math.abs(this.cars.length / (target || 1) - 1) < 0.1) this.turning = false;
    for (let k = 4; k > 0 && this.cars.length < target; k--) this.arrive(w, v.r, this.turning ? 0 : v.r * RIM, 0);
    if (this.turning && this.cars.length > target) this.cars[Math.floor(this.rnd() * this.cars.length)].leaving = true;
    this.advance(dt, w, v.r);
  }
  /** Who is where, in squares of BLOCK metres, for cars to look out for those crossing their way. */
  private squares = new Map<number, Car[]>();
  /** How fast a car may go and still stop for one that will be first across its way. Whoever is nearer to where they cross goes first; one that has stood too long goes anyway, or four could wait on each other for ever. */
  private giveWay(c: Car): number {
    if (c.wait < 0) return Infinity; const X = Math.floor(c.x / BLOCK), Z = Math.floor(c.z / BLOCK); let v = Infinity;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const o of this.squares.get((X + i) * 65536 + Z + j) ?? []) {
      if (o === c || o.gone || !o.on.y !== !c.on.y) continue; const turn = c.dx * o.dz - c.dz * o.dx, rx = o.x - c.x, rz = o.z - c.z;
      // one alongside, where a lane narrows or two become one: whoever is behind drops back
      if (Math.abs(turn) < 0.5) { const front = rx * c.dx + rz * c.dz; if (front > 0 && front < 12 && c.dx * o.dx + c.dz * o.dz > 0 && Math.abs(rx * c.dz - rz * c.dx) < 1.75) v = Math.min(v, Math.max(1, (front - 6.5) * 0.8)); continue; }
      const mine = (rx * o.dz - rz * o.dx) / turn, theirs = (rx * c.dz - rz * c.dx) / turn; if (mine < 2 || mine > BLOCK || theirs < -4.5 || theirs > BLOCK * 0.8) continue;
      if (theirs < mine || o.wait < 0) v = Math.min(v, Math.max(0, (mine - 6) * 0.7));
    }
    return v;
  }
  private advance(dt: number, w: Walker, r: number) {
    for (const q of this.squares.values()) q.length = 0; for (const c of this.cars) { const k = Math.floor(c.x / BLOCK) * 65536 + Math.floor(c.z / BLOCK), q = this.squares.get(k); if (q) q.push(c); else this.squares.set(k, [c]); }
    const lanes = new Map<Strip, Car[][]>(); for (const c of this.cars) { let l = lanes.get(c.on); if (!l) lanes.set(c.on, (l = Array.from({ length: c.on.lanes }, () => []))); l[c.lane].push(c); }
    for (const l of lanes.values()) for (const row of l) row.sort((a, b) => (b.s - a.s) * b.way);
    for (const l of lanes.values()) for (const row of l) for (let i = 0; i < row.length; i++) this.drive(row[i], row[i - 1] ?? this.beyond(row[i], lanes), dt, w);
    for (const c of this.cars) if (!c.gone) { const d = Math.hypot(c.x - w.x, c.z - w.z); c.here = Math.min(1, Math.max(0, c.here + (c.leaving ? -dt : dt) / FADES)); if (d > r * 1.1 || (c.leaving && !c.here)) c.gone = true; }
    this.cars = this.cars.filter((c) => !c.gone);
  }
  private arrive(w: Walker, r: number, from: number, here: number) {
    const total = this.strips.reduce((n, q) => n + len(q) * q.lanes * (FLOW[q.mat].fill / FLOW[q.mat].gap), 0); let t = this.rnd() * total, q = this.strips[0]; for (const o of this.strips) { q = o; t -= len(o) * o.lanes * (FLOW[o.mat].fill / FLOW[o.mat].gap); if (t <= 0) break; } if (!q) return;
    const lane = Math.min(q.lanes - 1, Math.floor(this.rnd() * q.lanes)), s = this.rnd() * len(q), m = along(q, s), d = Math.hypot(m.x - w.x, m.z - w.z); if (d > r || d < from) return;
    if (this.cars.some((c) => c.on === q && c.lane === lane && Math.abs(c.s - s) < 14)) return;
    this.join(q, lane, s, here);
  }
  private join(q: Strip, lane: number, s: number, here: number): Car {
    const pace = FLOW[q.mat].speed * (0.9 + 0.2 * this.rnd()), kind = kindOf(this.rnd(), true), c: Car = { on: q, lane, way: wayOf(q, lane), s, v: pace, off: laneAt(q, lane), pace, kind, colour: kind === 'robotaxi' ? WHITE : Math.floor(this.rnd() * COLOURS.length), gone: false, x: 0, z: 0, dx: 0, dz: 0, ex: 0, ez: 0, here, leaving: false, wait: 0 };
    this.set(c, 1); this.cars.push(c); return c;
  }
  /** The last car to have entered the road this one is about to join. */
  private beyond(c: Car, lanes: Map<Strip, Car[][]>): Car | undefined {
    if ((c.way > 0 ? len(c.on) - c.s : c.s) > 25) return undefined; const n = this.next(c); if (!n) return undefined; const row = lanes.get(n.on)?.[n.lane]; return row?.[row.length - 1];
  }
  /** The straightest road on from each end of each road, found once. */
  private exits = new Map<Strip, { [way: number]: { on: Strip; way: 1 | -1 } | null }>();
  private exit(q: Strip, way: 1 | -1): { on: Strip; way: 1 | -1 } | null {
    let known = this.exits.get(q); if (!known) this.exits.set(q, (known = {})); if (known[way] !== undefined) return known[way];
    const i = way > 0 ? q.x.length - 1 : 0, j = way > 0 ? i - 1 : 1, dx = q.x[i] - q.x[j], dz = q.z[i] - q.z[j], l = Math.hypot(dx, dz) || 1, X = Math.round(q.x[i] / 2), Z = Math.round(q.z[i] / 2); let best: { on: Strip; way: 1 | -1 } | null = null, straight = -0.6;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [o, e] of this.ends.get(`${X + a},${Z + b}`) ?? []) {
      if (o === q || (e && o.one)) continue; const u = e ? o.x.length - 1 : 0, v = e ? u - 1 : 1, ex = o.x[v] - o.x[u], ez = o.z[v] - o.z[u], cos = (dx * ex + dz * ez) / (l * (Math.hypot(ex, ez) || 1)) + (o.mat === q.mat ? 0.02 : 0); if (cos > straight) { straight = cos; best = { on: o, way: e ? -1 : 1 }; }
    }
    return (known[way] = best);
  }
  private next(c: Car): { on: Strip; lane: number; way: 1 | -1; s: number } | null {
    const q = c.on, best = this.exit(q, c.way);
    // at the end of a road it turns round
    if (!best) return q.one ? null : { on: q, lane: q.lanes - 1 - c.lane, way: c.way > 0 ? -1 : 1, s: c.way > 0 ? len(q) : 0 };
    const o = best.on, open = o.lanes === 1 ? [0] : Array.from({ length: o.lanes }, (_, k) => k).filter((k) => o.one || wayOf(o, k) === best.way); if (!open.length) return null;
    // the lane that lies nearest to the one it is in
    const from = c.off * c.way, lane = open.reduce((a, b) => (Math.abs(laneAt(o, b) * best.way - from) < Math.abs(laneAt(o, a) * best.way - from) ? b : a)); return { on: o, lane, way: best.way, s: best.way > 0 ? 0 : len(o) };
  }
  private drive(c: Car, ahead: Car | undefined, dt: number, w: Walker) {
    let v = c.pace; const q = c.on, rest = c.way > 0 ? len(q) - c.s : c.s, turn = along(q, Math.min(len(q), Math.max(0, c.s + c.way * 9))); if (turn.dx * c.dx * c.way + turn.dz * c.dz * c.way < 0.92) v = Math.min(v, 3);
    // a visitor hurried along the street would run into the ones ahead, so those hurry too
    if (w.low && w.v) { const rx = c.x - w.x, rz = c.z - w.z, u = w.dx ?? 0, k = w.dz ?? 0, front = rx * u + rz * k; if (front > 0 && front < 90 && Math.abs(rz * u - rx * k) < CLEAR && c.dx * u + c.dz * k > 0.7) v = Math.max(v, w.v * 1.1); }
    if (rest < 14 && v > 4) { const n = this.next(c), a = n && along(n.on, n.s); if (!n || (a!.dx * c.dx + a!.dz * c.dz) * n.way < 0.8) v = 3 + rest * 0.35; }
    if (ahead && ahead !== c) { const g = Math.hypot(ahead.x - c.x, ahead.z - c.z), front = (ahead.x - c.x) * c.dx + (ahead.z - c.z) * c.dz; if (front > 0 || g < 1) v = Math.min(v, Math.max(0, (g - 7.5) * 0.8)); }
    const give = this.giveWay(c); if (give < v) v = give; c.wait = c.wait < 0 ? Math.min(0, c.wait + dt) : give < 0.5 && c.v < 0.5 ? (c.wait > PATIENCE ? -PATIENCE : c.wait + dt) : 0;
    if (w.low) { const rx = w.x - c.x, rz = w.z - c.z, front = rx * c.dx + rz * c.dz; if (front > 0 && front < 16 && Math.abs(rz * c.dx - rx * c.dz) < CLEAR - 0.05) v = Math.min(v, Math.max(0, (front - 6) * 0.8)); }
    c.v += Math.min(3 * dt, Math.max(-9 * dt, v - c.v)); c.s += c.way * c.v * dt;
    const over = c.way > 0 ? c.s - len(q) : -c.s; if (over > 0) { const n = this.next(c); if (!n) { c.s = c.way > 0 ? len(q) : 0; c.v = 0; c.leaving = true; this.set(c, 0); return; }
      // someone is already in the mouth of that lane, from another road perhaps: wait
      if (this.cars.some((o) => o !== c && !o.gone && o.on === n.on && o.lane === n.lane && Math.abs(o.s - n.s) < 8)) { c.s = c.way > 0 ? len(q) : 0; c.v = 0; this.set(c, 0); return; }
      const { x, z } = c; if (n.way !== c.way) c.off = -c.off; c.on = n.on; c.lane = n.lane; c.way = n.way; c.s = n.s + n.way * over; c.ex = c.ez = 0; this.set(c, 0); c.ex = x - c.x; c.ez = z - c.z; }
    const k = Math.exp(-dt * Math.max(0.2, c.v * 0.25)); c.ex *= k; c.ez *= k; this.set(c, 1 - k);
  }
  private set(c: Car, k: number) {
    c.off += (laneAt(c.on, c.lane) + overAt(c.on, c.lane, c.s + c.way * 5) - c.off) * k; const m = along(c.on, c.s), X = m.dx * c.way, Z = m.dz * c.way; c.x = m.x - m.dz * c.off + c.ex; c.z = m.z + m.dx * c.off + c.ez;
    if (!c.dx && !c.dz) { c.dx = X; c.dz = Z; return; }
    // it swings round a corner; it does not snap
    const a = Math.atan2(c.dz, c.dx), b = a + (((Math.atan2(Z, X) - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * (1 - (1 - k) ** 2); c.dx = Math.cos(b); c.dz = Math.sin(b);
  }
}
/** How far to the right of a walk's line someone driving it that way (1 with the line, -1 against it) would be: in the right-hand lane of their side
 *  of the street, which may be mapped as a road of its own, or the next one in where `open` says something stands in that. Null where no road is known yet. */
export function driversLane(strips: Strip[], line: Line, s: number, way: 1 | -1, open: (x: number, z: number) => boolean = () => true): number | null {
  const p = pointAt(line, s), h = (headingAt(line, s, 12) * Math.PI) / 180, ux = Math.sin(h) * way, uz = -Math.cos(h) * way; const mine: number[] = []; let any: number | null = null;
  for (const q of strips) {
    if (q.link) continue;
    for (let i = 1; i < q.x.length; i++) {
      const ax = q.x[i - 1] - p.x, az = q.z[i - 1] - p.z, bx = q.x[i] - q.x[i - 1], bz = q.z[i] - q.z[i - 1], d = Math.hypot(bx, bz), cos = d ? (bx * ux + bz * uz) / d : 0; if (Math.abs(cos) < 0.85) continue;
      // where the road crosses a line square to the way, and how far right that is
      const t = -(ax * ux + az * uz) / (d * cos); if (t < -0.02 || t > 1.02) continue; const mid = (az + bz * t) * ux - (ax + bx * t) * uz; if (Math.abs(mid) > STREET) continue; const same = cos > 0 ? 1 : -1;
      for (let l = 0; l < q.lanes; l++) { const o = mid + laneAt(q, l) * same; if (wayOf(q, l) === same) mine.push(o); if (any == null || Math.abs(o) < Math.abs(any)) any = o; }
    }
  }
  mine.sort((a, b) => b - a); return mine.find((o) => [-1, 0, 1].every((e) => open(p.x - uz * (o + e), p.z + ux * (o + e)))) ?? mine[0] ?? any;
}
/** Metres of a strip that lie within r of a point, to the nearest few. */
function within(q: Strip, x: number, z: number, r: number) { let n = 0; for (let i = 1; i < q.s.length; i++) if (Math.hypot((q.x[i] + q.x[i - 1]) / 2 - x, (q.z[i] + q.z[i - 1]) / 2 - z) < r) n += q.s[i] - q.s[i - 1]; return n; }

/** Metres the road lies above the ground (DRAWN in tools/bake/bake.py). */
const LAID = 0.05;
/** Metres within which a car is drawn in full. */
const DETAIL = 55;
/** From above: how many metres a pixel covers when cars begin to be left to the road shader (ground.ts), from the rim inward, and when the last one is; and below how many one is worth round wheels. */
const THIN = 0.55, FLAT = 0.72, CLOSE = 0.05;
/** From above, at the best quality: how far round the middle of the view cars are solid, and how many there may be. */
const WIDE = 1300, MANY = 3200;
/** They drive this much further out than they are drawn, so that they come and go unseen; RIM is where that margin starts. */
const MARGIN = 1.2, RIM = 0.9;
/** Draws the cars round a visitor on a street, and takes the painted ones off the road there. */
export class Cars {
  private traffic = new Traffic(); private parked: Parked[] = []; private group = new THREE.Group(); private batch = new Map<string, Batch>(); private at = { x: Infinity, z: Infinity, built: -1 }; private lanes = { line: null as Line | null, built: -1, at: new Map<number, number | null>() }; private m = new THREE.Matrix4(); private on = false;
  private f = new THREE.Vector3(); private up = new THREE.Vector3(); private side = new THREE.Vector3();
  constructor(private en: Engine, private reach: number, private most: number) { en.scene.add(this.group); }
  get driving(): Car[] { return this.traffic.cars; }
  get count() { return { driving: this.traffic.cars.length, parked: this.parked.length }; }
  /** The lane a driver would be in, evened out so that a turning lane or a wider block moves them over gently. */
  lane(line: Line, s: number, way: 1 | -1): number | null {
    const c = this.en.city, L = this.lanes, STEP = 8; if (L.line !== line || L.built !== c.built) { L.line = line; L.built = c.built; L.at.clear(); }
    const one = (k: number) => { const key = k * 2 + (way > 0 ? 1 : 0); let o = L.at.get(key); if (o === undefined) { const p = pointAt(line, k * STEP); L.at.set(key, (o = driversLane(c.roadsNear(p.x, p.z, 30), line, k * STEP, way, (x, z) => !c.walkedAt(x, z) && (c.pavedAt(x, z) || !c.pavedAt(p.x, p.z))))); } return o; };
    // over before what is in the way, not beside it
    const clear = (k: number) => { let o: number | null = null; for (let j = Math.max(0, k - 2); j <= k + 2; j++) { const v = one(j); if (v != null) o = Math.min(o ?? v, v); } return o; };
    let sum = 0, n = 0; for (let k = Math.max(0, Math.floor(s / STEP) - 2); k <= Math.floor(s / STEP) + 3; k++) { const o = clear(k), f = Math.max(0, 1 - Math.abs(s - k * STEP) / 24); if (o != null) { sum += o * f; n += f; } }
    return n ? sum / n : null;
  }
  /** Would a car parked here stand in the way of someone driving the walk, either way? */
  private inLane(line: Line, x: number, z: number): boolean {
    const { s, off } = nearestOn(line, x, z); if (off > STREET * 1.5) return false; const p = pointAt(line, s), h = (headingAt(line, s, 12) * Math.PI) / 180, right = (x - p.x) * Math.cos(h) + (z - p.z) * Math.sin(h);
    return ([1, -1] as const).some((way) => { const o = this.lane(line, s, way); return o != null && Math.abs(right - o * way) < CLEAR; });
  }
  room(x: number, z: number, dx: number, dz: number, back = false): number { return this.traffic.room(x, z, dx, dz, back); }
  update(dt: number, w: Walker | null, above = false) {
    if (!w && above) { this.above(dt); return; } if (this.high) this.leave();
    U.uCarNear.value = w ? this.reach : 0; if (w) U.uCarAt.value.set(w.x, w.z);
    if (!w) { if (this.on) { this.on = false; this.traffic.clear(); this.parked = []; this.at.x = Infinity; this.draw(); } return; }
    this.on = true; this.near = w; const city = this.en.city;
    if (Math.hypot(w.x - this.at.x, w.z - this.at.z) > 40 || city.built !== this.at.built) { this.at = { x: w.x, z: w.z, built: city.built }; const near = city.roadsNear(w.x, w.z, this.reach + 60); this.traffic.setRoads(near); this.parked = parkCars(near, w.x, w.z, this.reach * 0.8 + 40, w.line, (x, z) => city.pavedAt(x, z), (x, z) => city.keptClear(x, z) || this.inLane(w.line, x, z)); }
    this.traffic.step(dt, w, this.reach, U.uTraffic.value, this.most); this.draw();
  }
  private near = { x: 0, z: 0 };
  /** Driving is work for the processor, which a phone has less of however good its graphics. */
  private get share() { return isPhone() ? 0.4 : Math.max(0.5, this.en.city.quality); }
  private high: { at: View; built: number } | null = null;
  private leave() { this.high = null; this.traffic.clear(); U.uCarNear.value = 0; for (const b of this.batch.values()) b.flush(); }
  /** The round of ground the picture shows, as much of it as cars can be solid in. */
  private view(): View | null {
    const { pose: p, cam, focus: f } = this.en.rig, most = WIDE * this.share, px = p.dist * U.uPx.value, left = Math.min(1, (FLAT - px) / (FLAT - THIN)); if (left < 0.04) return null;
    const s = groundSpan(p.dist, p.tilt, cam.aspect), wide = Math.min(s.side * 1.15, most * 0.8), far = Math.min(s.far, 2 * Math.sqrt(most ** 2 - wide ** 2) - s.near), a = (p.az * Math.PI) / 180, k = (far - s.near) / 2;
    return { x: f.x + Math.sin(a) * k, z: f.z - Math.cos(a) * k, r: left * Math.min(most, Math.max(150, Math.hypot((far + s.near) / 2, wide))) };
  }
  private above(dt: number) {
    if (this.on) { this.on = false; this.traffic.clear(); this.parked = []; this.at.x = Infinity; this.draw(); }
    const v = this.view(), city = this.en.city; if (!v) { if (this.high) this.leave(); return; }
    const most = Math.round(MANY * this.share), h = this.high, volume = U.uTraffic.value; if (!h || h.built !== city.built || Math.hypot(v.x - h.at.x, v.z - h.at.z) > h.at.r * 0.06 || Math.abs(v.r / h.at.r - 1) > 0.07) { this.high = { at: v, built: city.built }; const r = v.r * MARGIN; this.traffic.cover({ ...v, r }, city.roadsNear(v.x, v.z, r, true), volume, most); }
    this.traffic.flow(dt, volume, most); U.uCarNear.value = v.r; U.uCarAt.value.set(v.x, v.z);
    const eye = this.en.rig.cam.position, close = CLOSE / U.uPx.value, ball = this.ball;
    for (const c of this.traffic.cars) {
      const d = Math.hypot(c.x - v.x, c.z - v.z); if (d > v.r) continue; const y = this.seat(c); ball.center.set(c.x, y, c.z); if (!this.en.frustum.intersectsSphere(ball)) continue;
      const near = ball.center.distanceTo(eye) < close, size = Math.min(1, (v.r - d) / (v.r * 0.02)) * c.here; if (size <= 0) continue; if (size < 1) this.m.scale(this.f.setScalar(size));
      this.lot(c.kind + (near ? ' near' : ' small'), () => (near ? carGeometry(c.kind, false, true) : miniature(c.kind))).add(this.m, COLOURS[c.colour], c.colour, 0); this.lot('under', underCarGeometry, underCar).add(this.m, COLOURS[0], 0, 0);
    }
    for (const b of this.batch.values()) b.flush();
  }
  private ball = new THREE.Sphere(new THREE.Vector3(), 16);
  /** Cars seen from above throw no mapped shadow: that map is drawn a few times a second, and theirs would trail behind. */
  private lot(k: string, geo: () => THREE.BufferGeometry, mat?: THREE.ShaderMaterial): Batch { let b = this.batch.get(k); if (!b) this.batch.set(k, (b = new Batch(geo(), false, this.group, () => {}, 256, mat))); return b; }
  private draw() {
    // the farthest ones rise out of the road and sink back, so that none comes or goes at a stroke
    const seen = (c: Spot, r: number) => Math.min(1, Math.max(0, (r - Math.hypot(c.x - this.near.x, c.z - this.near.z)) / (r * FADE)));
    for (const c of this.traffic.cars) this.put(c, c.kind, c.colour, false, seen(c, this.reach) * c.here); for (const c of this.parked) this.put(c, c.kind, c.colour, true, seen(c, this.reach * 0.8)); for (const b of this.batch.values()) b.flush();
  }
  private put(c: Spot, kind: CarKind, colour: number, parked: boolean, size: number) {
    if (size <= 0) return;
    const plain = Math.hypot(c.x - this.near.x, c.z - this.near.z) > DETAIL, k = kind + (parked ? ' parked' : '') + (plain ? ' plain' : ''); let b = this.batch.get(k); if (!b) this.batch.set(k, (b = new Batch(carGeometry(kind, parked, plain), false, this.group, (o) => this.en.casters.push(o))));
    this.seat(c, kind); if (size < 1) this.m.scale(this.f.setScalar(size)); b.add(this.m, COLOURS[colour], colour, 0);
  }
  /** Stands a car on its road, in `m`: it tips with the ground under its wheels, and rides high enough that a crest does not swallow one. Gives its height. */
  private seat(c: Spot & { on?: Strip; s?: number }, kind: CarKind = (c as Car).kind): number {
    const deck = c.on?.y ? c.on : null, h = CAR_LENGTH[kind] * 0.31, G = this.en.city, at = (u: number, v: number) => G.surface(c.x + c.dx * h * u - c.dz * 0.8 * v, c.z + c.dz * h * u + c.dx * 0.8 * v), on = (u: number) => (deck ? heightOn(deck, c.s! + h * u * (c as Car).way) : 0), fl = deck ? on(1) : at(1, -1), fr = deck ? fl : at(1, 1), bl = deck ? on(-1) : at(-1, -1), br = deck ? bl : at(-1, 1);
    const mid = (fl + fr + bl + br) / 4, nose = (fl + fr - bl - br) / 4, roll = (fr + br - fl - bl) / 4, y = mid + Math.max(Math.abs(fl + br - fr - bl) / 4, (deck ? mid : G.surface(c.x, c.z)) - mid - 0.12) + LAID;
    this.f.set(c.dx * h, nose, c.dz * h).normalize(); this.side.set(-c.dz * 0.8, roll, c.dx * 0.8).normalize(); this.up.crossVectors(this.side, this.f).normalize(); this.side.crossVectors(this.f, this.up); this.m.makeBasis(this.side, this.up, this.f.negate()).setPosition(c.x, y, c.z); return y;
  }
}
