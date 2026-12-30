import { describe, expect, it } from 'vitest';
import { cadence, hear, levels, StreetSound, type Heard, type Scene } from '../web/src/live/street-sound.ts';

const scene = (o: Partial<Scene> = {}): Scene => ({ x: 0, z: 0, yaw: 0, up: 1.7, pace: 0, cars: [], rain: 0, wet: 0, wind: 0.2, night: 0, traffic: 0.5, ...o });
/** Facing north (-z), so east is to the right. */
const car = (o: Partial<Heard> = {}): Heard => ({ x: 6, z: 0, dx: 0, dz: -1, v: 8, kind: 'sedan', ...o });

describe('the sound of a street', () => {
  it('puts a car on the side it is on, whichever way the visitor faces', () => { expect(hear(car(), scene()).pan).toBeGreaterThan(0.5); expect(hear(car({ x: -6 }), scene()).pan).toBeLessThan(-0.5); expect(hear(car(), scene({ yaw: 180 })).pan).toBeLessThan(-0.5); });
  it('fades with distance and is silent far off or standing still', () => { const g = (o: Partial<Heard>) => hear(car(o), scene()).gain; expect(g({ x: 4 })).toBeGreaterThan(g({ x: 20 })); expect(g({ x: 20 })).toBeGreaterThan(0); expect(g({ x: 90 })).toBe(0); expect(g({ v: 0 })).toBe(0); });
  it('is higher coming than going', () => { expect(hear(car({ x: 0, z: -30, dz: 1 }), scene()).bend).toBeGreaterThan(1); expect(hear(car({ x: 0, z: 30, dz: 1 }), scene()).bend).toBeLessThan(1); });
  it('has rain only in the rain, and birds only on a dry day', () => { expect(levels(scene()).rain).toBe(0); expect(levels(scene({ rain: 0.5 })).rain).toBeGreaterThan(0.05); expect(levels(scene()).birds).toBeGreaterThan(0); expect(levels(scene({ night: 1 })).birds + levels(scene({ rain: 1 })).birds).toBe(0); });
  it('has footsteps at a walking pace, and none standing still or carried along at speed', () => { expect(cadence(0)).toBe(0); expect(cadence(1.4)).toBeCloseTo(1.89, 1); expect(cadence(7)).toBe(2.5); expect(cadence(21)).toBe(0); });
  it('does without where a browser has no audio, and remembers the choice', () => { const kept: boolean[] = [], s = new StreetSound(false, (on) => kept.push(on)); s.set(true); s.update(0.1, scene()); s.set(false); expect(kept).toEqual([true, false]); });
});
