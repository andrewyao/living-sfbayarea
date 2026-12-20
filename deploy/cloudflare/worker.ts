import boats from '../../server/src/adapters/sea/ais.ts';
import weather from '../../server/src/adapters/env/weather.ts';
import type { Adapter, AdapterContext } from '../../server/src/core/adapter.ts';
import { Http } from '../../server/src/core/http.ts';
import type { Delta, Entity, EnvReading, SourceHealth, SourceRecord } from '../../shared/model.ts';
import registry from '../../registry/engine.json';

/**
 * Live data without the Node server, sized for Cloudflare's free plan. It runs the server's own adapters, so the same
 * privacy rules decide what is shown. There is no background work: a visitor's question refreshes whatever is due, and
 * everyone else at that Cloudflare location is answered from its cache.
 */
const FEEDS: Adapter[] = [boats.find((b) => b.id === 'openwaters')!, weather];
const MIN_EVERY = 10e3, MAX_BACKOFF = 600e3, TIMEOUT = 10e3;

/** Everything known of one feed, kept between requests as one cached response. */
export interface Kept { next: number; entities: Entity[]; env: EnvReading[]; kv: Record<string, { v: unknown; until?: number }>; health: SourceHealth }
/** The part of the Cache API this needs. */
export interface Store { match(key: string): Promise<Response | undefined>; put(key: string, r: Response): Promise<void> }

const empty = (f: Adapter): Kept => ({ next: 0, entities: [], env: [], kv: {}, health: { id: f.id, state: 'starting', failures: 0, entities: 0, events: 0, intervalMs: f.intervalMs } });

function context(f: Adapter, k: Kept, signal: AbortSignal): AdapterContext {
  const http = new Http(signal), now = Date.now();
  const unused = (what: string) => () => { throw new Error(`${f.id}: ${what} is not available in the Worker`); };
  const cacheGet = (key: string): any => { const c = k.kv[key]; return c && (!c.until || c.until > now) ? c.v : undefined; };
  return {
    json: (u, o) => http.json(u, o),
    text: async () => unused('text')(), buffer: async () => unused('buffer')(),
    setEntities: (list) => { k.entities = list; k.health.lastSuccess = now; },
    env: (key, value, t = now, basis = 'observed') => { k.env = [...k.env.filter((e) => e.key !== key), { key, value, t, source: f.id, basis }]; k.health.lastSuccess = now; },
    getEnv: (key) => k.env.find((e) => e.key === key),
    upsertEntities: unused('upsertEntities'), setEvents: unused('setEvents'), upsertEvents: unused('upsertEvents'),
    cacheGet, cacheSet: (key, v, ttl) => { k.kv[key] = { v, until: ttl ? now + ttl : undefined }; },
    secret: () => undefined, alive: () => {}, log: (m) => console.log(`${f.id}: ${m}`), signal,
  };
}

/** What is known of a feed, asked for again first if it is due (unless `ask` is false). */
export async function read(f: Adapter, store: Store, ask = true): Promise<Kept> {
  const key = `https://feeds.invalid/v1/${f.id}`, hit = await store.match(key), k: Kept = hit ? await hit.json() : empty(f), now = Date.now();
  const keep = () => store.put(key, new Response(JSON.stringify(k), { headers: { 'cache-control': 'max-age=86400' } }));
  if (ask && now >= k.next) {
    // say so before asking, so that others arriving meanwhile use the last answer, if it is recent enough to show
    if (now - (k.health.lastSuccess ?? 0) < 3 * Math.max(MIN_EVERY, f.intervalMs)) { k.next = now + TIMEOUT; await keep(); }
    const h = k.health, signal = AbortSignal.timeout(TIMEOUT); h.lastAttempt = now;
    try {
      await f.poll!(context(f, k, signal)); h.failures = 0; h.error = undefined;
    } catch (e) { h.failures++; h.error = e instanceof Error ? e.message : String(e); }
    h.latencyMs = Date.now() - now;
    k.next = now + Math.min(MAX_BACKOFF, Math.max(MIN_EVERY, f.intervalMs) * 2 ** h.failures);
    await keep();
  }
  k.entities = k.entities.filter((e) => !e.expires || e.expires > now);
  const h = k.health; h.entities = k.entities.length; h.newestObservation = Math.max(0, ...k.entities.map((e) => e.t), ...k.env.map((e) => e.t)) || undefined;
  h.state = h.failures ? 'error' : now - (h.lastSuccess ?? 0) > (f.staleAfterMs ?? 4 * f.intervalMs) ? 'stale' : 'ok';
  return k;
}

export default {
  async fetch(req: Request): Promise<Response> {
    const path = new URL(req.url).pathname, json = (v: unknown) => Response.json(v, { headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
    const what = /\/api\/(live|sources)$/.exec(path)?.[1]; if (!what || req.method !== 'GET') return new Response('Not found', { status: 404 });
    const store = (caches as unknown as { default: Store }).default, all = await Promise.all(FEEDS.map((f) => read(f, store, what === 'live')));
    if (what === 'live') return json({ now: Date.now(), up: all.flatMap((k) => k.entities), env: all.flatMap((k) => k.env), health: all.map((k) => k.health) } satisfies Delta);
    return json(all.map(({ health }) => ({ ...(registry as unknown as SourceRecord[]).find((r) => r.id === health.id)!, health, lastSuccess: health.lastSuccess ?? null, reliability: null })));
  },
};
