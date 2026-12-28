import * as THREE from 'three';
import { hasProduct } from '../../../shared/city.ts';
import { rooted } from '../site.ts';

/** Kilometres along a side of each kind of image (tools/bake/photo.py). */
const SIDE = { near: 4, far: 16 } as const;
type Kind = keyof typeof SIDE | 'all';
/** How many of each stay on the GPU, about 21 MB apiece, and how far away each is worth having, in metres. Past that, one image of the whole map serves. */
const KEEP = { near: 10, far: 8, all: 1 }, REACH = { near: 8000, far: 40000 };
interface Square { kind: Kind; key: string; x: number; z: number; size: number; tex: THREE.Texture | null; busy: boolean; since: number; used: number; retry: number }

export const photoUniforms = () => ({ uPhoto: { value: null }, uPhotoBox: { value: new THREE.Vector3() }, uPhotoOn: { value: 0 } });
/** The photograph's colour at a point, and how much of it to use. Its own shadows are lifted and lose their blue, since the sun here casts them again. */
export const PHOTO_FRAG = /* glsl */ `uniform sampler2D uPhoto; uniform vec3 uPhotoBox; uniform float uPhotoOn;
vec4 photoAt(vec2 xz){ vec4 ph=texture(uPhoto,(xz-uPhotoBox.xy)*uPhotoBox.z); float lm=dot(ph.rgb,vec3(.3,.59,.11)), dk=1.-smoothstep(0.,.14,lm); vec3 c=ph.rgb; c.b=min(c.b,mix(1.,max(c.g,c.r)*.85,min(1.,dk*2.5)));
  c=mix(c,lm*vec3(1.,1.02,.82),dk*.5); return vec4(c*(1.+1.4*dk)+.012*dk*vec3(1.,1.,.8),uPhotoOn*step(.5,ph.a)); }`;

/** The square of side `km` holding a point of the map: its name, and its north-west corner. x is east and z is south, in metres. */
export function squareAt(x: number, z: number, km: number) {
  const s = km * 1000, i = Math.floor(x / s), j = Math.floor(-z / s);
  return { key: `${i}_${j}`, x: i * s, z: 0 - (j + 1) * s, size: s };
}

/** Aerial photographs over the ground: which are loaded, and which one a tile is drawn with. Nothing is fetched while it is off. */
export class Photo {
  on = false; busy = 0;
  private v = ''; private whole: Square | null = null; private have: Record<keyof typeof SIDE, Set<string>> = { near: new Set(), far: new Set() }; private listed: Promise<void> | null = null;
  private squares = new Map<string, Square>(); private frame = 0;

  set(on: boolean) {
    this.on = on && hasProduct('photo'); if (!this.on) { for (const s of this.squares.values()) this.drop(s); this.squares.clear(); return; }
    if (this.whole) this.squares.set('all', this.whole);
    this.listed ??= fetch(rooted('/city/photo/meta.json'), { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then((m: { v: string; near: [number, number][]; far: [number, number][]; all: [number, number, number] }) => {
        this.v = m.v; const [x, y, km] = m.all; this.whole = { kind: 'all', key: '', x: x * 1000, z: -(y + km) * 1000, size: km * 1000, tex: null, busy: false, since: 0, used: 0, retry: 0 }; if (this.on) this.squares.set('all', this.whole);
        for (const k of ['near', 'far'] as const) this.have[k] = new Set(m[k].map(([x, y]) => `${x}_${y}`)); })
      .catch(() => { this.listed = null; });
  }
  private drop(s: Square) { s.tex?.dispose(); (s.tex?.image as ImageBitmap | undefined)?.close?.(); s.tex = null; }

  /** Fetch what this view needs, nearest first, and let go of what it no longer does. `quality` under 0.7 takes half-size images. */
  update(cam: THREE.Vector3, frustum: THREE.Frustum, quality: number) {
    if (!this.on) return; this.frame++; const wanted: [number, Square][] = this.whole ? [[-1, this.whole]] : [], sph = new THREE.Sphere();
    for (const kind of ['far', 'near'] as const) for (const key of this.have[kind]) {
      const [i, j] = key.split('_').map(Number), size = SIDE[kind] * 1000, x = i * size, z = -(j + 1) * size;
      const d = Math.hypot(Math.max(x - cam.x, 0, cam.x - x - size), cam.y, Math.max(z - cam.z, 0, cam.z - z - size)); if (d > REACH[kind]) continue;
      sph.center.set(x + size / 2, 0, z + size / 2); sph.radius = size * 0.75; if (!frustum.intersectsSphere(sph)) continue;
      let s = this.squares.get(kind + key); if (!s) this.squares.set(kind + key, (s = { kind, key, x, z, size, tex: null, busy: false, since: 0, used: 0, retry: 0 }));
      wanted.push([d + (kind === 'far' ? 0 : 1), s]);
    }
    wanted.sort((a, b) => a[0] - b[0]); const n = { near: 0, far: 0, all: 0 }; this.busy = 0;
    for (const [, s] of wanted) {
      if (n[s.kind]++ >= KEEP[s.kind]) continue; s.used = this.frame;
      if (!s.tex) { this.busy++; if (!s.busy && performance.now() > s.retry && [...this.squares.values()].filter((q) => q.busy).length < 3) void this.load(s, quality); }
    }
    for (const kind of ['near', 'far'] as const) {
      const spare = [...this.squares.values()].filter((s) => s.kind === kind && s.tex).sort((a, b) => b.used - a.used).slice(KEEP[kind]);
      for (const s of spare) { this.drop(s); this.squares.delete(s.kind + s.key); }
    }
  }
  private async load(s: Square, quality: number) {
    s.busy = true;
    try {
      const r = await fetch(rooted(`/city/photo/${s.kind === 'all' ? 'all' : `${s.kind}/${s.key}`}.webp?v=${this.v}`)); if (!r.ok) throw new Error(String(r.status));
      const img = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...(quality < 0.7 ? { resizeWidth: 1000, resizeHeight: 1000, resizeQuality: 'high' as const } : {}) });
      if (!this.on || this.squares.get(s.kind + s.key) !== s) { img.close(); return; }
      const t = new THREE.Texture(img as any); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true;
      s.tex = t; s.since = performance.now();
    } catch { s.retry = performance.now() + 5000; } finally { s.busy = false; }
  }

  /** Point a ground or building material at the best image loaded for a tile centred on (cx, cz), fading the first one in. */
  bind(u: Record<string, THREE.IUniform>, cx: number, cz: number) {
    const at = (name: string) => { const s = this.on ? this.squares.get(name) : undefined; return s?.tex ? s : null; };
    const near = at('near' + squareAt(cx, cz, 4).key), far = at('far' + squareAt(cx, cz, 16).key), all = at('all'), s = near ?? far ?? all; if (!s) { u.uPhotoOn.value = 0; u.uPhoto.value = null; return; }
    u.uPhoto.value = s.tex; u.uPhotoBox.value.set(s.x, s.z, 1 / s.size); u.uPhotoOn.value = Math.min(1, (performance.now() - Math.min(near?.since ?? Infinity, far?.since ?? Infinity, all?.since ?? Infinity)) / 500);
  }
}
