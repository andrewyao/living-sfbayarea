import { fetchBin, rooted } from '../site.ts';
import * as THREE from 'three';
import { COMMON_FRAG, COMMON_VERT, U } from '../engine/env.ts';
import { hasProduct } from '../../../shared/city.ts';
import type { BuildingRecord } from './records.ts';

/**
 * The city to come: buildings that are approved or rising but not yet in the city's own model. A city may bake them as
 * /city/future/meta.json (the list) and /city/future/mesh.bin (one mesh for all of them, see the city's bake for the
 * layout). They are drawn plain, lit like everything else, with floor lines, so they read as proposals and not as built.
 * A city may also list proposed buildings (state 2), drawn pale and see-through and shown only when asked for, and bake
 * /city/future/projects.json, a list of its planned buildings and works to browse.
 */
export interface FutureModel { /** name */ n: string; /** 0 approved, 1 under construction, 2 proposed */ s: number; /** box: x0, z0, x1, z1, base, top */ b: [number, number, number, number, number, number]; /** development project, as on a building's record */ p: NonNullable<BuildingRecord['d']>; /** how the shape and height are known */ note?: string; /** where the shape comes from */ g?: string; id?: string }
/** One entry of the list: a building (its model has the same id) or a work, drawn as an overlay layer when it has a place. */
export interface FutureItem { id: string; t: 'building' | 'work'; name: string; state: 'construction' | 'approved' | 'proposed' | 'planned' | 'study'; x?: number; z?: number; span?: number; link?: string | null; checked?: string | null;
  /** buildings */ height?: number | null; heightFrom?: string; shape?: string;
  /** works */ kind?: string; summary?: string; routes?: string[]; timing?: string | null; opens?: string | null; layer?: string | null; precision?: string | null }
export interface FutureList { built: string; checked: string | null; preview?: boolean; items: FutureItem[] }
interface Meta { v: string; credit?: string; models: FutureModel[] }

/** What a building's state is called on its card. */
export const stateLabel = (s: number) => (s === 1 ? 'Under construction' : s === 2 ? 'Proposed' : 'Approved, not yet built');

const VERT = COMMON_VERT + /* glsl */ `
attribute float st; varying vec3 vW; varying float vS;
void main(){ vW=position; vS=st; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`;
const FRAG = COMMON_FRAG + /* glsl */ `
uniform float uProp; varying vec3 vW; varying float vS;
void main(){
  if(vS>1.5&&uProp<.5) discard;
  vec3 N=normalize(cross(dFdx(vW),dFdy(vW))); if(dot(N,cameraPosition-vW)<0.) N=-N;
  vec3 alb=vS<1.5?mix(vec3(.42,.60,.88),vec3(.88,.62,.34),vS):vec3(.72,.66,.86);
  // proposed: a see-through weave, so it never reads as solid
  if(vS>1.5&&mod(floor(gl_FragCoord.x)+floor(gl_FragCoord.y),2.)<.5) discard;
  // a line at every floor on the walls, none on roofs
  float wall=1.-smoothstep(.6,.9,abs(N.y)), line=smoothstep(.42,.5,abs(fract(vW.y/3.6)-.5));
  alb*=1.-.22*wall*line;
  gl_FragColor=vec4(fog(lit(alb,N,vW,1.),vW,cameraPosition),1.);
}`;

export class Future {
  on = false; proposedOn = false; models: FutureModel[] = []; items: FutureItem[] = []; list: FutureList | null = null; credit = ''; private meta: Meta | null = null; private mesh: THREE.Mesh | null = null; private loading: Promise<void> | null = null;
  private uProp = { value: 0 };
  constructor(private scene: THREE.Scene) {}

  /** Learn whether this city has any. */
  async load() {
    if (!hasProduct('future')) return false;
    try { const r = await fetch(rooted('/city/future/meta.json'), { priority: 'low' }); if (r.ok) { this.meta = (await r.json()) as Meta; this.models = this.meta.models; this.credit = this.meta.credit ?? ''; } } catch { /* a city without them */ }
    try { const r = await fetch(rooted('/city/future/projects.json'), { priority: 'low' }); if (r.ok) { this.list = (await r.json()) as FutureList; this.items = this.list.items ?? []; } } catch { /* a city without a list */ }
    return this.models.length > 0;
  }

  async show(on: boolean) {
    this.on = on && this.models.length > 0; if (this.on && !this.mesh) await (this.loading ??= this.build());
    if (this.mesh) this.mesh.visible = this.on;
  }
  /** Proposed buildings are drawn, and can be clicked, only while this is on. */
  setProposed(on: boolean) { this.proposedOn = on; this.uProp.value = on ? 1 : 0; }

  private async build() {
    try {
      const b = await (await fetchBin(`/city/future/mesh.bin?v=${this.meta!.v}`)).arrayBuffer(), dv = new DataView(b);
      if (dv.getUint32(0, true) !== 0x3246424c) throw new Error('not a future mesh');          // "LBF2"
      const nv = dv.getUint32(4, true), ni = dv.getUint32(8, true), g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(b, 12, nv * 3), 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(b, 12 + nv * 12, ni), 1));
      // A float for each vertex, though a byte would hold it: a lone byte per vertex is a layout some graphics layers
      // convert again on every frame, and that once cost more than drawing the whole rest of the city.
      g.setAttribute('st', new THREE.BufferAttribute(new Float32Array(b, 12 + nv * 12 + ni * 4, nv), 1));
      this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...U, uProp: this.uProp }, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide })); this.mesh.frustumCulled = false; this.mesh.visible = this.on; this.scene.add(this.mesh);
    } catch { this.on = false; }
  }

  /** The model a ray meets first, by its box, and how far along the ray. Hidden proposed buildings are not there to meet. */
  pick(ray: THREE.Ray): { m: FutureModel; dist: number } | null {
    if (!this.on) return null; let best: FutureModel | null = null, bt = Infinity; const o = ray.origin, d = ray.direction;
    for (const m of this.models) {
      if (m.s === 2 && !this.proposedOn) continue;
      const [x0, z0, x1, z1, y0, y1] = m.b; let lo = 0, hi = bt;
      for (const [a0, a1, oo, dd] of [[x0, x1, o.x, d.x], [y0, y1, o.y, d.y], [z0, z1, o.z, d.z]]) { const a = (a0 - oo) / dd, c = (a1 - oo) / dd; lo = Math.max(lo, Math.min(a, c)); hi = Math.min(hi, Math.max(a, c)); }
      if (lo <= hi && lo < bt) { bt = lo; best = m; }
    }
    return best ? { m: best, dist: bt } : null;
  }
}
