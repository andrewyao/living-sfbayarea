import { fetchBin } from '../site.ts';
/** Fetches and decodes tiles, and the terrain grid, off the main thread. */
import { decodeHeight, decodeTile, halfOf16th } from './codec.ts';
import { readRoads } from './roads.ts';
import { spreadWalls } from './walls.ts';
const post = postMessage as unknown as (m: unknown, t?: Transferable[]) => void;
onmessage = async (e: MessageEvent<{ id: number; url: string; grid?: { gw: number; gh: number }; /** the middle of a ground tile, to read its roads */ mid?: [number, number] }>) => {
  const { id, url, grid, mid } = e.data;
  try {
    const r = await fetchBin(url); if (!r.ok) throw new Error(String(r.status)); const buf = await r.arrayBuffer();
    if (grid) {
      const { gw, gh } = grid, h = decodeHeight(buf, gw, gh), metres = new Float32Array(h.length), tex = new Uint16Array(h.length);
      for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const v = h[j * gw + i]; metres[j * gw + i] = v / 16; tex[(gh - 1 - j) * gw + i] = halfOf16th(v); }
      post({ id, metres, tex }, [metres.buffer, tex.buffer]); return;
    }
    const { head, s } = decodeTile(buf); if (s.info && s.c) spreadWalls(s); const streets = mid && readRoads(s, ...mid); let bytes = 0; const t = Object.values(s).map((a: any) => { bytes += a.byteLength; return a.buffer as ArrayBuffer; }); post({ id, head, s, bytes, streets }, t);
  } catch (err) { post({ id, error: String(err) }); }
};
