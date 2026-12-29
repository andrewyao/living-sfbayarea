import * as THREE from 'three';
import type { Engine } from '../engine/engine.ts';
import { U } from '../engine/env.ts';
import { nearestOn, type Line } from '../engine/path.ts';
import type { Strip } from '../engine/tiles.ts';
import { CAR_LENGTH, carGeometry, type CarKind } from './car-shapes.ts';
import { Batch } from './models.ts';

/** The ground's own numbers (ground.ts), so painted and solid cars agree: metres a second, metres a car, and the share of those places filled. */
const FLOW: Record<number, { speed: number; gap: number; fill: number; edge: number }> = { 30: { speed: 7.5, gap: 74, fill: 0.42, edge: 2 }, 31: { speed: 10, gap: 38, fill: 0.7, edge: 1.6 }, 32: { speed: 24, gap: 42, fill: 0.95, edge: 2.4 } };
/** Room a visitor keeps from the middle of a passing car, and how near a lane may run before nobody drives in it. */
export const CLEAR = 2.1, SHUT = 1.2;
/** Parked cars: one place every so many metres, how many are taken, and the room left at a corner. */
const PLACE = 6.4, TAKEN = 0.72, CORNER = 7;
export interface Spot { x: number; z: number; dx: number; dz: number }
export interface Car extends Spot { on: Strip; lane: number; way: 1 | -1; s: number; v: number; off: number; pace: number; kind: CarKind; colour: number; gone: boolean }
export interface Parked extends Spot { kind: CarKind; colour: number }
export interface Walker { x: number; z: number; line: Line; /** at eye level a car waits for the visitor */ low: boolean }

const len = (q: Strip) => q.s[q.s.length - 1], keyAt = (x: number, z: number) => `${Math.round(x / 2)},${Math.round(z / 2)}`;
const COLOURS = ['#eceeee', '#eceeee', '#eceeee', '#b9bdc1', '#7f8489', '#4b4f54', '#2a2c30', '#121315', '#121315', '#7d1218', '#16305a', '#3b5a78'].map((c) => new THREE.Color(c));
/** What a San Francisco street might hold today. The mix is a guess; robotaxis are only ever seen driving. */
const kindOf = (r: number, driving = false): CarKind => (driving && r > 0.88 ? 'robotaxi' : r < 0.14 ? 'fastback' : r < 0.42 ? 'crossover' : r < 0.64 ? 'sedan' : r < 0.94 ? 'suv' : 'van');
const WHITE = 0;
/** The middle of a strip s metres along it, and the way it runs there. */
export function along(q: Strip, s: number): Spot {
  let i = 1; while (i < q.s.length - 1 && q.s[i] < s) i++; const d = q.s[i] - q.s[i - 1] || 1, t = (s - q.s[i - 1]) / d, dx = (q.x[i] - q.x[i - 1]) / d, dz = (q.z[i] - q.z[i - 1]) / d;
  return { x: q.x[i - 1] + dx * d * t, z: q.z[i - 1] + dz * d * t, dx, dz };
}
/** How far right of the middle a lane lies, counting lanes from the left. */
export const laneAt = (q: Strip, lane: number) => { const w = (q.w - FLOW[q.mat].edge) / q.lanes; return (lane + 0.5) * w - (q.lanes * w) / 2; };
/** Traffic keeps right: on a two-way road the right-hand half runs with the strip and the rest against it. */
export const wayOf = (q: Strip, lane: number): 1 | -1 => (q.one || lane >= q.lanes * 0.5 ? 1 : -1);
/** The same place always gets the same car. */
const chance = (x: number, z: number, k: number) => { const h = Math.sin(Math.round(x) * 12.9898 + Math.round(z) * 78.233 + k * 37.719) * 43758.5453; return h - Math.floor(h); };

/** Cars standing along both sides of the ordinary streets near a point. They are invented: nobody publishes who is parked where. */
export function parkCars(strips: Strip[], x: number, z: number, r: number, walk?: Line, paved: (x: number, z: number) => boolean = () => false): Parked[] {
  const out: Parked[] = [];
  for (const q of strips) {
    if (q.mat > 31 || q.link || len(q) < 20) continue;
    for (let s = PLACE; s < len(q) - PLACE / 2; s += PLACE) {
      const m = along(q, s); if (Math.hypot(m.x - x, m.z - z) > r) continue;
      const a = along(q, Math.max(0, s - 6)), b = along(q, Math.min(len(q), s + 6)); if (a.dx * b.dx + a.dz * b.dz < 0.97) continue;
      for (const side of [1, -1]) {
        // beside a mapped curb where there is one, if the lanes leave room; else at the edge of the lanes
        const edge = q.w / 2, on = (d: number) => paved(m.x - m.dz * side * d, m.z + m.dx * side * d); let curb = 0; if (on(edge + 0.3)) { curb = edge + 0.3; while (curb < edge + 9 && on(curb + 0.4)) curb += 0.4; if (curb < edge + 1.8) continue; }
        const off = side * (curb ? curb - 1.15 : edge + 0.2), px = m.x - m.dz * off, pz = m.z + m.dx * off;
        if (chance(px, pz, 1) > TAKEN || (walk && nearestOn(walk, px, pz).off < CLEAR + 1.1) || strips.some((o) => o !== q && inTheWay(o, px, pz, m)) || (q.one && side < 0 && strips.some((o) => o !== q && facing(o, m)))) continue;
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
  cars: Car[] = []; private strips: Strip[] = []; private have = new Set<Strip>(); private ends = new Map<string, [Strip, 0 | 1][]>(); private shut = new Map<Strip, boolean[]>(); private line: Line | null = null;
  constructor(private rnd: () => number = Math.random) {}
  setRoads(strips: Strip[], line: Line) {
    if (line !== this.line) { this.shut.clear(); this.line = line; }
    this.strips = strips; this.have = new Set(strips); this.ends.clear();
    for (const q of strips) for (const e of [0, 1] as const) { const i = e ? q.x.length - 1 : 0, k = keyAt(q.x[i], q.z[i]); this.ends.get(k)?.push([q, e]) ?? this.ends.set(k, [[q, e]]); }
    for (const c of this.cars) if (!this.have.has(c.on)) c.gone = true;
    for (const q of this.shut.keys()) if (!this.have.has(q)) this.shut.delete(q);
  }
  clear() { this.cars = []; this.strips = []; this.have.clear(); this.ends.clear(); this.shut.clear(); this.line = null; }
  /** Lanes the walk itself runs along, where nobody drives. */
  private closed(q: Strip): boolean[] {
    let c = this.shut.get(q); if (c) return c; c = Array.from({ length: q.lanes }, (_, l) => { for (let s = 0; s <= len(q); s += 6) { const m = along(q, s), o = laneAt(q, l); if (nearestOn(this.line!, m.x - m.dz * o, m.z + m.dx * o).off < SHUT) { const n = along(q, Math.min(len(q), s + 6)), w = nearestOn(this.line!, n.x - n.dz * o, n.z + n.dx * o).off; if (w < SHUT || s + 6 > len(q)) return true; } } return false; });
    this.shut.set(q, c); return c;
  }
  private want(r: number, volume: number, x: number, z: number) { let n = 0; for (const q of this.strips) { const f = FLOW[q.mat]; n += (within(q, x, z, r) * q.lanes * f.fill * volume) / f.gap; } return Math.round(n); }

  step(dt: number, w: Walker, r: number, volume: number, most: number) {
    const fresh = !this.cars.length, target = Math.min(most, this.want(r, Math.min(1.1, volume), w.x, w.z));
    // a full street from the first frame; after that newcomers arrive in the distance
    for (let k = fresh ? target * 6 : 4; k > 0 && this.cars.length < target; k--) this.arrive(w, r, fresh);
    const lanes = new Map<Strip, Car[][]>(); for (const c of this.cars) { let l = lanes.get(c.on); if (!l) lanes.set(c.on, (l = Array.from({ length: c.on.lanes }, () => []))); l[c.lane].push(c); }
    for (const l of lanes.values()) for (const row of l) row.sort((a, b) => (b.s - a.s) * b.way);
    for (const l of lanes.values()) for (const row of l) for (let i = 0; i < row.length; i++) this.drive(row[i], row[i - 1] ?? this.beyond(row[i], lanes), dt, w);
    for (const c of this.cars) if (!c.gone) { const d = Math.hypot(c.x - w.x, c.z - w.z); if (d > r * 1.1 || (w.low && d < CLEAR)) c.gone = true; }
    this.cars = this.cars.filter((c) => !c.gone);
  }
  private arrive(w: Walker, r: number, anywhere: boolean) {
    const total = this.strips.reduce((n, q) => n + len(q) * q.lanes * (FLOW[q.mat].fill / FLOW[q.mat].gap), 0); let t = this.rnd() * total, q = this.strips[0]; for (const o of this.strips) { q = o; t -= len(o) * o.lanes * (FLOW[o.mat].fill / FLOW[o.mat].gap); if (t <= 0) break; } if (!q) return;
    const lane = Math.min(q.lanes - 1, Math.floor(this.rnd() * q.lanes)), s = this.rnd() * len(q), m = along(q, s), d = Math.hypot(m.x - w.x, m.z - w.z); if (d > r || d < (anywhere ? 12 : r * 0.7) || this.closed(q)[lane]) return;
    if (this.cars.some((c) => c.on === q && c.lane === lane && Math.abs(c.s - s) < 14)) return;
    const pace = FLOW[q.mat].speed * (0.9 + 0.2 * this.rnd()), kind = kindOf(this.rnd(), true), c: Car = { on: q, lane, way: wayOf(q, lane), s, v: pace, off: laneAt(q, lane), pace, kind, colour: kind === 'robotaxi' ? WHITE : Math.floor(this.rnd() * COLOURS.length), gone: false, x: 0, z: 0, dx: 0, dz: 0 };
    this.set(c, 1); this.cars.push(c);
  }
  /** The last car to have entered the road this one is about to join. */
  private beyond(c: Car, lanes: Map<Strip, Car[][]>): Car | undefined {
    if ((c.way > 0 ? len(c.on) - c.s : c.s) > 25) return undefined; const n = this.next(c); if (!n) return undefined; const row = lanes.get(n.on)?.[n.lane]; return row?.[row.length - 1];
  }
  private next(c: Car): { on: Strip; lane: number; way: 1 | -1; s: number } | null {
    const q = c.on, i = c.way > 0 ? q.x.length - 1 : 0, j = c.way > 0 ? i - 1 : 1, dx = q.x[i] - q.x[j], dz = q.z[i] - q.z[j], l = Math.hypot(dx, dz) || 1, X = Math.round(q.x[i] / 2), Z = Math.round(q.z[i] / 2); let best: { on: Strip; way: 1 | -1 } | null = null, straight = 0.5;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [o, e] of this.ends.get(`${X + a},${Z + b}`) ?? []) {
      if (o === q || (e && o.one)) continue; const u = e ? o.x.length - 1 : 0, v = e ? u - 1 : 1, ex = o.x[v] - o.x[u], ez = o.z[v] - o.z[u], cos = (dx * ex + dz * ez) / (l * (Math.hypot(ex, ez) || 1)) + (o.mat === q.mat ? 0.02 : 0); if (cos > straight) { straight = cos; best = { on: o, way: e ? -1 : 1 }; }
    }
    if (!best) return null; const o = best.on, shut = this.closed(o), mine = o.lanes === 1 ? [0] : Array.from({ length: o.lanes }, (_, k) => k).filter((k) => o.one || wayOf(o, k) === best!.way), open = mine.filter((k) => !shut[k]); if (!open.length) return null;
    // the lane that lies nearest to the one it is in
    const from = c.off * c.way, lane = open.reduce((a, b) => (Math.abs(laneAt(o, b) * best!.way - from) < Math.abs(laneAt(o, a) * best!.way - from) ? b : a)); return { on: o, lane, way: best.way, s: best.way > 0 ? 0 : len(o) };
  }
  private drive(c: Car, ahead: Car | undefined, dt: number, w: Walker) {
    let v = c.pace; const q = c.on, turn = along(q, Math.min(len(q), Math.max(0, c.s + c.way * 9))); if (turn.dx * c.dx * c.way + turn.dz * c.dz * c.way < 0.92) v = Math.min(v, 3);
    if (ahead && ahead !== c) { const g = Math.hypot(ahead.x - c.x, ahead.z - c.z), front = (ahead.x - c.x) * c.dx + (ahead.z - c.z) * c.dz; if (front > 0 || g < 1) v = Math.min(v, Math.max(0, (g - 7.5) * 0.8)); }
    if (w.low) { const rx = w.x - c.x, rz = w.z - c.z, front = rx * c.dx + rz * c.dz; if (front > 0 && front < 16 && Math.abs(rz * c.dx - rx * c.dz) < CLEAR - 0.05) v = Math.min(v, Math.max(0, (front - 6) * 0.8)); }
    c.v += Math.min(3 * dt, Math.max(-9 * dt, v - c.v)); c.s += c.way * c.v * dt;
    const over = c.way > 0 ? c.s - len(q) : -c.s; if (over > 0) { const n = this.next(c); if (!n) { c.gone = true; return; }
      // someone is already in the mouth of that lane, from another road perhaps: wait
      if (this.cars.some((o) => o !== c && !o.gone && o.on === n.on && o.lane === n.lane && Math.abs(o.s - n.s) < 8)) { c.s = c.way > 0 ? len(q) : 0; c.v = 0; this.set(c, 0); return; }
      if (n.way !== c.way) c.off = -c.off; c.on = n.on; c.lane = n.lane; c.way = n.way; c.s = n.s + n.way * over; }
    this.set(c, 1 - Math.exp(-dt * Math.max(0.2, c.v * 0.25)));
  }
  private set(c: Car, k: number) {
    c.off += (laneAt(c.on, c.lane) - c.off) * k; const m = along(c.on, c.s); let x = m.x - m.dz * c.off, z = m.z + m.dx * c.off;
    // a lane beside the visitor's own path gives them room, unless the car is crossing it
    const n = this.line ? nearestOn(this.line, x, z) : null; if (n && n.off < CLEAR && n.off > 0.3) { const a = nearestOn(this.line!, x + m.dx * 4, z + m.dz * 4), b = nearestOn(this.line!, x - m.dx * 4, z - m.dz * 4); if (Math.abs(a.s - b.s) > 7.2) { const e = Math.sign(c.off) * (CLEAR - n.off); x -= m.dz * e; z += m.dx * e; } }
    c.x = x; c.z = z; c.dx = m.dx * c.way; c.dz = m.dz * c.way;
  }
}
/** Metres of a strip that lie within r of a point, to the nearest few. */
function within(q: Strip, x: number, z: number, r: number) { let n = 0; for (let i = 1; i < q.s.length; i++) if (Math.hypot((q.x[i] + q.x[i - 1]) / 2 - x, (q.z[i] + q.z[i - 1]) / 2 - z) < r) n += q.s[i] - q.s[i - 1]; return n; }

/** Metres the road lies above the ground (DRAWN in tools/bake/bake.py). */
const LAID = 0.05;
/** Metres within which a car is drawn in full. */
const DETAIL = 55;
/** Draws the cars round a visitor on a street, and takes the painted ones off the road there. */
export class Cars {
  private traffic = new Traffic(); private parked: Parked[] = []; private group = new THREE.Group(); private batch = new Map<string, Batch>(); private at = { x: Infinity, z: Infinity, built: -1 }; private m = new THREE.Matrix4(); private on = false;
  private f = new THREE.Vector3(); private up = new THREE.Vector3(); private side = new THREE.Vector3();
  constructor(private en: Engine, private reach: number, private most: number) { en.scene.add(this.group); }
  get count() { return { driving: this.traffic.cars.length, parked: this.parked.length }; }
  update(dt: number, w: Walker | null) {
    U.uCarNear.value = w ? this.reach : 0;
    if (!w) { if (this.on) { this.on = false; this.traffic.clear(); this.parked = []; this.at.x = Infinity; this.draw(); } return; }
    this.on = true; this.near = w; const city = this.en.city;
    if (Math.hypot(w.x - this.at.x, w.z - this.at.z) > 40 || city.built !== this.at.built) { this.at = { x: w.x, z: w.z, built: city.built }; const near = city.roadsNear(w.x, w.z, this.reach + 60); this.traffic.setRoads(near, w.line); this.parked = parkCars(near, w.x, w.z, this.reach * 0.8, w.line, (x, z) => city.pavedAt(x, z)); }
    this.traffic.step(dt, w, this.reach, U.uTraffic.value, this.most); this.draw();
  }
  private near = { x: 0, z: 0 };
  private draw() {
    for (const c of this.traffic.cars) this.put(c, c.kind, c.colour, false); for (const c of this.parked) this.put(c, c.kind, c.colour, true); for (const b of this.batch.values()) b.flush();
  }
  private put(c: Spot, kind: CarKind, colour: number, parked: boolean) {
    const plain = Math.hypot(c.x - this.near.x, c.z - this.near.z) > DETAIL, k = kind + (parked ? ' parked' : '') + (plain ? ' plain' : ''); let b = this.batch.get(k); if (!b) this.batch.set(k, (b = new Batch(carGeometry(kind, parked, plain), false, this.group, (o) => this.en.casters.push(o))));
    // it tips with the ground under its wheels, and rides high enough that a crest does not swallow one
    const h = CAR_LENGTH[kind] * 0.31, G = this.en.city, at = (u: number, v: number) => G.surface(c.x + c.dx * h * u - c.dz * 0.8 * v, c.z + c.dz * h * u + c.dx * 0.8 * v), fl = at(1, -1), fr = at(1, 1), bl = at(-1, -1), br = at(-1, 1);
    const mid = (fl + fr + bl + br) / 4, nose = (fl + fr - bl - br) / 4, roll = (fr + br - fl - bl) / 4, y = mid + Math.max(Math.abs(fl + br - fr - bl) / 4, G.surface(c.x, c.z) - mid - 0.12) + LAID;
    this.f.set(c.dx * h, nose, c.dz * h).normalize(); this.side.set(-c.dz * 0.8, roll, c.dx * 0.8).normalize(); this.up.crossVectors(this.side, this.f).normalize(); this.side.crossVectors(this.f, this.up); this.m.makeBasis(this.side, this.up, this.f.negate()).setPosition(c.x, y, c.z); b.add(this.m, COLOURS[colour], colour, 0);
  }
}
