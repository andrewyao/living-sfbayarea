import { describe, expect, it } from 'vitest';
import { CITY } from '../../../shared/city.ts';
import { LAYERS } from '../../../web/src/live/layers.ts';

describe('planes', () => {
  it('offers the Aircraft layer for this city', () => {
    expect(CITY.text?.omitLayers ?? []).not.toContain('air');
    expect(LAYERS.some((l) => l.id === 'air')).toBe(true);
  });
});
