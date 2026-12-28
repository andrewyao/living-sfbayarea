import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Future, FUTURE_STATE, standsBy, vertexYears, type FutureModel } from '../web/src/live/future.ts';

vi.mock('../shared/city.ts', async (get) => ({ ...(await get<object>()), hasProduct: () => true }));
const model = (n: string, x: number, more: Partial<FutureModel> = {}): FutureModel => ({ n, s: 0, b: [x, -5, x + 10, 5, 0, 30], p: [n, '', null, 10, null, null], ...more });
const load = async (meta: object) => { vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => meta })); const f = new Future(new THREE.Scene()); await f.load(); f.on = true; return f; };
const ray = new THREE.Ray(new THREE.Vector3(-100, 10, 0), new THREE.Vector3(1, 0, 0));

describe('the city to come', () => {
  it('brings a model in at its year', () => {
    expect([2027, 2028, 2029, null].map((y) => standsBy({ y: 2028 }, y))).toEqual([false, true, true, true]);
    expect(standsBy({}, 2026)).toBe(true);
  });
  it('gives every vertex the year of its model, and none where a city has none', () => {
    const ix = new Uint32Array([0, 1, 2, 3, 4, 5]);
    expect([...vertexYears([{ y: 2028, i: [0, 3] }, { y: 2031, i: [3, 3] }], ix, 6)]).toEqual([2028, 2028, 2028, 2031, 2031, 2031]);
    expect([...vertexYears([{ i: [0, 6] }], ix, 6)]).toEqual([0, 0, 0, 0, 0, 0]);
  });
  it('does not pick a building that is still hidden', async () => {
    const f = await load({ v: '1', from: 2026, models: [model('late', 0, { y: 2035 }), model('soon', 50, { y: 2028 })] });
    expect(f.span).toEqual({ from: 2026, to: 2035 });
    f.until = 2028; expect(f.pick(ray)?.m.n).toBe('soon');
    f.until = 2035; expect(f.pick(ray)?.m.n).toBe('late');
    f.until = 2026; expect(f.pick(ray)).toBeNull();
  });
  it('shows every model of a city that gives no years', async () => {
    const f = await load({ v: '1', models: [model('a', 0), model('b', 50, { s: 1 })] });
    expect(f.span).toBeNull(); expect(f.plans).toEqual([]); expect(f.standing).toHaveLength(2); expect(f.pick(ray)?.m.n).toBe('a');
  });
  it('names proposed projects apart from approved ones', () => { expect(FUTURE_STATE[2]).toBe('Proposed'); expect(new Set(FUTURE_STATE).size).toBe(3); expect(readFileSync('web/src/main.ts', 'utf8')).toContain('FUTURE_STATE[f.m.s]'); });
});
