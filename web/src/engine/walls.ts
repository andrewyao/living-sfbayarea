import type { Sections } from './codec.ts';

/**
 * Give every marked wall of a near building tile its own corners, each knowing how far along the wall it is, so the
 * shader can place doors and windows. tools/bake/facade.py ends both triangles of a wall on its upper corner and leaves
 * a code in the fourth byte of that corner's roof colour: 128 when it faces the street, plus its width in half metres
 * (127 for longer); 1 on the peak of the triangle at the end of a pitched roof, with 128 when there is room for a window.
 *
 * Adds section `w`, four numbers a vertex: sixteenths of a metre along, a number of the wall's own, the height of its top
 * in eighths of a metre, and the code. Corners that two walls share are doubled, the copies added at the end.
 */
export function spreadWalls(s: Sections): void {
  const p: Int16Array = s.p, c: Uint8Array = s.c, i: Uint16Array | Uint32Array = s.i, n = p.length / 4, tris = i.length / 3;
  const code = (t: number) => c[i[t * 3 + 2] * 4 + 3], last = (t: number) => i[t * 3 + 2]; let any = false; for (let v = 3; v < c.length && !any; v += 4) any = c[v] > 0; if (!any) return;
  // who has each corner: 0 nobody, -1 a surface without a code, else the wall's number
  const owner = new Int32Array(n); for (let t = 0; t < tris; t++) if (!code(t)) for (let k = 0; k < 3; k++) owner[i[t * 3 + k]] = -1;
  const from: number[] = [], wall: number[] = [], w0 = new Int16Array(n * 4), out = new Uint32Array(i); let number = 0;
  for (let t = 0; t < tris; t++) {
    const k = code(t); if (!k) continue; const top = last(t), px = p[top * 4], pz = p[top * 4 + 2], two = (k & 127) > 1 && t + 1 < tris && last(t + 1) === top, m = t * 3, end = m + (two ? 6 : 3); number++;
    // upright when one of its other corners is straight below the marked one; the lip of a parapet is not
    let upright = (k & 127) === 1, ax = 0, az = 0, far = 0;
    for (let j = m; j < end; j++) { const v = i[j], dx = p[v * 4] - px, dz = p[v * 4 + 2] - pz, d = dx * dx + dz * dz; if (v !== top && d === 0) upright = true; if (d > far) { far = d; ax = dx; az = dz; } }
    const L = Math.sqrt(far) || 1, copies = new Map<number, number>();
    for (let j = m; j < end; j++) {
      const v = i[j], at = [upright ? Math.max(-32767, Math.min(32767, Math.round(((p[v * 4] - px) * ax + (p[v * 4 + 2] - pz) * az) / L))) : 0, number % 251, p[top * 4 + 3], k];
      if (owner[v] === 0 || owner[v] === number) { owner[v] = number; w0.set(at, v * 4); continue; }
      let q = copies.get(v); if (q === undefined) { q = n + from.length; copies.set(v, q); from.push(v); wall.push(...at); } out[j] = q;
    }
    if (two) t++;
  }
  const N = n + from.length, grow = <T extends Int16Array | Uint8Array>(a: T): T => { const b = new (a.constructor as any)(N * 4) as T; b.set(a as any); from.forEach((v, k) => { for (let j = 0; j < 4; j++) b[(n + k) * 4 + j] = a[v * 4 + j]; }); return b; };
  s.p = grow(p); s.a = grow(s.a); s.c = grow(c); s.w = new Int16Array(N * 4); s.w.set(w0); s.w.set(wall, n * 4); s.i = N < 65536 ? Uint16Array.from(out) : out;
}
