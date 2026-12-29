/** A street to walk along: points on the ground, x east and z south in metres. */
export type Line = [x: number, z: number][];
export interface Walk { id: string; name: string; from: string; to: string; line: Line }

const gap = (a: [number, number], b: [number, number]) => Math.hypot(b[0] - a[0], b[1] - a[1]);

export function pathLength(line: Line): number { let n = 0; for (let i = 1; i < line.length; i++) n += gap(line[i - 1], line[i]); return n; }

/** The point s metres along, held at the ends. */
export function pointAt(line: Line, s: number): { x: number; z: number } {
  let left = Math.max(0, s);
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], d = gap(a, b);
    if (left <= d && d > 0) return { x: a[0] + ((b[0] - a[0]) * left) / d, z: a[1] + ((b[1] - a[1]) * left) / d };
    left -= d;
  }
  const [x, z] = line[line.length - 1]; return { x, z };
}

/** Compass bearing of the street s metres along, taken over `span` metres so a hairpin turns the view gently. */
export function headingAt(line: Line, s: number, span: number): number {
  const L = pathLength(line), m = Math.min(Math.max(s, span / 2), Math.max(span / 2, L - span / 2)), a = pointAt(line, m - span / 2), b = pointAt(line, m + span / 2);
  return ((Math.atan2(b.x - a.x, -(b.z - a.z)) * 180) / Math.PI + 360) % 360;
}

/** How far along the nearest spot on the street is, and how far off it the point lies. */
export function nearestOn(line: Line, x: number, z: number): { s: number; off: number } {
  let s = 0, best = { s: 0, off: Infinity };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], d = gap(a, b), t = d ? Math.min(1, Math.max(0, ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / (d * d))) : 0;
    const off = Math.hypot(x - a[0] - (b[0] - a[0]) * t, z - a[1] - (b[1] - a[1]) * t);
    if (off < best.off) best = { s: s + d * t, off };
    s += d;
  }
  return best;
}
