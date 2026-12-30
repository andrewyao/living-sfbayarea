// Add the baked tiles to a map-only build, with cache rules, and check it fits Cloudflare's limits for static files.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
const [site, base] = process.argv.slice(2), from = join(process.env.TILES_DIR ?? 'web/public', 'city'), to = join(site, base, 'city');
const MAX_FILES = 20000, MAX_BYTES = 25 * 2 ** 20;
const { city } = JSON.parse(readFileSync(join(from, 'meta.json'), 'utf8'));
if (city !== process.env.CITY) throw new Error(`${from} holds "${city}", not "${process.env.CITY}"`);
const files = (dir) => readdirSync(dir, { recursive: true }).filter((f) => statSync(join(dir, f)).isFile());
// the host compresses JSON itself, so it goes up plain; tiles go up as the .gz the page unpacks
for (const f of files(from)) {
  const packed = f.endsWith('.json.gz'), out = join(to, packed ? f.slice(0, -3) : f); if (packed && existsSync(join(from, f.slice(0, -3)))) continue;
  mkdirSync(dirname(out), { recursive: true });
  if (packed) { writeFileSync(out, gunzipSync(readFileSync(join(from, f)))); continue; }
  try { linkSync(join(from, f), out); } catch { copyFileSync(join(from, f), out); }
}
const kept = 'Cache-Control: public, max-age=31536000, immutable';
const top = readdirSync(to).filter((f) => f !== 'meta.json').map((f) => (statSync(join(to, f)).isDirectory() ? `${f}/*` : f))
  .flatMap((f) => (f === 'future/*' ? ['future/mesh.bin.gz'] : f === 'o/*' ? files(join(to, 'o')).filter((x) => x !== 'meta.json').map((x) => `o/${x}`) : [f]));   // future/meta.json and o/meta.json name their files' versions, so they must stay fresh
// the same rules as the Node server's CSP (server/src/main.ts); a script written into the page itself is allowed by its hash
const inline = [...readFileSync(join(site, base, 'index.html'), 'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => ` 'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`).join('');
const csp = `default-src 'self'; script-src 'self' https://static.cloudflareinsights.com${inline}; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self'; font-src 'self' data:; connect-src 'self' https://cloudflareinsights.com; frame-ancestors 'self'; base-uri 'none'; form-action 'none'`;
writeFileSync(join(site, '_headers'), [`${base}assets/*`, ...top.map((f) => `${base}city/${f}`)].map((p) => `${p}\n  ${kept}\n`).join('')
  + `${base}*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Frame-Options: SAMEORIGIN\n  Content-Security-Policy: ${csp}\n`);
const all = files(site), big = all.filter((f) => statSync(join(site, f)).size > MAX_BYTES);
if (all.length > MAX_FILES || big.length) throw new Error(`Too much for Cloudflare: ${all.length} files (limit ${MAX_FILES}), over 25 MiB: ${big.join(', ') || 'none'}`);
console.log(`${all.length} files, ${Math.round(all.reduce((n, f) => n + statSync(join(site, f)).size, 0) / 1e6)} MB, in ${site}`);
