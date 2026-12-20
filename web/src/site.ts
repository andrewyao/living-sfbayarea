/** How this build is published: the path it sits under, and whether a live server answers behind it. Set by vite.config.ts. */
declare const __SITE__: { base: string; live: boolean } | undefined;
const SITE = typeof __SITE__ === 'undefined' ? { base: '/', live: true } : __SITE__;
/** False for a map-only build (MAP_ONLY=1): plain files, with no /api to ask. */
export const LIVE = SITE.live;
/** A root path ("/city/meta.json") as this build's own address. */
export const rooted = (path: string) => SITE.base + path.slice(1);
/**
 * A baked binary file. The live server sends its .gz copy marked as gzip; a plain file host serves it as it is, so a
 * map-only build asks for the .gz and unpacks it here.
 */
export async function fetchBin(path: string): Promise<Response> {
  if (LIVE) return fetch(rooted(path));
  const r = await fetch(rooted(path).replace(/\.bin(?=\?|$)/, '.bin.gz'));
  return r.ok && r.body ? new Response(r.body.pipeThrough(new DecompressionStream('gzip'))) : r;
}
