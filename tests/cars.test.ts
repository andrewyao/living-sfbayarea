import { describe, expect, it } from 'vitest';
import { along, CLEAR, driversLane, laneAt, parkCars, Traffic, wayOf, type Walker } from '../web/src/live/cars.ts';
import { findRoom, pavement, roadStrips, type Strip } from '../web/src/engine/tiles.ts';
import { nearestOn, type Line } from '../web/src/engine/path.ts';

const strip = (pts: [number, number][], o: Partial<Strip> = {}): Strip => {
  const s = [0]; for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); const x = pts.map((p) => p[0]), z = pts.map((p) => p[1]);
  return { x, z, s, w: 8, lanes: 2, one: false, link: false, mat: 31, box: [Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z)], ...o };
};
const dice = (seed = 7) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
/** An avenue mapped in two pieces, a one-way street with a middle lane, and a side street across them. */
const ROADS = [strip([[-200, 0], [0, 0]]), strip([[0, 0], [200, 0]]), strip([[-200, 60], [200, 60]], { lanes: 3, one: true, w: 12 }), strip([[50, -150], [50, 150]], { mat: 30 })];
/** A visitor going east in the right-hand lane at `speed`, or as fast as the car ahead lets them. */
const run = (line: Line, low: boolean, seconds: number, each: (t: Traffic, w: Walker) => void, speed = 1.4) => {
  const t = new Traffic(dice()), w: Walker = { x: -190, z: line[0][1] + driversLane(ROADS, line, 10, 1)!, line, low, dx: 1, dz: 0, v: speed }; t.setRoads(ROADS);
  for (let i = 0; i < seconds * 30 && w.x < 190; i++) { w.v = Math.min(speed, Math.max(0, (t.room(w.x, w.z, 1, 0) - 5) * 0.8)); w.x += w.v / 30; t.step(1 / 30, w, 250, 1, 80); each(t, w); } return t;
};
const AVENUE: Line = [[-200, 0], [200, 0]], ONE_WAY: Line = [[-200, 60], [200, 60]];

describe('cars round a visitor on a street', () => {
  it('keep to the right', () => {
    let seen = 0;
    for (const line of [AVENUE, ONE_WAY]) run(line, true, 40, (t) => {
      for (const c of t.cars) { const level = Math.abs(c.dx) > 0.9; seen++; if (level && c.on !== ROADS[2] && !c.ex && Math.abs(c.off - laneAt(c.on, c.lane)) < 0.3) expect(c.z * c.dx).toBeGreaterThan(0); if (c.on === ROADS[2]) expect(c.dx).toBeGreaterThan(0.9); }
    });
    expect(seen).toBeGreaterThan(1000);
  });
  it('stay in their lane', () => {
    run(ONE_WAY, false, 30, (t) => { for (const c of t.cars) if (c.on === ROADS[0] || c.on === ROADS[3]) expect(Math.abs(c.off - laneAt(c.on, c.lane))).toBeLessThan(0.3); });
  });
  it('go on from one piece of a road to the next without a jump', () => {
    const was = new Map<object, { x: number; z: number; on: Strip }>(); let crossed = 0;
    run(ONE_WAY, false, 60, (t) => { for (const c of t.cars) { const p = was.get(c); if (p) { expect(Math.hypot(c.x - p.x, c.z - p.z)).toBeLessThan(0.6); if (p.on !== c.on) crossed++; } was.set(c, { x: c.x, z: c.z, on: c.on }); } });
    expect(crossed).toBeGreaterThan(2);
  });
  it('do not run into the one in front, or into a visitor in the road', () => {
    for (const speed of [0, 1.4, 7, 21]) run(AVENUE, true, 40, (t, w) => {
      for (const c of t.cars) { expect(Math.hypot(c.x - w.x, c.z - w.z)).toBeGreaterThanOrEqual(CLEAR); for (const o of t.cars) if (o !== c && o.on === c.on && o.lane === c.lane) expect(Math.abs(o.s - c.s)).toBeGreaterThan(4.5); }
    }, speed);
  });
  it('are never gone at a stroke, however fast the visitor goes', () => {
    for (const speed of [0, 1.4, 7, 21]) { let was = new Map<object, { d: number; here: number }>(); run(AVENUE, true, 40, (t, w) => {
      const now = new Map(t.cars.map((c) => [c as object, { d: Math.hypot(c.x - w.x, c.z - w.z), here: c.here }])); for (const [c, o] of was) if (!now.has(c)) expect(o.d > 240 || o.here < 0.1).toBe(true); for (const [c, o] of now) if (was.size && !was.has(c)) expect(o.here).toBeLessThan(0.1); was = now;
    }, speed); }
  });
  it('make way for a visitor who turns round, and count as in the way of a step back', () => {
    const t = new Traffic(dice()), w: Walker = { x: 0, z: 1.6, line: AVENUE, low: true }; t.setRoads(ROADS); for (let i = 0; i < 300; i++) t.step(1 / 30, w, 250, 1, 80);
    const behind = t.cars.filter((c) => c.x < 0 && c.x > -30 && Math.abs(c.z - w.z) < 1 && c.dx > 0.9); expect(behind.length).toBeGreaterThan(0); expect(t.room(0, w.z, -1, 0, true)).toBeLessThan(30); expect(t.room(0, w.z, -1, 0)).toBe(Infinity);
    w.z = -1.6; w.moved = true; t.step(1 / 30, w, 250, 1, 80); expect(t.cars.every((c) => Math.hypot(c.x - w.x, c.z - w.z) > 7.5)).toBe(true);
  });
  it('turn where the road ahead ends at another, and turn round where there is none', () => {
    const tee = [strip([[-150, 0], [0, 0]]), strip([[0, 0], [0, 150]]), strip([[0, 0], [0, -150]])], t = new Traffic(dice()), was = new Map<object, { x: number; z: number; dx: number; dz: number; on: Strip }>(), w = { x: 0, z: 40, line: [[0, -150], [0, 150]] as Line, low: false }; let turned = 0; t.setRoads(tee);
    for (let i = 0; i < 2400; i++) { t.step(1 / 30, w, 300, 1, 30); for (const c of t.cars) { const p = was.get(c); expect(c.leaving).toBe(false); if (p) { expect(Math.hypot(c.x - p.x, c.z - p.z)).toBeLessThan(0.6); expect(c.dx * p.dx + c.dz * p.dz).toBeGreaterThan(0.9); if (p.on !== c.on) turned++; } was.set(c, { x: c.x, z: c.z, dx: c.dx, dz: c.dz, on: c.on }); } }
    expect(turned).toBeGreaterThan(3);
  });
  it('are where they were after a step, and make way when the visitor is set down elsewhere', () => {
    const t = new Traffic(dice()), w: Walker = { x: -100, z: 1.6, line: AVENUE, low: true }; t.setRoads(ROADS); t.step(1 / 30, w, 250, 1, 80); w.x = 60; t.step(1 / 30, w, 250, 1, 80); expect(t.cars.length).toBeGreaterThan(5); expect(t.cars.every((c) => Math.hypot(c.x - w.x, c.z - w.z) > 8)).toBe(true);
  });
  it('take turns where two roads run into one', () => {
    for (let seed = 1; seed < 9; seed++) {
      const fork = [strip([[-200, 20], [0, 0]], { one: true }), strip([[-200, -20], [0, 0]], { one: true }), strip([[0, 0], [250, 0]], { one: true })], t = new Traffic(dice(seed)), line: Line = [[-200, 90], [200, 90]]; t.setRoads(fork);
      for (let i = 0; i < 1200; i++) { t.step(1 / 30, { x: 0, z: 90, line, low: false }, 260, 1, 80); for (const c of t.cars) for (const o of t.cars) if (o !== c && o.on === c.on && o.lane === c.lane) expect(Math.abs(o.s - c.s)).toBeGreaterThan(4.5); }
    }
  });
  it('thin out in the small hours, and go when the walk ends', () => {
    const busy = run(AVENUE, false, 1, () => {}), quiet = new Traffic(dice()); quiet.setRoads(ROADS); quiet.step(1 / 30, { x: 0, z: 0, line: AVENUE, low: false }, 250, 0.1, 80);
    expect(quiet.cars.length).toBeLessThan(busy.cars.length / 3); busy.clear(); expect(busy.cars).toEqual([]);
  });
});

describe('the lane a visitor drives in', () => {
  it('is on the right, whichever way they go', () => { expect(driversLane(ROADS, AVENUE, 100, 1)).toBeCloseTo(laneAt(ROADS[0], 1)); expect(driversLane(ROADS, AVENUE, 100, -1)).toBeCloseTo(laneAt(ROADS[0], 1)); });
  it('is the next one in beside an island', () => expect(driversLane(ROADS, ONE_WAY, 100, 1, (_, z) => z < 62.5)).toBeCloseTo(laneAt(ROADS[2], 1)));
  it('is the outer one of several', () => expect(driversLane(ROADS, ONE_WAY, 100, 1)).toBeCloseTo(laneAt(ROADS[2], 2)));
  it('is on the other half of a divided street, going the other way', () => {
    const halves = [strip([[-200, 0], [200, 0]], { one: true }), strip([[200, -10], [-200, -10]], { one: true })]; expect(driversLane(halves, AVENUE, 100, 1)).toBeCloseTo(laneAt(halves[0], 1)); expect(driversLane(halves, AVENUE, 100, -1)).toBeCloseTo(10 + laneAt(halves[1], 1));
  });
  it('is the nearest there is where nobody may drive that way', () => { const q = strip([[-200, 0], [200, 0]], { one: true, lanes: 1, w: 5 }); expect(driversLane([q], AVENUE, 100, -1)).toBeCloseTo(0); });
  it('is not known before the road is', () => expect(driversLane([], AVENUE, 100, 1)).toBeNull());
});

describe('parked cars', () => {
  const parked = parkCars(ROADS, 0, 0, 260);
  it('stand beside the road, facing the way traffic runs, clear of corners and of each other', () => {
    expect(parked.length).toBeGreaterThan(40);
    for (const p of parked) {
      for (const q of ROADS) { const line = q.x.map((x, i) => [x, q.z[i]] as [number, number]), n = nearestOn(line, p.x, p.z); expect(n.off).toBeGreaterThan(q.w / 2); if (Math.abs(along(q, n.s).dx * p.dx + along(q, n.s).dz * p.dz) < 0.5) expect(n.off).toBeGreaterThan(q.w / 2 + 6); }
      if (Math.abs(p.z) < 6) expect(p.z * p.dx).toBeGreaterThan(0);
      for (const o of parked) if (o !== p) expect(Math.hypot(o.x - p.x, o.z - p.z)).toBeGreaterThan(5);
    }
  });
  it('leave the visitor room, and the median of a divided road clear', () => {
    const near = parkCars(ROADS, 0, 0, 260, [[-200, -4], [200, -4]]); expect(near.every((p) => Math.abs(p.z + 4) > CLEAR + 1)).toBe(true); expect(near.length).toBeLessThan(parked.length);
    const halves = parkCars([strip([[-200, 0], [200, 0]], { one: true }), strip([[200, -14], [-200, -14]], { one: true })], 0, 0, 260); expect(halves.length).toBeGreaterThan(20); expect(halves.every((p) => p.z > 0 || p.z < -14)).toBe(true);
  });
  it('leave alone the ground a city keeps clear', () => { const some = parkCars(ROADS, 0, 0, 260, undefined, undefined, (x) => x < 0); expect(some.length).toBeGreaterThan(5); expect(some).toEqual(parked.filter((p) => p.x >= 0)); });
  it('are the same ones every time', () => { expect(parkCars(ROADS, 0, 0, 260)).toEqual(parked); });
  it('stand on no sidewalk of a street narrower than its lanes', () => { const road = [strip([[0, 0], [200, 0]])], half = road[0].w / 2; expect(parkCars(road, 100, 0, 200, undefined, (_x, z) => Math.abs(z) < half - 0.5)).toEqual([]); expect(parkCars(road, 100, 0, 200, undefined, (_x, z) => Math.abs(z) < half + 3).length).toBeGreaterThan(5); });
});

describe('mapped curbs', () => {
  // a road surface 24 m wide beside x = 0..200, as the bake writes it
  const P = new Int16Array([0, 0, -12, 0, 200, 0, -12, 0, 200, 0, 12, 0, 0, 0, 12, 0].map((v, i) => (i % 4 === 3 ? 0 : v * 16))), A = new Uint8Array([0, 1, 2, 3].flatMap(() => [30, 128, 0, 240])), on = pavement(P, A, [0, 1, 2, 0, 2, 3], 0, 0)!;
  it('tell road from sidewalk', () => { expect(on(100, 11.5)).toBe(true); expect(on(100, -11.5)).toBe(true); expect(on(100, 12.5)).toBe(false); expect(on(-3, 0)).toBe(false); });
  it('are absent from a tile with none', () => expect(pavement(P, new Uint8Array([0, 1, 2, 3].flatMap(() => [30, 128, 0, 2])), [0, 1, 2, 0, 2, 3], 0, 0)).toBeNull());
  it('are where cars park', () => {
    const road = strip([[0, 0], [200, 0]]), walk: Line = [[0, 0], [200, 0]], cars = parkCars([road], 100, 0, 200, walk, on); expect(cars.length).toBeGreaterThan(5);
    for (const c of cars) { const d = Math.abs(c.z); expect(d).toBeGreaterThan(road.w / 2); expect(d + 0.95).toBeLessThan(12.1); expect(d).toBeGreaterThan(10); }
  });
});
describe('paint on the road', () => {
  // a stroke and a road as the bake writes them: a road's edges are 0 and 255 across, a stroke's never are
  const ribbon = (lo: number, hi: number, info: number) => { const p: number[] = [], a: number[] = []; for (let i = 0; i < 4; i++) for (const e of [-1, 1]) { p.push(i * 640, 0, e * 40, i * 160); a.push(30, e < 0 ? lo : hi, 20, info); } return roadStrips(new Int16Array(p), new Uint8Array(a), 0, 0); };
  it('is not taken for a road', () => expect(ribbon(1, 254, 241)).toHaveLength(0));
  it('leaves the road under it its lanes', () => { const [q] = ribbon(0, 255, 64 + 16 + 3); expect(q.lanes).toBe(3); expect(q.one).toBe(true); expect(q.link).toBe(false); });
});
describe('roadStrips', () => {
  it('reads a road whose lines break at a junction as one road', () => {
    const p: number[] = [], a: number[] = [], piece = (xs: number[], info: number, z = 0) => { for (const x of xs) for (const e of [-1, 1]) { p.push(x * 16, 0, (z + e * 4) * 16, x * 4); a.push(30, e < 0 ? 0 : 255, 32, info); } };
    piece([0, 40, 60], 2); piece([60, 80], 64 + 2); piece([80, 120], 2); piece([120, 200], 3); piece([0, 90], 64 + 2, 50);
    const q = roadStrips(Int16Array.from(p), Uint8Array.from(a), 0, 0); expect(q.map((r) => [r.x, r.lanes])).toEqual([[[0, 40, 60, 80, 120], 2], [[120, 200], 3], [[0, 90], 2]]); expect(q[0].s).toEqual([0, 40, 60, 80, 120]);
  });
  it('knows how high a bridge stands', () => {
    const p: number[] = [], a: number[] = []; for (const [x, y] of [[0, 10], [40, 14]]) for (const e of [-1, 1]) { p.push(x * 16, y * 16, e * 64, x * 4); a.push(32, e < 0 ? 0 : 255, 32, 18); }
    expect(roadStrips(Int16Array.from(p), Uint8Array.from(a), 0, 0, true)[0].y).toEqual([10, 14]); expect(roadStrips(Int16Array.from(p), Uint8Array.from(a), 0, 0)[0].y).toBeUndefined();
  });
  it('reads the middle, width and lanes of each road, and tells one ribbon from the next', () => {
    const p: number[] = [], a: number[] = [], add = (x: number, z: number, s: number, side: number, info: number) => { p.push(x * 16, 0, z * 16, s * 4); a.push(31, side, 32, info); };
    a.push(27, 128, 0, 0); p.push(0, 0, 0, 0); // a loose vertex, as a filled area leaves
    for (const [z, info] of [[0, 2], [40, 3 | 16]]) for (const x of [0, 50, 100]) { add(x, z - 4, x, 0, info); add(x, z + 4, x, 255, info); }
    const q = roadStrips(Int16Array.from(p), Uint8Array.from(a), 1000, 2000); expect(q.length).toBe(2);
    expect(q[0]).toMatchObject({ x: [1000, 1050, 1100], z: [2000, 2000, 2000], s: [0, 50, 100], w: 8, lanes: 2, one: false }); expect(q[1]).toMatchObject({ lanes: 3, one: true }); expect(wayOf(q[1], 0)).toBe(1); expect(wayOf(q[0], 0)).toBe(-1);
  });
});

describe('cars under a view from above', () => {
  const ALL = 9999, grid = () => { const q: Strip[] = []; for (let i = -6; i <= 6; i++) for (let j = -6; j < 6; j++) { q.push(strip([[j * 100, i * 100], [j * 100 + 100, i * 100]])); q.push(strip([[i * 100, j * 100], [i * 100, j * 100 + 100]], { mat: 30 })); } return q; }, TOWN = grid();
  const within = (t: Traffic, x: number, z: number, r: number) => t.cars.filter((c) => Math.hypot(c.x - x, c.z - z) < r);
  const watch = (t: Traffic, seconds: number, volume = 1, each?: () => void) => { for (let i = 0; i < seconds * 30; i++) { t.flow(1 / 30, volume, ALL); each?.(); } };
  it('fill the streets at once, and as a busy road and a quiet one are filled', () => {
    const t = new Traffic(dice()); t.cover({ x: 0, z: 0, r: 500 }, TOWN, 1, ALL); const n = t.cars.length; expect(n).toBeGreaterThan(150); expect(t.cars.filter((c) => c.on.mat === 31).length).toBeGreaterThan(2 * t.cars.filter((c) => c.on.mat === 30).length);
    watch(t, 30); expect(Math.abs(t.cars.length / n - 1)).toBeLessThan(0.25);
  });
  it('stay where they are while the view moves over them, and are there already where it goes', () => {
    const t = new Traffic(dice()); t.cover({ x: -200, z: 0, r: 300 }, TOWN, 1, ALL); watch(t, 2); const was = new Map(t.cars.map((c) => [c, { x: c.x, z: c.z }])), kept = within(t, 0, 0, 90);
    t.cover({ x: 0, z: 0, r: 300 }, TOWN, 1, ALL); for (const c of kept) { expect(t.cars).toContain(c); expect({ x: c.x, z: c.z }).toEqual(was.get(c)); } expect(within(t, 180, 0, 110).length).toBeGreaterThan(5);
    let near = Infinity; for (const a of t.cars) for (const b of t.cars) if (a !== b && a.dx * b.dx + a.dz * b.dz > 0.9) near = Math.min(near, Math.hypot(a.x - b.x, a.z - b.z)); expect(near).toBeGreaterThan(2.5);
  });
  it('neither come nor go in plain sight', () => {
    const t = new Traffic(dice()); t.cover({ x: 0, z: 0, r: 400 }, TOWN, 1, ALL); let seen = new Set(within(t, 0, 0, 300)), known = new Set(t.cars), pops = 0;
    watch(t, 20, 1, () => { const now = new Set(t.cars); for (const c of within(t, 0, 0, 300)) if (!known.has(c)) pops++; for (const c of seen) if (!now.has(c)) pops++; seen = new Set(within(t, 0, 0, 300)); known = now; }); expect(pops).toBe(0);
  });
  it('thin out and fill again with the hour', () => {
    const t = new Traffic(dice()); t.cover({ x: 0, z: 0, r: 500 }, TOWN, 1, ALL); const n = t.cars.length; watch(t, 20, 0.2); expect(t.cars.length).toBeLessThan(n * 0.35); watch(t, 20, 1); expect(t.cars.length).toBeGreaterThan(n * 0.7);
  });
  it('are no more than asked for', () => { const t = new Traffic(dice()); t.cover({ x: 0, z: 0, r: 500 }, TOWN, 1, 60); expect(t.cars.length).toBeGreaterThan(35); expect(t.cars.length).toBeLessThan(85); });
  it('give way to one crossing ahead, and none waits for ever', () => {
    const t = new Traffic(dice()); t.cover({ x: 0, z: 0, r: 500 }, TOWN, 1, ALL); let close = 0, longest = 0; const stood = new Map<object, number>();
    watch(t, 60, 1, () => { for (let i = 0; i < t.cars.length; i++) { const a = t.cars[i], s = a.v < 0.3 ? (stood.get(a) ?? 0) + 1 / 30 : 0; stood.set(a, s); longest = Math.max(longest, s); for (let j = i + 1; j < t.cars.length; j++) { const b = t.cars[j]; if (Math.abs(a.dx * b.dz - a.dz * b.dx) > 0.7 && Math.hypot(a.x - b.x, a.z - b.z) < 2.2) close++; } } });
    expect(close / 1800).toBeLessThan(0.5); expect(longest).toBeLessThan(25);
  });
  it('keep off a median that stands in their lane', () => {
    const q = strip([[0, 0], [200, 0]], { lanes: 3, one: true, w: 12 }), isle = (x: number, z: number) => x > 80 && x < 130 && z < -2.6; findRoom(q, (_, z) => Math.abs(z) < 6, isle);
    const t = new Traffic(dice()); let met = 0, hit = 0; t.cover({ x: 100, z: 0, r: 160 }, [q], 1.1, ALL); watch(t, 60, 1.1, () => { for (const c of t.cars) if (c.here === 1 && c.x > 84 && c.x < 126) { if (c.lane === 0) met++; if (isle(c.x, c.z - 0.5)) hit++; } }); expect(hit).toBe(0); expect(met).toBeGreaterThan(20);
  });
});
