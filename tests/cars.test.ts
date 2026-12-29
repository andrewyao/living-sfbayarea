import { describe, expect, it } from 'vitest';
import { along, CLEAR, laneAt, parkCars, SHUT, Traffic, wayOf, type Walker } from '../web/src/live/cars.ts';
import { pavement, roadStrips, type Strip } from '../web/src/engine/tiles.ts';
import { nearestOn, type Line } from '../web/src/engine/path.ts';

const strip = (pts: [number, number][], o: Partial<Strip> = {}): Strip => {
  const s = [0]; for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); const x = pts.map((p) => p[0]), z = pts.map((p) => p[1]);
  return { x, z, s, w: 8, lanes: 2, one: false, link: false, mat: 31, box: [Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z)], ...o };
};
const dice = (seed = 7) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
/** An avenue mapped in two pieces, a one-way street with a middle lane, and a side street across them. */
const ROADS = [strip([[-200, 0], [0, 0]]), strip([[0, 0], [200, 0]]), strip([[-200, 60], [200, 60]], { lanes: 3, one: true, w: 12 }), strip([[50, -150], [50, 150]], { mat: 30 })];
const run = (line: Line, low: boolean, seconds: number, each: (t: Traffic, w: Walker) => void) => { const t = new Traffic(dice()), w: Walker = { x: -40, z: line[0][1], line, low }; t.setRoads(ROADS, line); for (let i = 0; i < seconds * 30; i++) { w.x += 1.4 / 30; t.step(1 / 30, w, 250, 1, 80); each(t, w); } return t; };
const AVENUE: Line = [[-200, 0], [200, 0]], ONE_WAY: Line = [[-200, 60], [200, 60]];

describe('cars round a visitor on a street', () => {
  it('keep to the right, and never drive where the visitor walks', () => {
    let seen = 0;
    for (const line of [AVENUE, ONE_WAY]) run(line, true, 40, (t) => {
      for (const c of t.cars) { const level = Math.abs(c.dx) > 0.9; seen++; if (level) expect(nearestOn(line, c.x, c.z).off).toBeGreaterThan(SHUT); if (level && c.on !== ROADS[2]) expect(c.z * c.dx).toBeGreaterThan(0); if (c.on === ROADS[2]) expect(c.dx).toBeGreaterThan(0.9); }
    });
    expect(seen).toBeGreaterThan(1000);
  });
  it('stay in their lane, but for the room they give the visitor', () => {
    run(ONE_WAY, false, 30, (t) => { for (const c of t.cars) if (c.on === ROADS[0] || c.on === ROADS[3]) expect(Math.abs(c.off - laneAt(c.on, c.lane))).toBeLessThan(0.3); });
  });
  it('go on from one piece of a road to the next without a jump', () => {
    const was = new Map<object, { x: number; z: number; on: Strip }>(); let crossed = 0;
    run(ONE_WAY, false, 60, (t) => { for (const c of t.cars) { const p = was.get(c); if (p) { expect(Math.hypot(c.x - p.x, c.z - p.z)).toBeLessThan(0.6); if (p.on !== c.on) crossed++; } was.set(c, { x: c.x, z: c.z, on: c.on }); } });
    expect(crossed).toBeGreaterThan(2);
  });
  it('do not run into the one in front, or into a visitor in the road', () => {
    run(AVENUE, true, 60, (t, w) => {
      for (const c of t.cars) { expect(Math.hypot(c.x - w.x, c.z - w.z)).toBeGreaterThanOrEqual(CLEAR); for (const o of t.cars) if (o !== c && o.on === c.on && o.lane === c.lane) expect(Math.abs(o.s - c.s)).toBeGreaterThan(4.5); }
    });
  });
  it('take turns where two roads run into one', () => {
    for (let seed = 1; seed < 9; seed++) {
      const fork = [strip([[-200, 20], [0, 0]], { one: true }), strip([[-200, -20], [0, 0]], { one: true }), strip([[0, 0], [250, 0]], { one: true })], t = new Traffic(dice(seed)), line: Line = [[-200, 90], [200, 90]]; t.setRoads(fork, line);
      for (let i = 0; i < 1200; i++) { t.step(1 / 30, { x: 0, z: 90, line, low: false }, 260, 1, 80); for (const c of t.cars) for (const o of t.cars) if (o !== c && o.on === c.on && o.lane === c.lane) expect(Math.abs(o.s - c.s)).toBeGreaterThan(4.5); }
    }
  });
  it('thin out in the small hours, and go when the walk ends', () => {
    const busy = run(AVENUE, false, 1, () => {}), quiet = new Traffic(dice()); quiet.setRoads(ROADS, AVENUE); quiet.step(1 / 30, { x: 0, z: 0, line: AVENUE, low: false }, 250, 0.1, 80);
    expect(quiet.cars.length).toBeLessThan(busy.cars.length / 3); busy.clear(); expect(busy.cars).toEqual([]);
  });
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
  it('are the same ones every time', () => { expect(parkCars(ROADS, 0, 0, 260)).toEqual(parked); });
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
  it('reads the middle, width and lanes of each road, and tells one ribbon from the next', () => {
    const p: number[] = [], a: number[] = [], add = (x: number, z: number, s: number, side: number, info: number) => { p.push(x * 16, 0, z * 16, s * 4); a.push(31, side, 32, info); };
    a.push(27, 128, 0, 0); p.push(0, 0, 0, 0); // a loose vertex, as a filled area leaves
    for (const [z, info] of [[0, 2], [40, 3 | 16]]) for (const x of [0, 50, 100]) { add(x, z - 4, x, 0, info); add(x, z + 4, x, 255, info); }
    const q = roadStrips(Int16Array.from(p), Uint8Array.from(a), 1000, 2000); expect(q.length).toBe(2);
    expect(q[0]).toMatchObject({ x: [1000, 1050, 1100], z: [2000, 2000, 2000], s: [0, 50, 100], w: 8, lanes: 2, one: false }); expect(q[1]).toMatchObject({ lanes: 3, one: true }); expect(wayOf(q[1], 0)).toBe(1); expect(wayOf(q[0], 0)).toBe(-1);
  });
});
