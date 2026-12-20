/** Where live data comes from (LIVE_DATA): the Node server's stream and history, or a small edge Worker the page asks now and then. */
export type LiveData = 'server' | 'poll';
/** How this build is published: the path it sits under, and what answers behind it. Set by vite.config.ts. */
declare const __SITE__: { base: string; data: LiveData } | undefined;
const SITE = typeof __SITE__ === 'undefined' ? { base: '/', data: 'server' as LiveData } : __SITE__;
export const DATA = SITE.data;
/** True when the Node server is behind the page, with its events, history and search around a point. */
export const SERVER = DATA === 'server';
/** A root path ("/city/meta.json") as this build's own address. */
export const rooted = (path: string) => SITE.base + path.slice(1);
/**
 * A baked binary file. The live server sends its .gz copy marked as gzip; a plain file host serves it as it is, so a
 * build without the Node server asks for the .gz and unpacks it here.
 */
export async function fetchBin(path: string): Promise<Response> {
  if (SERVER) return fetch(rooted(path));
  const r = await fetch(rooted(path).replace(/\.bin(?=\?|$)/, '.bin.gz'));
  return r.ok && r.body ? new Response(r.body.pipeThrough(new DecompressionStream('gzip'))) : r;
}
