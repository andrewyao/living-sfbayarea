/** The sound of a walked street, made in the page: filtered noise and a few tones, with no recordings to fetch. It is invented, like the cars it follows. */

export interface Heard { x: number; z: number; dx: number; dz: number; v: number; kind: string }
/** What there is to hear. Rain, wet, wind, night, leaf and traffic run from 0 to 1. */
export interface Scene { x: number; z: number; /** where the ears face, degrees */ yaw: number; /** metres above the street */ up: number; /** metres a second on foot, 0 standing still */ pace: number; cars: Heard[]; rain: number; wet: number; wind: number; night: number; traffic: number }

/** Metres past which one car is lost in the hum of the town. */
const FAR = 70, VOICES = 5, SOUND = 343, clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** How loud each steady layer is. From up in the air the street is further off and the wind nearer. */
export function levels(s: Scene) {
  const high = clamp((s.up - 2) / 28, 0, 1);
  return { town: (0.05 + 0.1 * clamp(s.traffic, 0, 1)) * (1 - 0.35 * high), rain: 0.16 * Math.sqrt(clamp(s.rain, 0, 1)), wind: (0.015 + 0.1 * clamp(s.wind, 0, 1) ** 1.5) * (1 + 0.8 * high), birds: s.night > 0.3 || s.rain > 0.1 ? 0 : 0.03 };
}
/** One car as the ears have it: how loud, from which side (-1 left, 1 right), and how far its pitch is bent by coming or going. A car standing still makes no noise. */
export function hear(c: Heard, s: Scene): { gain: number; pan: number; bend: number } {
  const rx = c.x - s.x, rz = c.z - s.z, flat = Math.hypot(rx, rz), d = Math.hypot(flat, s.up), a = (s.yaw * Math.PI) / 180, l = flat || 1, away = (rx * c.dx + rz * c.dz) / l * c.v;
  return { gain: d > FAR ? 0 : (clamp(c.v / 9, 0, 1.6) * (1 - d / FAR)) / (1 + (d / 5) ** 1.4), pan: clamp((rx * Math.cos(a) + rz * Math.sin(a)) / Math.max(l, 3), -1, 1) * 0.9, bend: SOUND / (SOUND + away) };
}
/** Steps a second: a walker's own at a walking pace, no more than a brisk one when hurried along, and none when carried faster than anybody runs. */
export const cadence = (pace: number) => (pace < 0.2 || pace > 9 ? 0 : clamp(pace / 0.74, 1.2, 2.5));

interface Voice { car: Heard | null; tyre: AudioBufferSourceNode; band: BiquadFilterNode; hiss: GainNode; motor: OscillatorNode; hum: GainNode; pan: StereoPannerNode; out: GainNode }
export class StreetSound {
  private ctx: AudioContext | null = null; private master!: GainNode; private noise!: AudioBuffer; private layer!: Record<'town' | 'rain' | 'wind', { gain: GainNode; band: BiquadFilterNode }>; private voices: Voice[] = []; private step = 0; private left = false; private bird = 4; private playing = false; private stop = 0; meter: AnalyserNode | null = null;
  constructor(public on: boolean, private keep: (on: boolean) => void = () => {}) {}
  set(on: boolean) { this.on = on; this.keep(on); if (on) this.wake(); }
  /** Browsers let a page make sound only from a click or a key, so this is called from one. */
  wake() { if (!this.on || typeof AudioContext === 'undefined') return; try { this.ctx ??= this.build(); void this.ctx.resume().catch(() => {}); } catch (e) { console.warn('street sound:', e); this.on = false; } }

  private build(): AudioContext {
    const c = new AudioContext(), n = c.sampleRate * 4, b = (this.noise = c.createBuffer(1, n, c.sampleRate)), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    for (let i = 0; i < 2000; i++) d[i] = d[i] * Math.sqrt(i / 2000) + d[n - 2000 + i] * Math.sqrt(1 - i / 2000); /* so the loop has no seam */
    this.master = c.createGain(); this.master.gain.value = 0; const even = c.createDynamicsCompressor(); even.threshold.value = -14; even.ratio.value = 5; this.meter = c.createAnalyser(); this.master.connect(even).connect(this.meter).connect(c.destination);
    const steady = (type: BiquadFilterType, hz: number, q: number) => { const src = this.loop(c), band = c.createBiquadFilter(), gain = c.createGain(); band.type = type; band.frequency.value = hz; band.Q.value = q; gain.gain.value = 0; src.connect(band).connect(gain).connect(this.master); src.start(0, Math.random() * 3); return { gain, band }; };
    this.layer = { town: steady('lowpass', 150, 0.4), rain: steady('highpass', 2600, 0.3), wind: steady('bandpass', 380, 0.8) };
    this.voices = Array.from({ length: VOICES }, () => {
      const tyre = this.loop(c), band = c.createBiquadFilter(), hiss = c.createGain(), motor = c.createOscillator(), soft = c.createBiquadFilter(), hum = c.createGain(), pan = c.createStereoPanner(), out = c.createGain(); band.type = 'bandpass'; band.Q.value = 0.55; soft.type = 'lowpass'; soft.frequency.value = 260; hum.gain.value = 0; out.gain.value = 0;
      tyre.connect(band).connect(hiss).connect(out); motor.connect(soft).connect(hum).connect(out); out.connect(pan).connect(this.master); tyre.start(0, Math.random() * 3); motor.start(); return { car: null, tyre, band, hiss, motor, hum, pan, out };
    });
    // the frame loop stops in a hidden tab, so it cannot be what quiets the street there
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.playing = false; this.master.gain.value = 0; void c.suspend().catch(() => {}); } });
    // a phone call or another app can take the sound away; the next touch or key asks for it back
    for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { if (this.playing && c.state !== 'running') void c.resume().catch(() => {}); });
    return c;
  }
  private loop(c: AudioContext) { const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; s.loopEnd = 4 - 2000 / c.sampleRate; return s; }

  /** Once a frame; null when nobody is on a street. */
  update(dt: number, s: Scene | null) {
    const c = this.ctx; if (!c) return; const play = !!s && this.on && !document.hidden, t = c.currentTime;
    if (play !== this.playing) { this.playing = play; clearTimeout(this.stop); this.master.gain.setTargetAtTime(play ? 0.8 : 0, t, play ? 0.5 : 0.12); if (play) void c.resume().catch(() => {}); else this.stop = window.setTimeout(() => { if (!this.playing) void c.suspend(); }, 900); }
    if (!play || !s || c.state !== 'running') return;
    const L = levels(s), gust = 0.65 + 0.35 * Math.sin(t * 0.37) * Math.sin(t * 0.91 + 1); this.layer.town.gain.gain.setTargetAtTime(L.town * 3.2, t, 0.6); this.layer.rain.gain.gain.setTargetAtTime(L.rain, t, 0.6); this.layer.wind.gain.gain.setTargetAtTime(L.wind * gust, t, 0.4); this.layer.wind.band.frequency.setTargetAtTime(260 + 300 * gust, t, 0.5);
    this.drive(s, t); this.walk(dt, s, t); this.sing(dt, L.birds, t);
  }
  private drive(s: Scene, t: number) {
    const near = s.cars.map((car) => ({ car, h: hear(car, s) })).filter((o) => o.h.gain > 0.004).sort((a, b) => b.h.gain - a.h.gain).slice(0, VOICES), want = new Set(near.map((o) => o.car));
    for (const v of this.voices) if (v.car && !want.has(v.car)) { v.car = null; v.out.gain.setTargetAtTime(0, t, 0.08); }
    for (const { car, h } of near) {
      let v = this.voices.find((o) => o.car === car); if (!v) { v = this.voices.find((o) => !o.car && o.out.gain.value < 0.02); if (!v) continue; v.car = car; v.pan.pan.value = h.pan; }
      // tyres roar with speed and hiss on a wet road; an engine turns over beneath, and an electric car only whines
      const big = car.kind === 'van' || car.kind === 'suv', quiet = car.kind === 'fastback' || car.kind === 'crossover' || car.kind === 'robotaxi';
      v.band.frequency.setTargetAtTime((520 + car.v * 38 + s.wet * 1700) * h.bend, t, 0.06); v.hiss.gain.setTargetAtTime(0.75 + 0.6 * s.wet, t, 0.1); v.motor.type = quiet ? 'sine' : 'sawtooth'; v.motor.frequency.setTargetAtTime((quiet ? 170 + car.v * 16 : (big ? 34 : 44) + car.v * 4.5) * h.bend, t, 0.08); v.hum.gain.setTargetAtTime(quiet ? 0.05 : big ? 0.34 : 0.22, t, 0.1); v.pan.pan.setTargetAtTime(h.pan, t, 0.05); v.out.gain.setTargetAtTime(h.gain * 0.75, t, 0.06);
    }
  }
  /** A burst of noise through a filter, for a shoe or a splash. */
  private burst(t: number, hz: number, q: number, gain: number, long: number, pan: number, type: BiquadFilterType = 'bandpass') {
    const c = this.ctx!, n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), p = c.createStereoPanner(); n.buffer = this.noise; f.type = type; f.frequency.value = hz; f.Q.value = q; p.pan.value = pan; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + long); n.connect(f).connect(g).connect(p).connect(this.master); n.start(t, Math.random() * 3, long + 0.02); n.onended = () => p.disconnect();
  }
  private walk(dt: number, s: Scene, t: number) {
    const hz = s.up < 3 ? cadence(s.pace) : 0; if (!hz) { this.step = 0.6; return; } this.step += hz * dt; if (this.step < 1) return; this.step %= 1; this.left = !this.left; const pan = this.left ? -0.14 : 0.14, k = 0.85 + 0.3 * Math.random();
    this.burst(t, 210 * k, 1.1, 0.42 * k, 0.075, pan); this.burst(t + 0.012, 1500 * k, 0.9, 0.07, 0.035, pan); this.burst(t + 0.075, 820 * k, 0.8, 0.1 * k, 0.06, pan); if (s.wet > 0.3) this.burst(t + 0.02, 3400, 0.6, 0.09 * s.wet, 0.13, pan);
  }
  private sing(dt: number, level: number, t: number) {
    this.bird -= dt; if (this.bird > 0) return; this.bird = 2.5 + Math.random() * 7; if (!level) return; const c = this.ctx!, p = c.createStereoPanner(), o = c.createOscillator(), g = c.createGain(), base = 2700 + Math.random() * 1700, n = 2 + Math.floor(Math.random() * 4); p.pan.value = Math.random() * 1.6 - 0.8; g.gain.value = 0;
    for (let i = 0; i < n; i++) { const a = t + 0.03 + i * 0.13; o.frequency.setValueAtTime(base * (1.12 - 0.05 * (i % 2)), a); o.frequency.exponentialRampToValueAtTime(base * 0.86, a + 0.075); g.gain.setValueAtTime(0.0001, a); g.gain.exponentialRampToValueAtTime(level * (0.5 + 0.5 * Math.random()), a + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, a + 0.09); }
    o.connect(g).connect(p).connect(this.master); o.start(t); o.stop(t + 0.2 + n * 0.13); o.onended = () => p.disconnect();
  }
}
