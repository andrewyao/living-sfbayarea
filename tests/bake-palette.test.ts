import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { PAL } from '../web/src/engine/ground.ts';

it('numbers ground materials as the bake does', () => {
  const list = /^MAT = .*enumerate\(\[(.*)\]\)\}$/m.exec(readFileSync('tools/bake/bake.py', 'utf8'))![1];
  expect(PAL.map(([name]) => name)).toEqual(list.split(',').map((s) => s.trim().slice(1, -1)));
});
