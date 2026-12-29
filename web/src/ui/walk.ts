import type { CameraRig, Street } from '../engine/camera.ts';
import { headingAt, nearestOn, pathLength, pointAt, type Walk } from '../engine/path.ts';
import { h } from './dom.ts';

/** cities/<id>/walks.json, written into the page's script by Vite: the published site has little room for more files. */
declare const __WALKS__: Walk[];
export const WALKS: Walk[] = typeof __WALKS__ === 'undefined' ? [] : __WALKS__;

/** The two heights: metres above the ground, degrees above level, lens, and how much street the heading is taken over. */
const VIEW = { above: { h: 30, pitch: -12, fov: 48, span: 40 }, eye: { h: 1.7, pitch: 4, fov: 62, span: 12 } } as const;
type View = keyof typeof VIEW;
/** An easy walking pace, metres a second. */
export const PACE = 1.4;
const SPEEDS = [1, 5, 15];
const turn = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** "The Ferry Building to Castro Street", or the other way. */
export const route = (w: Walk, way = 1) => { const t = way > 0 ? `${w.from} to ${w.to}` : `${w.to} to ${w.from}`; return t[0].toUpperCase() + t.slice(1); };

/** The walk whose street passes within 30 m of a spot. By distance, not name: other cities on the map have a Market Street too. */
export function walkNear(x: number, z: number, walks = WALKS): { walk: Walk; s: number } | null {
  let best: { walk: Walk; s: number } | null = null, off = 30;
  for (const walk of walks) { const n = nearestOn(walk.line, x, z); if (n.off <= off) { off = n.off; best = { walk, s: n.s }; } }
  return best;
}

/** A guided walk along one street, above the roofs of its cars or at eye level. */
export class StreetWalk {
  walk: Walk | null = null; s = 0; view: View = 'eye'; playing = false; speed = 5; private length = 0; private way: 1 | -1 = 1; private yaw = 0; private look = { yaw: 0, pitch: 0 };
  private at: Street = { x: 0, z: 0, h: 0, yaw: 0, pitch: 0, fov: 0 }; private card: HTMLElement | null = null; private slider: HTMLInputElement | null = null; private far: HTMLElement | null = null;
  constructor(private rig: CameraRig, private height: (x: number, z: number) => number, private root: HTMLElement) {}

  start(walk: Walk, s = 0) {
    this.rig.leaveStreet(); // ends a walk already under way, which would otherwise take this one with it
    this.walk = walk; this.length = pathLength(walk.line); this.s = clamp(s, 0, this.length); this.view = 'eye'; this.way = 1; this.look = { yaw: 0, pitch: 0 }; this.playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const v = VIEW[this.view]; this.yaw = headingAt(walk.line, this.s, v.span); this.at = { ...pointAt(walk.line, this.s), h: v.h, yaw: this.yaw, pitch: v.pitch, fov: v.fov };
    this.rig.enterStreet(this.at, {
      look: (dx, dy) => { this.look.yaw -= dx * 0.2; this.look.pitch = clamp(this.look.pitch + dy * 0.15, -50, 50); },
      step: (m) => { this.s = clamp(this.s + m * this.way, 0, this.length); this.pause(); },
      ended: () => this.close(),
    });
    document.body.classList.add('walking'); this.render();
  }
  /** Leave the street for the usual view of the same spot. */
  end() { if (this.walk) this.rig.flyTo({ x: this.at.x, z: this.at.z, dist: 520, tilt: 45, az: this.yaw }, 1.5); }
  private close() { this.walk = null; this.playing = false; this.card?.remove(); this.card = null; document.body.classList.remove('walking'); }
  private pause() { if (this.playing) { this.playing = false; this.render(); } }
  private get atEnd() { return this.way > 0 ? this.s >= this.length : this.s <= 0; }

  tick(dt: number) {
    const w = this.walk; if (!w) return;
    if (this.playing) { this.s = clamp(this.s + this.way * this.speed * PACE * dt, 0, this.length); if (this.atEnd) this.pause(); }
    const v = VIEW[this.view], k = 1 - Math.exp(-dt * 3), a = this.at, p = pointAt(w.line, this.s);
    this.yaw += turn(this.yaw, headingAt(w.line, this.s, v.span) + (this.way < 0 ? 180 : 0)) * k;
    // at eye level the view tips with the hill, or a climb would fill it with road
    const r = (this.yaw * Math.PI) / 180, e = this.height(p.x + Math.sin(r) * 15, p.z - Math.cos(r) * 15) - this.height(p.x - Math.sin(r) * 15, p.z + Math.cos(r) * 15), hill = this.view === 'eye' ? (Math.atan2(e, 30) * 180) / Math.PI : 0;
    a.x = p.x; a.z = p.z; a.h += (v.h - a.h) * k; a.fov += (v.fov - a.fov) * k; a.yaw = this.yaw + this.look.yaw; a.pitch += (clamp(v.pitch + hill + this.look.pitch, -80, 80) - a.pitch) * (1 - Math.exp(-dt * 10));
    if (this.slider && document.activeElement !== this.slider) this.slider.value = String(Math.round(this.s)); if (this.far) { const t = this.where(); if (this.far.textContent !== t) this.far.textContent = t; }
  }
  private where() { return `${(this.s / 1609.34).toFixed(1)} of ${(this.length / 1609.34).toFixed(1)} miles`; }

  private render() {
    const w = this.walk; if (!w) return; const held = this.card?.contains(document.activeElement) ? document.activeElement?.getAttribute('data-k') : null; this.card?.remove();
    const btn = (key: string, label: string, on: boolean | null, fn: () => void, cls = '') => h('button', { class: cls + (on ? ' on' : ''), 'data-k': key, 'aria-pressed': on == null ? null : String(on), onclick: () => { fn(); this.render(); } }, label);
    this.far = h('span', {}, this.where());
    this.slider = h('input', { type: 'range', min: '0', max: String(Math.round(this.length)), step: '1', 'data-k': 'at', 'aria-label': `Place along ${w.name}`, oninput: (e: Event) => { this.s = +(e.target as HTMLInputElement).value; } }); this.slider.value = String(Math.round(this.s));
    this.card = h('section', { class: 'card walk', 'aria-label': 'Street walk' },
      h('div', { class: 'wk-top' }, h('h2', {}, w.name), this.far), h('p', { class: 'quiet' }, route(w, this.way)), this.slider,
      h('div', { class: 'acts' },
        btn('play', this.playing ? 'Pause' : 'Walk', null, () => { if (!this.playing && this.atEnd) this.way = this.way > 0 ? -1 : 1; this.playing = !this.playing; }, 'pri'),
        h('span', { class: 'wk-set', role: 'group', 'aria-label': 'Height' }, btn('above', 'Above', this.view === 'above', () => { this.view = 'above'; }), btn('eye', 'Eye level', this.view === 'eye', () => { this.view = 'eye'; })),
        h('span', { class: 'wk-set', role: 'group', 'aria-label': 'Speed' }, ...SPEEDS.map((x) => btn('x' + x, `${x}×`, this.speed === x, () => { this.speed = x; }))),
        btn('turn', 'Turn around', null, () => { this.way = this.way > 0 ? -1 : 1; this.look = { yaw: 0, pitch: 0 }; }), h('button', { class: 'wk-end', onclick: () => this.end() }, 'End walk')));
    this.root.append(this.card); if (held) (this.card.querySelector(`[data-k="${held}"]`) as HTMLElement | null)?.focus();
  }
}
