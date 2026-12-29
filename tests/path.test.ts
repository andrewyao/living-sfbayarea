import { describe, expect, it } from 'vitest';
import { headingAt, nearestOn, pathLength, pointAt, type Line } from '../web/src/engine/path.ts';

// 100 m east, then 50 m north (z points south)
const L: Line = [[0, 0], [100, 0], [100, -50]];

describe('a path along a street', () => {
  it('measures and places a point, held at both ends', () => {
    expect(pathLength(L)).toBe(150);
    expect(pointAt(L, 30)).toEqual({ x: 30, z: 0 });
    expect(pointAt(L, 125)).toEqual({ x: 100, z: -25 });
    expect(pointAt(L, -5)).toEqual({ x: 0, z: 0 });
    expect(pointAt(L, 999)).toEqual({ x: 100, z: -50 });
  });
  it('gives the compass bearing, eased through a corner and steady at the ends', () => {
    expect(headingAt(L, 50, 20)).toBeCloseTo(90);
    expect(headingAt(L, 100, 20)).toBeCloseTo(45);
    expect(headingAt(L, 0, 20)).toBeCloseTo(90);
    expect(headingAt(L, 150, 20)).toBeCloseTo(0);
    expect(headingAt([...L].reverse(), 0, 20)).toBeCloseTo(180);
  });
  it('finds the nearest spot on the street', () => {
    expect(nearestOn(L, 40, 7)).toEqual({ s: 40, off: 7 });
    expect(nearestOn(L, 110, -20)).toEqual({ s: 120, off: 10 });
  });
});
