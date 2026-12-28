import { describe, expect, it } from 'vitest';
import { squareAt } from '../web/src/engine/photo.ts';

describe('photo squares', () => {
  it('finds the square under a point, named by its south-west corner and placed by its north-west one', () => {
    expect(squareAt(-4316, -277, 4)).toEqual({ key: '-2_0', x: -8000, z: -4000, size: 4000 });
    expect(squareAt(100, 300, 16)).toEqual({ key: '0_-1', x: 0, z: 0, size: 16000 });
  });
  it('puts each kilometre tile inside one square of either kind', () => {
    for (const km of [4, 16]) for (const c of [-15500, -500, 500, 3500]) { const s = squareAt(c, c, km); expect(c - 500 >= s.x && c + 500 <= s.x + s.size && c - 500 >= s.z && c + 500 <= s.z + s.size).toBe(true); }
  });
});
