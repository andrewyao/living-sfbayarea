import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker, { read, type Store } from '../deploy/cloudflare/worker.ts';
import { HttpError, type Adapter } from '../server/src/core/adapter.ts';
import { Live } from '../web/src/live/store.ts';

const T0 = Date.UTC(2026, 11, 20);
const store = (): Store => { const m = new Map<string, string>(); return { match: async (k) => (m.has(k) ? new Response(m.get(k)) : undefined), put: async (k, r) => void m.set(k, await r.text()) }; };
const plane = (id: string, expires: number) => ({ id, kind: 'aircraft' as const, source: 'f', label: id, lat: 37, lon: -122, t: Date.now(), basis: 'observed' as const, expires, props: {} });
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(T0); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the edge Worker reading a feed', () => {
  it('asks the provider once per interval however many visitors ask', async () => {
    const s = store(), poll = vi.fn(async (c: any) => c.setEntities([plane('a', T0 + 60e3)])), f: Adapter = { id: 'f', intervalMs: 5000, poll };
    for (let i = 0; i < 20; i++) expect((await read(f, s)).entities).toHaveLength(1);
    expect(poll).toHaveBeenCalledTimes(1);
    vi.setSystemTime(T0 + 10e3); await read(f, s); expect(poll).toHaveBeenCalledTimes(2);
  });
  it('answers from the last reading while another visitor is refreshing', async () => {
    const s = store(); let hold = false, done = () => {};
    const f: Adapter = { id: 'f', intervalMs: 10e3, poll: vi.fn(async (c: any) => { if (hold) await new Promise<void>((r) => { done = r; }); c.setEntities([plane('a', T0 + 600e3)]); }) };
    await read(f, s); hold = true; vi.setSystemTime(T0 + 11e3);
    const slow = read(f, s); await vi.waitFor(() => expect(f.poll).toHaveBeenCalledTimes(2));
    expect((await read(f, s)).entities).toHaveLength(1); expect(f.poll).toHaveBeenCalledTimes(2); done(); await slow;
  });
  it('does not answer with an old reading while another visitor is refreshing', async () => {
    const s = store(); let n = 0; const f: Adapter = { id: 'f', intervalMs: 10e3, poll: async (c) => { await Promise.resolve(); c.setEntities([plane('p' + n++, T0 + 9e9)]); } };
    await read(f, s); vi.setSystemTime(T0 + 3600e3);
    for (const k of await Promise.all([read(f, s), read(f, s)])) expect(k.entities[0].id).not.toBe('p0');
  });
  it('serves ships and weather, and asks no aircraft provider', async () => {
    const asked: string[] = []; vi.stubGlobal('caches', { default: store() }); vi.stubGlobal('fetch', async (u: string | URL) => { asked.push(new URL(u).host); return new Response('no', { status: 503 }); });
    const d = await (await worker.fetch(new Request('https://x.test/api/live'))).json() as { health: { id: string }[] };
    expect(d.health.map((h) => h.id)).toEqual(['openwaters', 'weather-now']); expect(asked.length).toBeGreaterThan(0); expect(asked.filter((h) => /adsb/.test(h))).toEqual([]);
  });
  it('reports on a feed without asking the provider', async () => {
    const poll = vi.fn(async () => {}); await read({ id: 'f', intervalMs: 10e3, poll }, store(), false); expect(poll).not.toHaveBeenCalled();
  });
  it('keeps the last reading through a failure, backs off, and lets it expire', async () => {
    const s = store(); let bad = false;
    const poll = vi.fn(async (c: any) => { if (bad) throw new HttpError(429, 'https://x.test/'); c.setEntities([plane('a', T0 + 60e3)]); }), f: Adapter = { id: 'f', intervalMs: 10e3, poll };
    await read(f, s); bad = true; vi.setSystemTime(T0 + 10e3);
    const k = await read(f, s); expect(k.entities).toHaveLength(1); expect(k.health.state).toBe('error');
    vi.setSystemTime(T0 + 25e3); await read(f, s); expect(poll).toHaveBeenCalledTimes(2);
    vi.setSystemTime(T0 + 61e3); expect((await read(f, s)).entities).toHaveLength(0);
  });
  it('gives an adapter back what it stored, such as the salt that keeps ids steady', async () => {
    const s = store(), got: unknown[] = [], f: Adapter = { id: 'f', intervalMs: 10e3, poll: async (c) => { got.push(c.cacheGet('salt')); c.cacheSet('salt', 'x', 15e3); } };
    await read(f, s); vi.setSystemTime(T0 + 10e3); await read(f, s); expect(got).toEqual([undefined, 'x']);
  });
});

describe('a page that polls', () => {
  const page = (answer: () => Promise<Response>) => {
    let vis = 'visible'; const on: (() => void)[] = [], fetch = vi.fn(answer);
    vi.stubGlobal('fetch', fetch); vi.stubGlobal('document', { get visibilityState() { return vis; }, addEventListener: (_: string, f: () => void) => on.push(f) });
    return { fetch, flip: (v: string) => { vis = v; on.forEach((f) => f()); } };
  };
  it('asks again on a timer, drops what is gone, and stops while hidden', async () => {
    let up = [plane('a', 0), plane('b', 0)]; const p = page(async () => Response.json({ now: Date.now(), up })), live = new Live('poll'), gone: string[] = []; live.onDrop.push((id) => gone.push(id));
    live.start(); await vi.advanceTimersByTimeAsync(0); expect(live.connected).toBe(true); expect(live.entities.size).toBe(2);
    up = [plane('a', 0)]; await vi.advanceTimersByTimeAsync(34e3); expect(p.fetch).toHaveBeenCalledTimes(2); expect(gone).toEqual(['b']);
    p.flip('hidden'); await vi.advanceTimersByTimeAsync(600e3); expect(p.fetch).toHaveBeenCalledTimes(2);
    p.flip('visible'); await vi.advanceTimersByTimeAsync(0); expect(p.fetch).toHaveBeenCalledTimes(3);
  });
  it('slows down when refused, so a spent allowance is not hammered', async () => {
    const p = page(async () => new Response('', { status: 429 })), live = new Live('poll'); live.start();
    await vi.advanceTimersByTimeAsync(3600e3); expect(live.connected).toBe(false); expect(p.fetch.mock.calls.length).toBeLessThan(20);
  });
});
