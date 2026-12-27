import { describe, expect, it } from 'vitest';
import { decodeTile } from '../../../web/src/engine/codec.ts';
import { geom } from '../../../web/src/engine/tiles.ts';

/** a tile of byte sections only, packed the way tools/bake/codec.py packs them */
function tile(secs: Record<string, number[]>) {
  const s: Record<string, unknown> = {}, body: number[] = [];
  for (const [k, v] of Object.entries(secs)) { const n = v.length / 4; s[k] = [body.length, v.length, 'u1', 4]; for (let j = 0; j < 4; j++) for (let i = 0; i < n; i++) body.push((v[i * 4 + j] - (i ? v[(i - 1) * 4 + j] : 0)) & 255); }
  let h = JSON.stringify({ s }); h += ' '.repeat(-h.length & 3); const b = new Uint8Array(8 + h.length + body.length), dv = new DataView(b.buffer);
  dv.setUint32(0, 0x4c425432); dv.setUint32(4, h.length, true); b.set(new TextEncoder().encode(h), 8); b.set(body, 8 + h.length); return b.buffer;
}
const build = (s: any) => geom(new Int16Array(8), s.a, new Uint16Array([0, 1, 0]), 100, s.c);

describe('measured roof colour', () => {
  it('reaches the mesh when the tile has it', () => {
    const c = [120, 60, 50, 0, 0, 0, 0, 0], g = build(decodeTile(tile({ a: [1, 2, 3, 0, 1, 2, 3, 0], c })).s);
    expect([...g.getAttribute('roof4').array]).toEqual(c);
  });
  it('is left out for a tile baked without it', () => {
    expect(build(decodeTile(tile({ a: [1, 2, 3, 0, 1, 2, 3, 0] })).s).getAttribute('roof4')).toBeUndefined();
  });
});
