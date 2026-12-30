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
/** Metres right of the middle where the lanes are not known yet. Then the metres kept behind a car when both stand, and the share of the rest closed in a second. */
const ASIDE = 1.7, BEHIND = 5, CLOSE = 0.8;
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

  /** What the walk sounds like, where there is sound. */ sound: { on: boolean; set(on: boolean): void; wake(): void } | null = null;
  /** What the street tells the walk: where the lane of someone driving that way is, right of the line, and the room ahead of them. */ road: { lane(line: Walk['line'], s: number, way: 1 | -1): number | null; room(x: number, z: number, dx: number, dz: number, back?: boolean): number } | null = null;
  private aside: number | null = null; private v = 0; /** just set down the other way: whoever was in that place makes room */ turned = false;
  /** Metres a second along the street, 0 standing still. */ get pace() { return this.walk && this.playing ? this.v : 0; }
  /** The way the visitor goes, whichever way they look, and how fast they mean to. */ get going() { const w = this.walk, r = w ? (headingAt(w.line, this.s, VIEW.eye.span) * Math.PI) / 180 : 0; return { dx: Math.sin(r) * this.way, dz: -Math.cos(r) * this.way, v: w && this.playing ? this.speed * PACE : 0 }; }
  /** Where the visitor is: in the right-hand lane, as a driver would be, or over it. */
  private spot(k: number) {
    const w = this.walk!, p = pointAt(w.line, this.s), r = (headingAt(w.line, this.s, VIEW.eye.span) * Math.PI) / 180, want = (this.road?.lane(w.line, this.s, this.way) ?? ASIDE) * this.way;
    this.aside = this.aside == null ? want : this.aside + (want - this.aside) * k; return { x: p.x + Math.cos(r) * this.aside, z: p.z + Math.sin(r) * this.aside };
  }
  start(walk: Walk, s = 0) {
    this.sound?.wake(); // while the click that began the walk still counts
    this.rig.leaveStreet(); // ends a walk already under way, which would otherwise take this one with it
    this.walk = walk; this.length = pathLength(walk.line); this.s = clamp(s, 0, this.length); this.view = 'eye'; this.way = 1; this.look = { yaw: 0, pitch: 0 }; this.playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    const v = VIEW[this.view]; this.yaw = headingAt(walk.line, this.s, v.span); this.aside = null; this.v = 0; this.at = { ...this.spot(1), h: v.h, yaw: this.yaw, pitch: v.pitch, fov: v.fov };
    this.rig.enterStreet(this.at, {
      look: (dx, dy) => { this.look.yaw -= dx * 0.2; this.look.pitch = clamp(this.look.pitch + dy * 0.15, -50, 50); },
      step: (m) => { const { dx, dz } = this.going, n = Math.sign(m), free = this.view === 'eye' && this.road ? this.road.room(this.at.x, this.at.z, dx * n, dz * n, n < 0) - 3 : Infinity; this.s = clamp(this.s + n * clamp(Math.abs(m), 0, Math.max(0, free)) * this.way, 0, this.length); this.pause(); },
      ended: () => this.close(),
    });
    document.body.classList.add('walking'); this.render();
  }
  /** Leave the street for the usual view of the same spot. */
  end() { if (this.walk) this.rig.flyTo({ x: this.at.x, z: this.at.z, dist: 520, tilt: 45, az: this.yaw }, 1.5); }
  private close() { this.walk = null; this.playing = false; this.card?.remove(); this.card = null; document.body.classList.remove('walking'); }
  /** Go the other way. The lanes that way may lie across the traffic, or past a median, so at eye level the visitor is set down in one and not slid over to it. */
  private reverse() {
    this.way = this.way > 0 ? -1 : 1; this.look = { yaw: 0, pitch: 0 }; this.v = 0; if (this.view !== 'eye' || !this.walk) return;
    this.aside = null; this.yaw = headingAt(this.walk.line, this.s, VIEW.eye.span) + (this.way < 0 ? 180 : 0); this.turned = true;
  }
  private pause() { if (this.playing) { this.playing = false; this.render(); } }
  private get atEnd() { return this.way > 0 ? this.s >= this.length : this.s <= 0; }

  tick(dt: number) {
    const w = this.walk; if (!w) return;
    // behind a car it goes no faster than the car
    const { dx, dz } = this.going, room = this.view === 'eye' && this.road ? this.road.room(this.at.x, this.at.z, dx, dz) : Infinity;
    this.v = this.playing ? Math.min(Math.max(0, (room - BEHIND) * CLOSE), this.v + (this.speed * PACE - this.v) * (1 - Math.exp(-dt * 2.5))) : 0;
    if (this.playing) { this.s = clamp(this.s + this.way * this.v * dt, 0, this.length); if (this.atEnd) this.pause(); }
    const v = VIEW[this.view], k = 1 - Math.exp(-dt * 3), a = this.at, p = this.spot(1 - Math.exp(-dt * 1.2));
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
        btn('play', this.playing ? 'Pause' : 'Walk', null, () => { if (!this.playing && this.atEnd) this.reverse(); this.playing = !this.playing; }, 'pri'),
        h('span', { class: 'wk-set', role: 'group', 'aria-label': 'Height' }, btn('above', 'Above', this.view === 'above', () => { this.view = 'above'; }), btn('eye', 'Eye level', this.view === 'eye', () => { this.view = 'eye'; })),
        h('span', { class: 'wk-set', role: 'group', 'aria-label': 'Speed' }, ...SPEEDS.map((x) => btn('x' + x, `${x}×`, this.speed === x, () => { this.speed = x; }))),
        btn('turn', 'Turn around', null, () => this.reverse()), this.sound && btn('sound', 'Sound', this.sound.on, () => this.sound!.set(!this.sound!.on), 'wk-sound'), h('button', { class: 'wk-end', onclick: () => this.end() }, 'End walk')));
    this.root.append(this.card); if (held) (this.card.querySelector(`[data-k="${held}"]`) as HTMLElement | null)?.focus();
  }
}
